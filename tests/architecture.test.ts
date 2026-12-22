// Enforces the module contracts in docs/ARCHITECTURE.md. Change both together.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve, dirname, relative } from 'node:path';
import { assets } from '../src/http/index.ts';

const root = resolve(import.meta.dirname, '..');
const posix = (path: string) => path.split('\\').join('/');
const sourceFiles = (dir: string, pattern: RegExp) => readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' })
  .map(file => posix(join(dir, file))).filter(file => pattern.test(file)).sort();
const code = (file: string) => readFileSync(join(root, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
function specifiers(file: string) {
  const text = code(file), found: string[] = [];
  for (const pattern of [/(?:^|[;\s])import\s+(?:type\s+)?(?:[\w*{}\s,$]+?\s+from\s+)?['"]([^'"]+)['"]/g, /(?:^|[;\s])export\s+(?:type\s+)?[\w*{}\s,$]+?\s+from\s+['"]([^'"]+)['"]/g, /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g]) {
    for (const match of text.matchAll(pattern)) found.push(match[1]);
  }
  return found;
}

const serverModules = ['shared', 'domain', 'store', 'agent', 'feedback', 'http', 'watcher'] as const;
const entries: Record<string, string | null> = {
  shared: null, // every shared file is a public entry
  domain: 'src/domain/index.ts', store: 'src/store/index.ts', agent: 'src/agent/index.ts',
  feedback: 'src/feedback/index.ts', http: 'src/http/index.ts', watcher: 'src/watcher/watch.mjs',
};
const allowed: Record<string, string[]> = {
  shared: [],
  domain: ['shared', 'zod'],
  store: ['domain', 'node'],
  agent: ['store', 'domain', 'zod'],
  feedback: ['domain', 'shared'],
  http: ['agent', 'store', 'domain', 'feedback', 'node'],
  watcher: ['node'],
  cli: ['http', 'watcher', 'node', 'package.json'],
};
const serverFiles = sourceFiles('src', /\.(ts|js|mjs)$/);
const moduleOf = (file: string) => file === 'src/cli.ts' ? 'cli' : file.split('/')[1];

/** Server dependency edges: [importer file, importer module, target module, resolved target file or null]. */
function serverEdges() {
  const edges: Array<{ file: string; from: string; to: string; target: string | null; specifier: string }> = [];
  for (const file of serverFiles) for (const specifier of specifiers(file)) {
    if (specifier.startsWith('.')) {
      const target = posix(relative(root, resolve(root, dirname(file), specifier)));
      const to = target === 'package.json' ? 'package.json' : target.startsWith('src/') ? moduleOf(target) : `outside:${target}`;
      edges.push({ file, from: moduleOf(file), to, target, specifier });
    } else {
      const to = specifier.startsWith('node:') ? 'node' : specifier.startsWith('@') ? specifier.split('/').slice(0, 2).join('/') : specifier.split('/')[0];
      edges.push({ file, from: moduleOf(file), to, target: null, specifier });
    }
  }
  return edges;
}

test('every server source file belongs to a documented module folder', () => {
  const stray = serverFiles.filter(file => file !== 'src/cli.ts' && (file.split('/').length < 3 || !(serverModules as readonly string[]).includes(file.split('/')[1])));
  assert.deepEqual(stray, [], 'Move these files into a module folder from docs/ARCHITECTURE.md');
  for (const [module, entry] of Object.entries(entries)) if (entry) assert.ok(serverFiles.includes(entry), `${module} must expose its entry ${entry}`);
});

test('server modules import only allowed modules, through their entries, and never browser code', () => {
  const violations = [];
  for (const edge of serverEdges()) {
    if (edge.from === edge.to) continue;
    if (!allowed[edge.from]?.includes(edge.to)) violations.push(`${edge.file}: ${edge.from} may not import ${edge.to} (${edge.specifier})`);
    else if (edge.target && entries[edge.to] && edge.target !== entries[edge.to]) violations.push(`${edge.file}: import ${edge.to} through ${entries[edge.to]}, not ${edge.target}`);
  }
  assert.deepEqual(violations, []);
});

test('server module dependencies form no cycle', () => {
  const graph = new Map<string, Set<string>>();
  for (const edge of serverEdges()) if (edge.from !== edge.to && edge.target) (graph.get(edge.from) ?? graph.set(edge.from, new Set()).get(edge.from)!).add(edge.to);
  const state = new Map<string, 'visiting' | 'done'>(), cycles: string[] = [];
  const visit = (node: string, path: string[]) => {
    if (state.get(node) === 'done') return;
    if (state.get(node) === 'visiting') { cycles.push([...path.slice(path.indexOf(node)), node].join(' -> ')); return; }
    state.set(node, 'visiting');
    for (const next of graph.get(node) ?? []) visit(next, [...path, node]);
    state.set(node, 'done');
  };
  for (const node of graph.keys()) visit(node, []);
  assert.deepEqual(cycles, []);
});

test('shared modules stay isomorphic: no DOM globals, Node builtins or packages', () => {
  const offenders = sourceFiles('src/shared', /\.js$/).filter(file => /\b(document|window|navigator|localStorage|process)\b/.test(code(file)) || specifiers(file).some(specifier => !specifier.startsWith('./')));
  assert.deepEqual(offenders, []);
});

const browserFiles = sourceFiles('public', /\.js$/);
const browserUrl = (file: string) => file.replace(/^public/, '');

test('every browser module and shared module is served, and every browser import resolves to a served asset', () => {
  for (const file of browserFiles) assert.ok(Object.hasOwn(assets, browserUrl(file)), `${file} must be served at ${browserUrl(file)}`);
  for (const file of sourceFiles('src/shared', /\.js$/)) assert.ok(Object.hasOwn(assets, file.replace(/^src/, '')), `${file} must be served at ${file.replace(/^src/, '')}`);
  const unresolved = [];
  for (const file of [...browserFiles, ...sourceFiles('src/shared', /\.js$/)]) for (const specifier of specifiers(file)) {
    const servedFrom = file.startsWith('public/') ? browserUrl(file) : file.replace(/^src/, '');
    const url = specifier.startsWith('/') ? specifier : specifier.startsWith('.') ? new URL(specifier, `http://x${servedFrom}`).pathname : null;
    if (!url || !Object.hasOwn(assets, url)) unresolved.push(`${file}: ${specifier}`);
  }
  assert.deepEqual(unresolved, []);
});

test('browser core modules depend only on core and shared modules', () => {
  const violations = browserFiles.filter(file => file.startsWith('public/core/'))
    .flatMap(file => specifiers(file).filter(specifier => !/^\/(core|shared)\//.test(specifier)).map(specifier => `${file}: ${specifier}`));
  assert.deepEqual(violations, []);
});

test('only public/app.js and public/boot.js run code at load time; other browser modules register behavior in init functions', () => {
  const declaration = /^(\s|import|export|const|let|function|async function|class|[}\])]|$)/;
  const violations = browserFiles.filter(file => file !== 'public/app.js' && file !== 'public/boot.js')
    .flatMap(file => code(file).split('\n').flatMap((line, index) => declaration.test(line) ? [] : [`${file}:${index + 1}: ${line.slice(0, 80)}`]));
  assert.deepEqual(violations, []);
});
