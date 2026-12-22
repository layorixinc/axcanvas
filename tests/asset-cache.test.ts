import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer, assets } from '../src/http/index.ts';

// A browser must never combine a newer page with older cached modules (see docs/ARCHITECTURE.md, startup failures).
test('every embedded asset is served with Cache-Control: no-store', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'axcanvas-assets-'));
  const app = await startServer({ port: 0, dbPath: join(dir, 'data.sqlite') });
  try {
    const cached = [];
    for (const route of Object.keys(assets)) {
      const response = await fetch(app.url + route); await response.arrayBuffer();
      assert.equal(response.status, 200, route);
      if (response.headers.get('cache-control') !== 'no-store') cached.push(`${route}: ${response.headers.get('cache-control')}`);
    }
    assert.deepEqual(cached, []);
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});
