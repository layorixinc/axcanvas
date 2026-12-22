import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { startServer } from '../src/http/index.ts';

const node = (id: string, label = id) => ({ id, kind: 'concept', label, detail: '', status: 'confirmed', sources: [] });
async function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'axcanvas-node-instructions-')), dbPath = join(dir, 'data.sqlite');
  let app = await startServer({ port: 0, dbPath });
  async function request(tool: string, args: object = {}) {
    const response = await fetch(`${app.url}/api/agent/v1`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requestId: randomUUID(), sessionId: 'instructions', tool, arguments: args, actor: 'user' }) });
    return { status: response.status, body: await response.json() };
  }
  async function call(tool: string, args: object = {}) {
    const result = await request(tool, args); assert.equal(result.status, 200, JSON.stringify(result.body)); return result.body.result;
  }
  await call('session_open', { title: 'Node instructions' });
  await call('graph_commit', { baseRevision: 0, answerId: 'seed', nodes: [node('a', 'Alpha'), node('b', 'Beta')], edges: [] });
  return { request, call, get url() { return app.url; },
    /** Stop the server, edit the stored rows directly, then start again on the same database. */
    tamper: async (edit: (db: DatabaseSync) => void) => { await app.close(); const db = new DatabaseSync(dbPath); try { edit(db); } finally { db.close(); } app = await startServer({ port: 0, dbPath }); },
    close: async () => { await app.close(); rmSync(dir, { recursive: true, force: true }); } };
}
type DraftRef = { id: string; version: number };
type Change = { entity: string; id: string; change: string; after: unknown };
const change = (draft: DraftRef, operation: object, editGroup?: string) => ({ draftId: draft.id, baseDraftVersion: draft.version, operation, ...(editGroup ? { editGroup } : {}) });
const version = (draft: DraftRef) => ({ draftId: draft.id, baseDraftVersion: draft.version });

test('each node keeps its own instruction, separate from the general instruction, and edits coalesce into one undo step', async () => {
  const f = await fixture();
  try {
    let d = await f.call('draft_open', { draftId: 'per-node' });
    assert.deepEqual(d.nodeInstructions, {});
    d = await f.call('draft_change', change(d, { type: 'instruction', note: 'General request', strokes: [], nodeIds: [] }));
    d = await f.call('draft_change', change(d, { type: 'node_instruction', nodeId: 'a', note: '노드 A를' }, 'typing-a'));
    d = await f.call('draft_change', change(d, { type: 'node_instruction', nodeId: 'a', note: '노드 A를 두 개로 나눠 주세요' }, 'typing-a'));
    d = await f.call('draft_change', change(d, { type: 'node_instruction', nodeId: 'b', note: 'Rename Beta' }));
    assert.deepEqual(d.nodeInstructions, { a: '노드 A를 두 개로 나눠 주세요', b: 'Rename Beta' });
    assert.equal(d.note, 'General request');
    assert.deepEqual((await f.call('draft_read', { draftId: d.id })).nodeInstructions, d.nodeInstructions);
    d = await f.call('draft_step', { ...version(d), direction: 'undo' });
    assert.deepEqual(d.nodeInstructions, { a: '노드 A를 두 개로 나눠 주세요' });
    d = await f.call('draft_step', { ...version(d), direction: 'undo' });
    assert.deepEqual(d.nodeInstructions, {}, 'Coalesced keystrokes for one node are one undo step');
    d = await f.call('draft_step', { ...version(d), direction: 'redo' });
    d = await f.call('draft_change', change(d, { type: 'node_instruction', nodeId: 'a', note: '   ' }));
    assert.deepEqual(d.nodeInstructions, {}, 'A blank note removes the instruction');
    const review = await f.call('draft_review', version(d));
    assert.equal(review.changes.some((item: Change) => item.entity === 'node_instruction'), false);
  } finally { await f.close(); }
});

test('invalid node instructions fail with structured errors and apply nothing', async () => {
  const f = await fixture();
  try {
    let d = await f.call('draft_open', { draftId: 'invalid' });
    for (const [operation, code] of [
      [{ type: 'node_instruction', nodeId: 'missing', note: 'Nobody' }, 'INVALID_GRAPH'],
      [{ type: 'node_instruction', nodeId: 'a', note: 'x'.repeat(10001) }, 'VALIDATION_FAILED'],
      [{ type: 'node_instruction', nodeId: 'a', note: 'ok', extra: true }, 'VALIDATION_FAILED'],
    ] as const) {
      const failed = await f.request('draft_change', change(d, operation));
      assert.ok(failed.status >= 400 && failed.status < 500, JSON.stringify(failed.body));
      assert.equal(failed.body.isError, true); assert.equal(failed.body.error.code, code);
      assert.ok(failed.body.error.recovery.instructions.length > 0);
    }
    assert.equal((await f.call('draft_read', { draftId: d.id })).version, d.version);
    const nodes = Array.from({ length: 299 }, (_, i) => node(`n${i}`));
    await f.call('graph_commit', { baseRevision: 1, answerId: 'many', nodes, edges: [] });
    d = await f.call('draft_open', { draftId: 'limit' });
    d = await f.call('draft_change', change(d, { type: 'batch', operations: [...nodes.map(n => n.id), 'a'].map(nodeId => ({ type: 'node_instruction', nodeId, note: 'Check' })) }));
    assert.equal(Object.keys(d.nodeInstructions).length, 300);
    const over = await f.request('draft_change', change(d, { type: 'node_instruction', nodeId: 'b', note: 'One too many' }));
    assert.equal(over.body.error.code, 'VALIDATION_FAILED');
  } finally { await f.close(); }
});

