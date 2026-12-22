import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { startServer } from '../src/http/index.ts';

const node = (id: string) => ({ id, kind: 'concept', label: id, detail: 'Listed', status: 'confirmed', sources: [] });

test('session_list enumerates every session newest first with title, revision, updatedAt and canvasUrl; it needs no session and is read-only', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'axcanvas-session-list-'));
  const app = await startServer({ port: 0, dbPath: join(dir, 'data.sqlite') });
  const request = async (tool: string, args: object = {}, sessionId?: string) => {
    const r = await fetch(app.url + '/api/agent/v1', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requestId: randomUUID(), sessionId, tool, arguments: args, actor: 'agent' }) });
    return { status: r.status, body: await r.json() };
  };
  try {
    const descriptor = (await request('tools_list')).body.result.tools.find((t: { name: string }) => t.name === 'session_list');
    assert.ok(descriptor, 'session_list is registered');
    assert.equal(descriptor.sessionRequired, false); assert.equal(descriptor.annotations.readOnlyHint, true);
    assert.deepEqual((await request('session_list')).body.result, { sessions: [] });
    assert.equal((await request('session_open', { title: 'First' }, 'first')).status, 200);
    await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal((await request('session_open', { title: 'Second' }, 'second')).status, 200);
    await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal((await request('graph_commit', { baseRevision: 0, answerId: 'a1', nodes: [node('x')], edges: [] }, 'first')).status, 200);
    const listed = await request('session_list', {}, 'unrelated-caller-session');
    assert.equal(listed.status, 200);
    const sessions = listed.body.result.sessions as Array<{ sessionId: string; title: string; revision: number; updatedAt: string; canvasUrl: string }>;
    assert.deepEqual(sessions.map(s => [s.sessionId, s.title, s.revision]), [['first', 'First', 1], ['second', 'Second', 0]]);
    assert.ok(sessions.every(s => /^\d{4}-\d{2}-\d{2}T/.test(s.updatedAt)));
    assert.equal(sessions[0]!.canvasUrl, app.url + '/#first');
    assert.ok(new Date(sessions[0]!.updatedAt) > new Date(sessions[1]!.updatedAt), 'most recently updated first');
    // Arguments are strict: unknown keys are refused with the structured error contract.
    const invalid = await request('session_list', { extra: true });
    assert.equal(invalid.status, 422); assert.equal(invalid.body.isError, true);
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});
