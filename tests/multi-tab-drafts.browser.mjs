import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { showPanel } from './workspace-helpers.mjs';

// Tabs of one browser share the session draft; they must follow each other and never get stuck on a stale version.
export async function verifyMultiTabDrafts(browser, baseUrl) {
  const sessionId = `multi-tab-${randomUUID()}`, cases = [];
  const call = async (tool, args = {}) => {
    const r = await fetch(baseUrl + '/api/agent/v1', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requestId: randomUUID(), sessionId, tool, arguments: args, actor: 'user' }) });
    const body = await r.json(); assert.equal(r.status, 200, JSON.stringify(body)); return body.result;
  };
  const node = id => ({ id, kind: 'concept', label: `Node ${id}`, detail: '', status: 'confirmed', sources: [] });
  await call('session_open', { title: 'Two tabs, one draft' });
  await call('graph_commit', { baseRevision: 0, answerId: 'fixture', nodes: ['a', 'b', 'c'].map(node), edges: [] });
  await call('graph_layout', { baseRevision: 1, baseLayoutRevision: 0, mode: 'move', positions: { a: { x: 0, y: 0 }, b: { x: 500, y: 0 }, c: { x: 1000, y: 0 } } });
  const open = async () => {
    const page = await browser.newPage(); await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
    await page.goto(`${baseUrl}/#${sessionId}`); await page.waitForSelector('#nodes [data-node-id="c"]');
    await page.waitForFunction(() => !document.getElementById('send-feedback').disabled); return page;
  };
  const a = await open(), b = await open();
  const draftId = await a.evaluate(id => localStorage.getItem(`axcanvas-draft:${id}`), sessionId);
  assert.equal(await b.evaluate(id => localStorage.getItem(`axcanvas-draft:${id}`), sessionId), draftId, 'both tabs share the draft');
  const transform = (page, id) => page.$eval(`#nodes [data-node-id="${id}"]`, e => e.getAttribute('transform'));
  const responses = (page, tool) => { const seen = []; const on = async r => { if (r.url().endsWith('/api/agent/v1') && r.request().method() === 'POST' && JSON.parse(r.request().postData()).tool === tool) seen.push({ status: r.status(), body: await r.json() }); }; page.on('response', on); return { seen, stop: () => page.off('response', on) }; };
  async function drag(page, id, dx, dy) {
    await page.bringToFront();
    const box = await page.$eval(`#nodes [data-node-id="${id}"]`, e => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    const saved = page.waitForResponse(r => r.url().endsWith('/api/agent/v1') && r.request().method() === 'POST' && JSON.parse(r.request().postData()).tool === 'draft_change' && r.status() === 200);
    await page.mouse.move(box.x, box.y); await page.mouse.down(); await page.mouse.move(box.x + dx, box.y + dy, { steps: 8 }); await page.mouse.up();
    const result = (await (await saved).json()).result;
    await page.waitForFunction(() => !document.getElementById('send-feedback').disabled && !document.getElementById('draft-version').textContent.includes('Saving'));
    return result;
  }
  const canonicalConflict = page => page.evaluate(() => !document.getElementById('workspace-conflict').hidden || !document.getElementById('edit-warning').hidden);

  // 1. A saved change appears in the other tab without reload.
  let draft = await drag(a, 'a', 90, 60);
  const movedA = `translate(${draft.graph.positions.a.x},${draft.graph.positions.a.y})`;
  await b.waitForFunction(expected => document.querySelector('#nodes [data-node-id="a"]').getAttribute('transform') === expected, {}, movedA);
  cases.push('other-tab-follows-saved-draft');

  // 2. A tab that missed an update keeps its drag instead of snapping back. B is already visible, so only the
  //    rejected save can reveal the out-of-band change (no broadcast, no visibility change).
  await b.bringToFront(); await b.waitForFunction(() => !document.getElementById('draft-version').textContent.includes('Saving'));
  let current = await call('draft_read', { draftId });
  await call('draft_change', { draftId, baseDraftVersion: current.version, operation: { type: 'move', nodeId: 'b', position: { x: 900, y: 500 } } });
  const bChanges = responses(b, 'draft_change');
  draft = await drag(b, 'c', -120, 90); bChanges.stop();
  assert.deepEqual(bChanges.seen.map(item => item.status), [409, 200], 'one rejected stale attempt, then the move at the latest version');
  current = await call('draft_read', { draftId });
  assert.deepEqual(current.graph.positions.b, { x: 900, y: 500 }, 'the other change is kept');
  assert.deepEqual(current.graph.positions.c, draft.graph.positions.c, 'the dragged position is saved');
  assert.equal(await transform(b, 'c'), `translate(${current.graph.positions.c.x},${current.graph.positions.c.y})`, 'no snap-back');
  assert.equal(await transform(b, 'b'), 'translate(900,500)');
  assert.equal(await canonicalConflict(b), false, 'a draft version conflict is not a canonical conflict');
  cases.push('stale-tab-move-is-kept');

  // 3. Other stale changes are not applied over the newer draft; the tab shows the latest draft and asks to repeat.
  current = await call('draft_read', { draftId });
  await call('draft_change', { draftId, baseDraftVersion: current.version, operation: { type: 'move', nodeId: 'a', position: { x: 40, y: 700 } } });
  await b.bringToFront(); await b.click('#nodes [data-node-id="b"]'); await showPanel(b);
  const rejected = b.waitForResponse(r => r.url().endsWith('/api/agent/v1') && r.request().method() === 'POST' && JSON.parse(r.request().postData()).tool === 'draft_change' && r.status() === 409);
  await b.click('#feedback-note'); await b.keyboard.type('Check b');
  await rejected;
  await b.waitForFunction(() => document.getElementById('notice').textContent.startsWith('This draft changed in another tab. The latest version is now shown; repeat your change.'));
  await b.waitForFunction(() => document.querySelector('#nodes [data-node-id="a"]').getAttribute('transform') === 'translate(40,700)');
  assert.equal((await call('draft_read', { draftId })).nodeInstructions.b, undefined, 'the stale instruction was not applied');
  assert.equal(await b.$eval('#feedback-note', e => e.value), 'Check b', 'typed input is kept');
  const repeated = b.waitForResponse(r => r.url().endsWith('/api/agent/v1') && r.request().method() === 'POST' && JSON.parse(r.request().postData()).tool === 'draft_change' && r.status() === 200);
  await b.keyboard.type('!'); await repeated;
  await b.waitForFunction(() => !document.getElementById('draft-version').textContent.includes('Saving'));
  assert.equal((await call('draft_read', { draftId })).nodeInstructions.b, 'Check b!');
  assert.equal(await canonicalConflict(b), false);
  cases.push('stale-non-move-change-asks-to-repeat');

  // 4. A draft submitted in another tab reopens this tab on the browser's current draft.
  current = await call('draft_read', { draftId });
  const review = await call('draft_review', { draftId, baseDraftVersion: current.version });
  await call('draft_submit', { draftId, baseDraftVersion: current.version, reviewToken: review.token });
  await a.evaluate(message => new BroadcastChannel('axcanvas-drafts').postMessage(message), { sessionId, draftId });
  await b.waitForFunction(() => document.getElementById('notice').textContent === 'This draft was submitted in another tab. Opened the current draft.');
  const reopened = await b.evaluate(id => localStorage.getItem(`axcanvas-draft:${id}`), sessionId);
  assert.notEqual(reopened, draftId); assert.equal((await call('draft_read', { draftId: reopened })).state, 'editing');
  cases.push('submitted-elsewhere-reopens-current-draft');

  await a.close(); await b.close();
  return { sessionId, cases };
}