test('retired and removed targets keep their instructions, are flagged in review and are delivered with their status', async () => {
  const f = await fixture();
  try {
    let d = await f.call('draft_open', { draftId: 'retire' });
    d = await f.call('draft_change', change(d, { type: 'node', node: node('temp', 'Temporary'), position: { x: 0, y: 0 } }));
    d = await f.call('draft_change', change(d, { type: 'batch', operations: [
      { type: 'node_instruction', nodeId: 'a', note: 'Explain why Alpha was retired' },
      { type: 'node_instruction', nodeId: 'b', note: 'Keep Beta' },
      { type: 'node_instruction', nodeId: 'temp', note: 'Draft-only node' },
    ] }));
    d = await f.call('draft_change', change(d, { type: 'retire_node', nodeId: 'a' }));
    d = await f.call('draft_change', change(d, { type: 'retire_node', nodeId: 'temp' }));
    assert.equal(d.graph.nodes.some((n: { id: string }) => n.id === 'temp'), false);
    assert.deepEqual(Object.keys(d.nodeInstructions), ['a', 'b', 'temp']);
    const review = await f.call('draft_review', version(d));
    assert.deepEqual(review.instructionWarnings, [{ nodeId: 'a', reason: 'retired' }, { nodeId: 'temp', reason: 'removed' }]);
    assert.deepEqual(review.changes.filter((item: Change) => item.entity === 'node_instruction').map((item: Change) => [item.id, item.change, item.after]),
      [['a', 'added', 'Explain why Alpha was retired'], ['b', 'added', 'Keep Beta'], ['temp', 'added', 'Draft-only node']]);
    assert.equal(review.canSubmit, true);
    const packet = await f.call('draft_submit', { ...version(d), reviewToken: review.token });
    const expected = [
      { nodeId: 'a', note: 'Explain why Alpha was retired', label: 'Alpha', nodeStatus: 'retired' },
      { nodeId: 'b', note: 'Keep Beta', label: 'Beta', nodeStatus: 'confirmed' },
      { nodeId: 'temp', note: 'Draft-only node', label: null, nodeStatus: 'removed' },
    ];
    assert.deepEqual(packet.nodeInstructions, expected);
    assert.deepEqual((await f.call('feedback_read')).feedback[0].nodeInstructions, expected);
    const image = await (await fetch(packet.imageUrl.replace(/^https?:\/\/[^/]+/, f.url))).text();
    assert.match(image, /Instruction/);
  } finally { await f.close(); }
});

test('drafts and packets stored before node instructions read as empty', async () => {
  const f = await fixture();
  try {
    let d = await f.call('draft_open', { draftId: 'legacy' });
    d = await f.call('draft_change', change(d, { type: 'instruction', note: 'Legacy note', strokes: [], nodeIds: ['a'] }));
    const review = await f.call('draft_review', version(d));
    const packet = await f.call('draft_submit', { ...version(d), reviewToken: review.token });
    await f.call('draft_open', { draftId: 'legacy-open' });
    await f.tamper(db => {
      for (const row of db.prepare('SELECT id,payload FROM feedback').all() as Array<{ id: string; payload: string }>) {
        const item = JSON.parse(row.payload); delete item.nodeInstructions;
        db.prepare('UPDATE feedback SET payload=? WHERE id=?').run(JSON.stringify(item), row.id);
      }
      for (const row of db.prepare('SELECT id,payload FROM drafts').all() as Array<{ id: string; payload: string }>) {
        const draft = JSON.parse(row.payload); delete draft.work.nodeInstructions; delete draft.submittedFeedback?.nodeInstructions;
        db.prepare('UPDATE drafts SET payload=? WHERE id=?').run(JSON.stringify(draft), row.id);
      }
    });
    const [stored] = (await f.call('feedback_read', { status: 'all' })).feedback;
    assert.equal(stored.id, packet.id); assert.deepEqual(stored.nodeInstructions, []);
    assert.deepEqual((await f.call('draft_read', { draftId: 'legacy-open' })).nodeInstructions, {});
    assert.deepEqual((await f.call('draft_submit', { ...version(d), reviewToken: review.token })).nodeInstructions, [], 'Replayed legacy submission');
  } finally { await f.close(); }
});
