import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openMenu, draftResponse, result } from './workspace-helpers.mjs';

// When the layout Worker cannot start (blocked script, CSP, wrapped Worker), Auto layout still completes in the page.
export async function verifyLayoutWithoutWorker(browser, baseUrl) {
  const sessionId = `layout-fallback-${randomUUID()}`;
  const call = async (tool, args = {}) => {
    const r = await fetch(baseUrl + '/api/agent/v1', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requestId: randomUUID(), sessionId, tool, arguments: args, actor: 'user' }) });
    const body = await r.json(); assert.equal(r.status, 200, JSON.stringify(body)); return body.result;
  };
  const node = id => ({ id, kind: 'concept', label: id, detail: 'Fallback fixture', status: 'confirmed', sources: [] });
  await call('session_open', { title: 'Layout fallback regression' });
  await call('graph_commit', { baseRevision: 0, answerId: 'fixture', nodes: ['a', 'b', 'c'].map(node), edges: [{ id: 'ab', source: 'a', target: 'b', relation: 'uses', status: 'active' }, { id: 'bc', source: 'b', target: 'c', relation: 'uses', status: 'active' }] });
  const before = await call('graph_read');
  const page = await browser.newPage(), requested = [];
  try {
    await page.setRequestInterception(true);
    page.on('request', request => {
      const path = new URL(request.url()).pathname; requested.push(path);
      if (path === '/vendor/elk-worker.js') return request.abort('blockedbyclient');
      return request.continue();
    });
    await page.setViewport({ width: 1440, height: 960, deviceScaleFactor: 1 });
    await page.goto(`${baseUrl}/#${sessionId}`); await page.waitForSelector('.graph-node');
    await page.waitForFunction(() => !document.getElementById('send-feedback').disabled);
    const response = draftResponse(page, args => args.operation.type === 'layout');
    await openMenu(page, 'arrange'); await page.select('#layout-direction', 'DOWN'); await page.click('#auto-layout');
    const draft = await result(await response);
    await page.waitForSelector('#layout-status[data-state="idle"]');
    assert.ok(requested.includes('/vendor/elk-worker.js'), 'the Worker path is still tried first');
    assert.ok(requested.includes('/vendor/elk.bundled.js'), 'the in-page engine is loaded only after the Worker failed');
    const ys = ['a', 'b', 'c'].map(id => draft.graph.positions[id].y);
    assert.ok(ys[0] < ys[1] && ys[1] < ys[2], `DOWN layout orders the chain: ${ys}`);
    assert.match(await page.$eval('#notice', e => e.textContent), /in the page/i);
    assert.equal((await call('graph_read')).revision, before.revision, 'layout stays draft-local'); assert.equal(draft.graph.layoutDirection, 'DOWN');
    return { sessionId, requested: requested.filter(p => p.startsWith('/vendor/')) };
  } finally { await page.close(); }
}
