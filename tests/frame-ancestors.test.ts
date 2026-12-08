import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { startServer } from '../src/server.ts';

/** Raw HTTP: fetch rewrites sec-fetch-* (forbidden request headers), so browser-style metadata must be sent by hand. */
function call(url: string, path: string, headers: Record<string, string>, method = 'GET', body?: string) {
  const target = new URL(url);
  return new Promise<{ status: number; csp: string }>((resolve, reject) => {
    const req = request({ host: target.hostname, port: target.port, path, method, headers: { 'content-type': 'application/json', ...headers } }, res => {
      res.resume(); res.on('end', () => resolve({ status: res.statusCode!, csp: String(res.headers['content-security-policy'] ?? '') }));
    });
    req.on('error', reject); req.end(body);
  });
}
const framed = { 'sec-fetch-site': 'cross-site', 'sec-fetch-dest': 'iframe', 'sec-fetch-mode': 'navigate' };

test('without frame ancestors the canvas refuses framing; with approved ancestors only the framed document is admitted cross-site', async () => {
  const closed = await startServer({ port: 0, dbPath: ':memory:' });
  try {
    assert.equal((await call(closed.url, '/', framed)).status, 403);
    assert.match((await call(closed.url, '/', {})).csp, /frame-ancestors 'none'/);
  } finally { await closed.close(); }
  const open = await startServer({ port: 0, dbPath: ':memory:', frameAncestors: ['https://mcp-endpoint-abc.web-sandbox.oaiusercontent.com', 'https://*.claudeusercontent.com'] });
  try {
    const document = await call(open.url, '/', framed);
    assert.equal(document.status, 200);
    assert.match(document.csp, /frame-ancestors https:\/\/mcp-endpoint-abc\.web-sandbox\.oaiusercontent\.com https:\/\/\*\.claudeusercontent\.com;/);
    assert.equal((await call(open.url, '/app.js', { 'sec-fetch-site': 'cross-site', 'sec-fetch-dest': 'script', 'sec-fetch-mode': 'no-cors' })).status, 403);
    assert.equal((await call(open.url, '/api/agent/v1', { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'cors' }, 'POST', '{}')).status, 403);
  } finally { await open.close(); }
  await assert.rejects(startServer({ port: 0, dbPath: ':memory:', frameAncestors: ['http://insecure.example'] }), /https origins/);
});
