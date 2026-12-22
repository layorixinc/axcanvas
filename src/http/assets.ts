import { readFile, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const javascript = 'text/javascript; charset=utf-8';
const plain = 'text/plain; charset=utf-8';
const root = new URL('../../', import.meta.url);
/** Every browser module under public/ at /<path>.js and every isomorphic module under src/shared/ at /shared/<file>.js. */
async function modules(dir: string, prefix: string): Promise<Array<[string, [URL, string]]>> {
  const files = await readdir(new URL(dir, root), { recursive: true });
  return files.map(file => file.split('\\').join('/')).filter(file => file.endsWith('.js')).sort()
    .map(file => [`${prefix}${file}`, [new URL(dir + file, root), javascript]]);
}
const files: Record<string, [URL | string, string]> = {
  '/': [new URL('public/index.html', root), 'text/html; charset=utf-8'],
  ...Object.fromEntries(await modules('public/', '/')),
  ...Object.fromEntries(await modules('src/shared/', '/shared/')),
  '/style.css': [new URL('public/style.css', root), 'text/css; charset=utf-8'],
  '/vendor/elk-api.js': [require.resolve('elkjs/lib/elk-api.js'), javascript],
  '/vendor/elk-worker.js': [require.resolve('elkjs/lib/elk-worker.min.js'), javascript],
  // In-page fallback, loaded only when the layout Worker cannot start.
  '/vendor/elk.bundled.js': [require.resolve('elkjs/lib/elk.bundled.js'), javascript],
  '/third-party-notices.txt': [new URL('THIRD-PARTY-NOTICES.txt', root), plain],
  '/licenses/elkjs.txt': [new URL('licenses/ELKjs-LICENSE.txt', root), plain],
  '/licenses/axcanvas.txt': [new URL('LICENSE', root), plain],
  '/licenses/zod.txt': [new URL('licenses/Zod-LICENSE.txt', root), plain],
  '/watch.mjs': [new URL('src/watcher/watch.mjs', root), javascript],
};

// Loaded once in development; release builds replace this module with these exact bytes.
export const assets: Record<string, [string, string]> = Object.fromEntries(await Promise.all(
  Object.entries(files).map(async ([route, [path, mime]]) => [route, [await readFile(path, 'utf8'), mime]])
));
