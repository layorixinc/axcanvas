import { spawnSync } from 'node:child_process';
import { access, readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { parseArgs } from 'node:util';

const root = resolve(import.meta.dirname, '..');
const registry = '--registry=https://registry.npmjs.org';
const usage = 'Usage: npm run release -- patch|minor|major|current [--publish]';

try {
  const { values, positionals } = parseArgs({
    options: { publish: { type: 'boolean', default: false } },
    allowPositionals: true,
    strict: true,
  });
  const [bump] = positionals;
  if (positionals.length !== 1 || !['patch', 'minor', 'major', 'current'].includes(bump)) throw new Error(usage);
  const npm = process.env.npm_execpath;
  if (!npm) throw new Error(usage);
  const run = args => {
    console.log(`> npm ${args.join(' ')}`);
    const result = spawnSync(process.execPath, [npm, ...args], { cwd: root, stdio: 'inherit' });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`npm ${args[0]} failed (${result.signal ?? result.status}); stopping without retry.`);
  };

  if (values.publish) run(['whoami', registry]);
  if (bump !== 'current') run(['version', bump, '--no-git-tag-version', '--ignore-scripts', '--save=true']);
  const metadata = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const lock = JSON.parse(await readFile(join(root, 'package-lock.json'), 'utf8'));
  if (lock.version !== metadata.version || lock.packages[''].version !== metadata.version) throw new Error('Package and lockfile versions differ; nothing was published.');
  run(['run', 'check']);
  run(['run', 'test:package', '--', '--browser']);
  const filename = `${metadata.name.replace(/^@/, '').replace('/', '-')}-${metadata.version}.tgz`;
  const tarball = join(root, 'artifacts', filename);
  await access(tarball);
  if (values.publish) {
    run(['publish', tarball, '--ignore-scripts', '--access', 'public', registry]);
    console.log(`Published ${metadata.name}@${metadata.version}.`);
  } else {
    console.log(`Prepared ${metadata.name}@${metadata.version}: ${tarball}`);
    console.log('Nothing published. Review changes, then run: npm run release -- current --publish');
  }
} catch (error) {
  console.error(`axcanvas release: ${error instanceof Error ? error.message : String(error)}`);
  console.error('Version changes are retained. Inspect npm registry state before any publication retry.');
  process.exitCode = 1;
}
