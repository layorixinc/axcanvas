import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { startServer } from '../src/http/index.ts';

test('the axbridge manifest describes every registry tool as an HTTP function whose mapping reproduces the agent envelope', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'axcanvas-manifest-'));
  const app = await startServer({ port: 0, dbPath: join(dir, 'data.sqlite') });
  try {
    const response = await fetch(app.url + '/api/agent/v1/axbridge-manifest.json');
    assert.equal(response.status, 200); assert.match(response.headers.get('content-type') ?? '', /^application\/json/);
    const manifest = await response.json() as { version: number; endpoint: string; tools: Array<{ name: string; description: string; access: 'read' | 'write'; inputSchema: Record<string, unknown>; http: { method: string; path: string; pathParams: object; query: object; body: Record<string, unknown> } }> };
    assert.equal(manifest.version, 1); assert.equal(manifest.endpoint, app.url + '/api');
    const registry = (await (await fetch(app.url + '/api/agent/v1', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requestId: randomUUID(), tool: 'tools_list', arguments: {}, actor: 'agent' }) })).json()).result.tools as Array<{ name: string; sessionRequired: boolean; annotations: { readOnlyHint: boolean }; inputSchema: Record<string, unknown> }>;
    assert.deepEqual(manifest.tools.map(t => t.name), registry.map(t => t.name));
    for (const tool of manifest.tools) {
      const upstream = registry.find(t => t.name === tool.name)!;
      assert.equal(tool.access, upstream.annotations.readOnlyHint ? 'read' : 'write');
      assert.equal(tool.http.method, 'POST'); assert.equal(tool.http.path, '/agent/v1');
      const required = tool.inputSchema.required as string[];
      assert.ok(required.includes('requestId') && required.includes('arguments'));
      assert.equal(required.includes('sessionId'), upstream.sessionRequired, tool.name);
      assert.deepEqual(tool.http.body.tool, { literal: tool.name }); assert.deepEqual(tool.http.body.actor, { literal: 'agent' });
      assert.deepEqual(tool.http.body.requestId, { argument: 'requestId' }); assert.deepEqual(tool.http.body.arguments, { argument: 'arguments' });
      assert.deepEqual('sessionId' in tool.http.body, upstream.sessionRequired);
      // Nested argument schema is the registry's own schema minus executable regex keywords.
      assert.equal(JSON.stringify((tool.inputSchema.properties as Record<string, unknown>).arguments).includes('"pattern"'), false);
      assert.equal(JSON.stringify(tool).includes('"$ref"'), false);
    }
    // Invoking through the manifest mapping works exactly like a direct envelope call.
    const open = manifest.tools.find(t => t.name === 'session_open')!;
    const body = { requestId: randomUUID(), sessionId: 'via-manifest', arguments: { title: 'Manifest proof' }, tool: (open.http.body.tool as { literal: string }).literal, actor: 'agent' };
    const called = await fetch(manifest.endpoint + open.http.path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal(called.status, 200);
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('the manifest endpoint stays on the fetched local host even when a public URL is configured', async () => {
  const app = await startServer({ port: 0, dbPath: ':memory:', publicUrl: 'https://axcanvas.example' });
  try {
    const response = await fetch(`${app.url}/api/agent/v1/axbridge-manifest.json`);
    const body = await response.json() as { endpoint: string };
    assert.equal(response.status, 200);
    assert.equal(body.endpoint, `${app.url}/api`);
    const guide = await (await fetch(`${app.url}/agents.md`)).text();
    assert.ok(guide.includes('https://axcanvas.example'));
  } finally { await app.close(); }
});
