import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// Uncaught failures must be visible on the page, and a failed startup must not touch stored data.
export async function verifyStartupErrors(browser, baseUrl) {
  const sessionId = `startup-errors-${randomUUID()}`;
  const call = async (tool, args = {}) => {
    const r = await fetch(baseUrl + '/api/agent/v1', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requestId: randomUUID(), sessionId, tool, arguments: args, actor: 'user' }) });
    const body = await r.json(); assert.equal(r.status, 200, JSON.stringify(body)); return body.result;
  };
  await call('session_open', { title: 'Startup error visibility' });
  await call('graph_commit', { baseRevision: 0, answerId: 'fixture', nodes: [{ id: 'a', kind: 'concept', label: 'Kept node', detail: '', status: 'confirmed', sources: [] }], edges: [] });
  const before = await call('graph_read');
  const banner = page => page.$eval('#app-error', e => ({ role: e.getAttribute('role'), text: e.textContent, visible: e.getBoundingClientRect().height > 0 })).catch(() => null);
  const cases = [];

  // 1. Version skew as reported: a newer page with an older workspace.js that still expects the Agent tab.
  const stale = await browser.newPage(), staleApi = [];
  try {
    await stale.setRequestInterception(true);
    stale.on('request', async request => {
      const path = new URL(request.url()).pathname;
      if (path === '/api/agent/v1') staleApi.push(path);
      if (path !== '/workspace/workspace.js') return request.continue();
      const current = await (await fetch(baseUrl + path)).text();
      assert.ok(current.includes("['properties', 'history']"), 'fixture must find the current tab list');
      request.respond({ status: 200, contentType: 'text/javascript; charset=utf-8', body: current.replace("['properties', 'history']", "['properties', 'agent', 'history']") });
    });
    await stale.goto(`${baseUrl}/#${sessionId}`);
    await stale.waitForSelector('#app-error');
    const shown = await banner(stale);
    assert.equal(shown.role, 'alert'); assert.equal(shown.visible, true);
    assert.match(shown.text, /^The canvas failed to start: .*addEventListener.*Your saved data is safe\./s);
    assert.match(shown.text, /Ctrl\+Shift\+R/);
    assert.equal(await stale.$eval('html', e => e.dataset.appReady ?? null), null);
    assert.deepEqual(staleApi, [], 'a failed startup makes no draft or graph request');
    cases.push('stale-module-startup-failure-is-visible');
  } finally { await stale.close(); }

  // 2. A module that cannot load at all.
  const missing = await browser.newPage();
  try {
    await missing.setRequestInterception(true);
    missing.on('request', request => new URL(request.url()).pathname === '/core/state.js' ? request.respond({ status: 404, body: 'missing' }) : request.continue());
    await missing.goto(`${baseUrl}/#${sessionId}`);
    await missing.waitForSelector('#app-error');
    assert.match((await banner(missing)).text, /^The canvas failed to start: .*\/app\.js/s);
    await Promise.all([missing.waitForNavigation(), missing.click('#app-error [data-action="reload"]')]);
    await missing.waitForSelector('#app-error');
    cases.push('missing-module-startup-failure-is-visible');
  } finally { await missing.close(); }

  // 3. Normal startup shows nothing; later uncaught errors and rejections are visible and dismissible.
  const healthy = await browser.newPage();
  try {
    // Errors and rejections from Puppeteer's evaluate count as cross-origin (muted); app modules are same-origin, so inject same-origin probes.
    const probes = { '/__probe-error.js': "setTimeout(() => { throw new TypeError('Injected failure'); });", '/__probe-rejection.js': "Promise.reject(new Error('Injected rejection'));" };
    await healthy.setRequestInterception(true);
    healthy.on('request', request => { const probe = probes[new URL(request.url()).pathname]; return probe ? request.respond({ status: 200, contentType: 'text/javascript', body: probe }) : request.continue(); });
    await healthy.goto(`${baseUrl}/#${sessionId}`); await healthy.waitForSelector('.graph-node');
    assert.equal(await healthy.$eval('html', e => e.dataset.appReady), 'true');
    assert.equal(await banner(healthy), null);
    await healthy.addScriptTag({ url: '/__probe-error.js' });
    await healthy.waitForSelector('#app-error');
    assert.match((await banner(healthy)).text, /^The canvas hit an unexpected error: .*Injected failure.*Saved drafts are safe\./s);
    await healthy.click('#app-error [data-action="dismiss"]'); assert.equal(await banner(healthy), null);
    await healthy.addScriptTag({ url: '/__probe-rejection.js' });
    await healthy.waitForSelector('#app-error');
    assert.match((await banner(healthy)).text, /Injected rejection/);
    cases.push('runtime-errors-and-rejections-are-visible-and-dismissible');
  } finally { await healthy.close(); }

  assert.deepEqual(await call('graph_read'), before, 'error reporting never changes stored data');
  return { sessionId, cases };
}
