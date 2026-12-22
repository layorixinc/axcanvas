import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { beginNode, blankPoint, fillInput, showPanel, draftResponse, result, idle } from './workspace-helpers.mjs';

export async function verifyNodeInstructions(page, baseUrl) {
  const sessionId = `node-instructions-${randomUUID()}`;
  const call = async (tool, args = {}) => {
    const response = await fetch(`${baseUrl}/api/agent/v1`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requestId: randomUUID(), sessionId, tool, arguments: args }) });
    const body = await response.json(); assert.equal(response.status, 200, JSON.stringify(body)); return body.result;
  };
  await call('session_open', { title: 'Node instruction acceptance' });
  const node = (id, label) => ({ id, label, kind: 'concept', detail: '', status: 'confirmed', sources: [] });
  await call('graph_commit', { baseRevision: 0, answerId: 'instruction-fixture', nodes: [node('a', 'Alpha'), node('b', 'Beta')], edges: [] });
  await page.setViewport({ width: 1440, height: 960, deviceScaleFactor: 1 });
  await page.goto(`${baseUrl}/#${sessionId}`); await page.waitForSelector('#nodes [data-node-id="a"]'); await idle(page);
  const draftId = await page.evaluate(id => localStorage.getItem(`axcanvas-draft:${id}`), sessionId);
  const readDraft = () => call('draft_read', { draftId });
  const selectNode = async id => {
    await page.click(`#nodes [data-node-id="${id}"]`);
    await page.waitForFunction(id => document.getElementById('node-id').textContent === id && document.getElementById('feedback-target').textContent.startsWith('Instruction for:'), {}, id);
  };
  const clearSelection = async () => {
    await page.focus('#tool-select'); await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.getElementById('feedback-target').textContent === 'General instruction for this draft');
  };
  const saveNote = async (id, note) => {
    const saved = draftResponse(page, args => args.operation.type === (id ? 'node_instruction' : 'instruction') && (!id || args.operation.nodeId === id) && args.operation.note === note);
    await fillInput(page, '#feedback-note', note); const draft = await result(await saved); await idle(page); return draft;
  };
  assert.equal(await page.$('#tab-agent'), null); assert.equal(await page.$('#panel-agent'), null);
  assert.deepEqual(await page.$$eval('.inspector-tabs [role="tab"]', nodes => nodes.map(node => node.textContent)), ['Properties', 'History']);
  assert.equal(await page.$eval('#panel-properties', node => [...node.children].filter(child => child.tagName === 'SECTION').at(-1).id), 'agent-section');

  const aNote = '알파의 설명을 자세히 보완해 주세요.', bNote = '베타의 근거를 확인해 주세요.';
  await selectNode('a'); await showPanel(page); await page.click('#feedback-note');
  const savedA = draftResponse(page, args => args.operation.type === 'node_instruction' && args.operation.nodeId === 'a' && args.operation.note === aNote);
  await page.keyboard.sendCharacter(aNote);
  // Switch immediately: the old target must flush before B can receive input.
  await selectNode('b'); await result(await savedA); await idle(page);
  assert.equal(await page.$eval('#feedback-note', node => node.value), '');
  await saveNote('b', bNote); await selectNode('a');
  assert.equal(await page.$eval('#feedback-note', node => node.value), aNote);
  assert.deepEqual((await readDraft()).nodeInstructions, { a: aNote, b: bNote });
  assert.ok(await page.$('#nodes [data-node-id="a"].has-instruction .instruction-badge title'));
  assert.ok(await page.$('#minimap-nodes [data-minimap-node="a"].has-instruction'));
  assert.equal(await page.$$eval('#node-instruction-list li[data-instruction-node-id]', nodes => nodes.length), 2);
  await page.click('#node-instruction-list [data-instruction-node-id="b"] button');
  await page.waitForFunction(() => document.getElementById('node-id').textContent === 'b');
  assert.equal(await page.$eval('#feedback-note', node => node.value), bNote);

  await clearSelection(); await saveNote(null, 'General instructions remain separate.');
  await selectNode('a'); await page.keyboard.down('Shift'); await page.click('#nodes [data-node-id="b"]'); await page.keyboard.up('Shift');
  await page.waitForFunction(() => document.getElementById('feedback-note').disabled);
  assert.equal(await page.$eval('#feedback-target', node => node.textContent), 'Select one node to write its instruction. Multiple selections cannot have instructions.');
  const multi = await readDraft(); await page.click('#feedback-note'); await page.keyboard.type('Must not save');
  await clearSelection(); assert.equal((await readDraft()).version, multi.version);
  assert.equal(await page.$eval('#feedback-note', node => node.value), 'General instructions remain separate.');

  // A blank-canvas selection change also flushes the old target.
  await selectNode('a'); await page.click('#feedback-note'); await page.keyboard.press('End');
  const finalA = `${aNote} 추가 요청`, savedFinalA = draftResponse(page, args => args.operation.type === 'node_instruction' && args.operation.note === finalA);
  await page.keyboard.sendCharacter(' 추가 요청'); const blank = await blankPoint(page); await page.mouse.click(blank.x, blank.y); await result(await savedFinalA);
  await page.waitForFunction(() => document.getElementById('feedback-target').textContent === 'General instruction for this draft');
  await selectNode('a');
  let saved = draftResponse(page, args => args.operation.type === 'retire_node'); await page.click('#retire-node'); await result(await saved); await idle(page);
  await page.waitForFunction(() => document.getElementById('notice').textContent === 'Node retired. Its agent instruction is kept and will be flagged in review.');
  assert.equal((await readDraft()).nodeInstructions.a, finalA);
  assert.match(await page.$eval('#node-instruction-list [data-instruction-node-id="a"]', node => node.textContent), /Retired node · will be flagged in review/);
  await page.click('#send-feedback'); await page.waitForSelector('#review-dialog[open]');
  assert.ok(await page.$('#review-changes [data-entity="node_instruction"]'));
  assert.ok(await page.$('#review-canvas [data-review-node-id="b"].has-instruction .instruction-badge'));
  assert.equal(await page.$eval('#review-submit', node => node.disabled), true);
  saved = draftResponse(page, args => args.operation.type === 'node_instruction' && args.operation.nodeId === 'a' && args.operation.note === '');
  await page.click('[data-remove-instruction="a"]'); await result(await saved);
  await page.waitForFunction(() => !document.getElementById('review-submit').disabled && document.getElementById('review-instruction-warnings').hidden);
  await page.click('#review-back'); await page.click('#draft-undo');
  await page.waitForSelector('#node-instruction-list [data-instruction-node-id="a"]'); await idle(page);

  await beginNode(page); await fillInput(page, '#node-label', 'Temporary instruction target');
  saved = draftResponse(page, args => args.operation.type === 'node'); await page.click('#save'); const created = await result(await saved); await idle(page);
  const temporary = created.graph.nodes.find(node => node.label === 'Temporary instruction target'); assert.ok(temporary);
  await saveNote(temporary.id, 'Keep the removed target request.');
  saved = draftResponse(page, args => args.operation.type === 'batch' && args.operation.operations.some(op => op.type === 'retire_node'));
  await page.click('#retire-selection'); await result(await saved); await idle(page);
  assert.match(await page.$eval(`#node-instruction-list [data-instruction-node-id="${temporary.id}"]`, node => node.textContent), /Removed node · will be flagged in review/);
  await page.click('#send-feedback'); await page.waitForSelector('#review-dialog[open]');
  assert.equal(await page.$$eval('#review-instruction-warning-list li', nodes => nodes.length), 2);
  assert.equal(await page.$eval('#review-submit', node => node.disabled), true);
  await page.click('#review-keep-retired-instructions'); await page.waitForFunction(() => !document.getElementById('review-submit').disabled);
  await page.click('#review-keep-retired-instructions'); assert.equal(await page.$eval('#review-submit', node => node.disabled), true);
  await page.click('#review-keep-retired-instructions'); await page.click('#review-submit'); await page.waitForSelector('#review-dialog:not([open])');
  const packets = (await call('feedback_read')).feedback; assert.equal(packets.length, 1);
  assert.equal(packets[0].note, 'General instructions remain separate.');
  assert.deepEqual([...packets[0].nodeInstructions].sort((a, b) => a.nodeId.localeCompare(b.nodeId)), [
    { nodeId: 'b', note: bNote, label: 'Beta', nodeStatus: 'confirmed' },
    { nodeId: 'a', note: finalA, label: 'Alpha', nodeStatus: 'retired' },
    { nodeId: temporary.id, note: 'Keep the removed target request.', label: null, nodeStatus: 'removed' },
  ].sort((a, b) => a.nodeId.localeCompare(b.nodeId)));
  return { sessionId, isolatedNodeText: true, generalText: true, multipleSelectionDisabled: true, badgesAndList: true, retiredAndRemovedWarnings: true, packetId: packets[0].id };
}
