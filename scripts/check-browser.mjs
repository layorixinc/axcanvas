// Syntax-check every browser-delivered module (public/ and isomorphic src/shared/) without a browser.
import { readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const files = ['public', 'src/shared'].flatMap(dir => readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' })
  .filter(file => file.endsWith('.js')).map(file => join(dir, file)));
for (const file of files) execFileSync(process.execPath, ['--check', file], { cwd: root, stdio: 'inherit' });
console.log(`Syntax-checked ${files.length} browser modules.`);
