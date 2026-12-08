# Distribution contract

## Deliverables

One shared CLI, two deliverables: an npm package of prebuilt Node ESM JavaScript and a Bun-compiled standalone executable per supported OS/architecture. Consumers need no source checkout, compiler or development dependencies. npm users need Node >=24.16; standalone users need neither Node nor Bun.

## Runtime and assets

- `axcanvas` (or `axcanvas serve`) runs in the foreground. `--host`, `--port`, `--db` override the corresponding existing environment variables. Default host remains 127.0.0.1; only explicit 0.0.0.0 enables trusted LAN use. `--help` and `--version` must not create a database or bind a port.
- `axcanvas watch --url ORIGIN --session ID [--after N] [--timeout-ms N]` reuses the one-shot watcher. Approval, silent empty waits, exactly one reviewed notification and no automatic acknowledgement remain unchanged. The dependency-free `/watch.mjs` source remains available for remote agents that cannot install the CLI.
- Runtime assets are loaded once and represented by one shared manifest. Source development resolves ELK through module resolution, not an assumed node_modules layout. Release builds embed the exact HTML/CSS/JS, ELK API/Worker, license/notices and standalone watcher source in a generated module. Both deliverables use that module; neither reads runtime assets from the repository or executable's working directory. Browser Worker URLs/CSP remain same-origin; no blob worker or CSP relaxation.
- Default database remains `.axcanvas/graph.sqlite` relative to invocation cwd, never the npm installation or npx cache. Print the resolved data path at startup. No automatic migration to a home directory, browser launch, daemon registration, network exposure or firewall modification.
- Keep existing storage/HTTP/semantic/layout schemas and node:sqlite. No Bun-specific database adapter or HTTP rewrite. Stop normally on SIGINT/SIGTERM. Compiled CLI termination must close owned HTTP waits and database; Windows forced process termination is separately distinguished from graceful Unix signal handling.

## Build and package

- A dedicated TypeScript emit config builds source and shared JavaScript into dist, rewriting relative .ts imports. Normal typecheck remains noEmit. Runtime dependencies remain external for Node; ELK is a build-time asset dependency. Build a static assets module so Bun can embed all browser assets without external files.
- npm `bin` points to the built CLI with a Node shebang. A `files` allowlist includes only dist, selected user docs, metadata and licenses. Exclude original TS, tests, generated screenshots, credentials and runtime data. Build in prepack, not consumer install/postinstall. No Puppeteer/Bun/TypeScript installation in production dependencies.
- Bun compilation consumes that same built CLI, embeds dependencies, and includes required MIT/EPL-2.0 notices. Compiler target/name is explicit for releases; local build defaults to host platform. Bundle completion is not proof that a foreign target executes.
- Release artifacts: Windows x64, Linux glibc x64/arm64, macOS x64/arm64. Each must run on a matching hosted runner before publication. No unsupported OS/CPU fallback. Record checksums; no signing claim without actual signing credentials.
- npm publication uses manual opt-in plus npm trusted publishing configuration. Workflow must validate tag/version before external release. Ordinary source pushes never publish packages. Building locally does not publish or reserve the npm name.

## Acceptance and TDD

1. First demonstrate failure installing the current tarball and invoking `axcanvas --version` without checkout scripts.
2. Build and pack; install the tarball into an empty consumer with production dependencies and install scripts disabled. Exercise npm's installed bin, help/version, default/overridden data path, static/legal/Worker assets, Host/Origin/schema enforcement, canonical data, draft/review/submission and one-shot CLI watch. Restart and verify persisted data.
3. Run the standalone binary from an empty working directory with no node_modules or source assets. Exercise the same API/CLI/data cases. Test invalid flags fail without creating a DB; retain current source API/watcher tests.
4. Use real Chrome against both installed server variants for native ELK Worker layouts and reviewed node/relationship authoring. Tests may import repository browser helpers but runtime servers may not load repository modules.
5. Inspect the actual tarball allowlist and demonstrate installs/runs without dev dependencies. CI repeats package and native host smoke on supported platforms; CI definitions do not imply completed foreign-platform runs.
6. Update installation, runtime agent instructions and release documentation; preserve existing source development commands through the common CLI. Never run npm publish or create a release merely to test packaging.

## Local build and consumer checks

From a checkout with Node >=24.16:

```sh
npm ci
npm run check
npm run test:package -- --browser
# Requires Bun 1.4.2:
npm run build:binary
npm run test:binary -- --browser
```

`test:package` builds through prepack, installs the actual tarball into an empty consumer using production dependencies and disabled install scripts, invokes npm's installed command, and exercises the runtime from another empty directory. It leaves the tested tarball under `artifacts/`. `test:binary` copies only the executable into an empty directory and repeats the consumer scenarios. Browser mode uses real Chrome and native ELK Workers, not a simulated layout. Temporary DBs are isolated; neither check publishes anything.

Source development is `npm start -- [serve options]`. Built Node invocation is `node dist/src/cli.js`. A native build writes `dist-binaries/axcanvas-OS-ARCH[.exe]` and a SHA-256 sidecar. Build another target explicitly, for example:

```sh
npm run build:binary -- --target bun-linux-arm64
# A custom output is optional:
npm run build:binary -- --target bun-windows-x64 --outfile dist-binaries/axcanvas-windows-x64.exe
```

Supported targets are bun-windows-x64, bun-linux-x64, bun-linux-arm64, bun-darwin-x64 and bun-darwin-arm64. Linux artifacts target glibc, not Alpine/musl. OS/runtime support follows the pinned Bun release; a current hosted-runner result does not prove compatibility with every older OS. No signing/notarization is configured. `--version` reports the application version, not compiler version; the compiler is pinned in build-binary.mjs and release.yml.

## Publishing

Local package builds and ordinary main-branch pushes publish nothing. The current workflow can publish both npm and GitHub Releases only when manually dispatched on a matching version tag with publish enabled, after all native verification jobs pass. The npm account, package ownership and protected environment are external prerequisites.

### Scripted version bump and npm publication

Maintainer contract: `npm run release -- patch|minor|major|current [--publish]` runs from the source checkout, not the installed package. Bump modes update package.json and package-lock.json together with npm version, without automatic Git commits/tags or version lifecycle scripts. `current` retains the version for first publication or a deliberate retry.

- Without `--publish`, prepare and verify only; never contact npm's publication endpoint.
- With `--publish`, check the public-registry login before modifying versions, then publish only after source checks and the installed-tarball browser scenario pass.
- Always build/test a fresh tarball for the resulting version and publish that exact artifact with install/lifecycle scripts disabled. Stop on the first failure; never publish an older artifact or automatically retry an uncertain publication.
- Preserve the bumped version on failure. Inspect registry state before retrying with `current`; do not silently roll back package metadata. No automatic Git push, release tag or GitHub Release creation.

```sh
# Prepare 0.1.1 from 0.1.0 without publishing:
npm run release -- patch
# After reviewing the prepared release, verify again and publish it:
npm run release -- current --publish
# Or bump, verify and publish in one explicit command:
npm run release -- minor --publish
```

`--publish` is a public external action and requires the intended npm account's ownership, verified email and interactive 2FA. This local npm-only path is independent of the five-platform GitHub release gate below. If using that combined CI publication path instead, prepare locally without `--publish`, commit the version files, and create the matching tag; do not publish the same version through both paths.

Historical verification before the scoped-name migration: the actual `patch` command in an isolated source copy advanced 0.1.0 to 0.1.1, passed 85 tests and TypeScript checks, and installed/exercised axcanvas-0.1.1.tgz with real Chrome/ELK Worker layout, review/submission and both region commands. It completed in prepare-only mode without publication. The working repository version was not changed; registry publication and other platforms were not exercised.

Scoped-name verification: source checks passed 85 tests and TypeScript. The scoped tarball `layorixinc-axcanvas-0.1.1.tgz` installed into a clean consumer and its `axcanvas --version` ran through offline npm exec in that consumer's working directory. Real Chrome/ELK Worker layout, review/submission, connected-component and matching-tag scenarios passed. Publication to npm and hosted release jobs were not run; the existing local version 0.1.1 was preserved.

### First npm publication

The npm package is `@layorixinc/axcanvas`, public, while the executable remains `axcanvas`. npm rejected the unscoped name as too similar to `canvas`; do not retry publishing that name. The examples below use version 0.1.1; use `npm run release -- current --publish` to resolve and verify the actual package.json version automatically. The publishing npm account must own the layorixinc user scope or have publication rights in the layorixinc npm organization; the GitHub organization name alone grants no npm permissions.

1. Create/sign in to the intended npm account, verify its email and enable account 2FA. Use interactive login rather than sharing a password, OTP or token in chat.
2. From this repository, log in to the public registry and confirm the publishing identity:

   ```sh
   npm login --registry=https://registry.npmjs.org
   npm whoami --registry=https://registry.npmjs.org
   ```

3. Test the current source and create/install the exact tarball. The package test leaves the artifact under artifacts/; do not substitute an older tarball:

   ```sh
   npm run check
   npm run test:package -- --browser
   ```

4. Review its contents, then publish that artifact once. The following publish command is a public external action, not a test; complete the npm 2FA prompt interactively:

   ```sh
   npm publish ./artifacts/layorixinc-axcanvas-0.1.1.tgz --ignore-scripts --access public --registry=https://registry.npmjs.org
   ```

5. Check registry metadata and the installed command:

   ```sh
   npm view @layorixinc/axcanvas@0.1.1 version dist.integrity --registry=https://registry.npmjs.org
   npx --registry=https://registry.npmjs.org @layorixinc/axcanvas@0.1.1 --version
   ```

The owner must perform/authorize the initial publication. Successful local installation does not prove npm ownership, login, email/2FA status or registry acceptance. These instructions use a manual first publication because the trusted-publisher form is configured in an existing package's settings. npm also supports staged publication, but this repository's workflow currently uses direct npm publish, not stage/approve.

### Subsequent releases through GitHub Actions

After the first package exists:

1. In GitHub repository Settings → Environments, create release and configure required reviewers.
2. In npm package `@layorixinc/axcanvas` Settings → Trusted publishing, add GitHub Actions with these exact values:

   | Field | Value |
   | --- | --- |
   | Organization or user | layorixinc |
   | Repository | axcanvas |
   | Workflow filename | release.yml |
   | Environment name | release |
   | Allowed actions | Enable direct npm publish; stage-only permission cannot run this workflow |

   Trusted publishing needs npm >=11.5.1 and Node >=22.14; the workflow pins npm 11.13.0 and Node 24.16. A new trusted publisher must successfully publish within two days or be recreated. Configure it near the first CI release. Do not store a long-lived NPM_TOKEN for this flow.
3. Prepare a **new unpublished version**, for example `npm run release -- patch` to prepare 0.1.2 after publishing 0.1.1. Review/commit the changes and create/push matching tag v0.1.2. The tag workflow builds five native targets and uploads artifacts only.
4. In GitHub Actions → Distribution release → Run workflow, select that matching tag and enable publish. Approve the release environment after all verification jobs pass. The job checks hashes, publishes the tested npm tarball without rebuilding it, then creates the public GitHub Release with binaries/checksums/notices.

**Do not enable publish on v0.1.1 if 0.1.1 was already published manually for this scoped package.** npm never permits overwriting a published name/version, even after unpublish. A non-publishing tag run can still build its binaries; the current combined publication job is not a way to create a GitHub-only release for an already-published npm version.

### Release record

| Version | State | Evidence |
| --- | --- | --- |
| 0.1.1 | Published manually on 2026-11-26 (registry also lists `0.0.0-stage` from a staged attempt). No Git tag; the version bump was committed later with 0.2.0. | `npm view @layorixinc/axcanvas time` |
| 0.2.0 | Prepared 2026-12-08 with `npm run release -- minor`: 90 source tests and TypeScript passed, and the installed tarball passed `npx`/API/browser consumer checks. Tag `v0.2.0` (`e3e7639`) passed the five-platform verification (Windows x64, Linux x64/arm64, macOS x64/arm64; run 48073196203) after two harness fixes: database paths are compared by resolved file identity (macOS `/var` symlink, Windows 8.3 names). | Contains `session_list`, the axbridge tool manifest, opt-in frame ancestors, the in-page layout fallback and cross-site page loads for published canvases (see CHANGELOG). |

Publishing 0.2.0 uses the GitHub workflow above. It needs the `release` environment and the npm trusted publisher (`release.yml`, environment `release`, direct `npm publish` allowed) to exist first, and a run with publish enabled on tag `v0.2.0`. Do not also publish 0.2.0 manually.

Retain corresponding application source tags and pinned compiler source references for rebuilding/relinking. If publication partially succeeds, inspect npm/GitHub state before retrying; neither success on one platform nor a workflow definition proves a complete release. No actual registry publication is performed by documentation checks.

Official requirements: [scoped public packages](https://docs.npmjs.com/creating-and-publishing-scoped-public-packages/), [2FA](https://docs.npmjs.com/requiring-2fa-for-package-publishing-and-settings-modification/), [trusted publishers](https://docs.npmjs.com/trusted-publishers/), [npm version](https://docs.npmjs.com/cli/v11/commands/npm-version/) and [npm publish](https://docs.npmjs.com/cli/v11/commands/npm-publish/).

## Runtime licensing and relinking

Original application code is MIT; ELK remains EPL-2.0 and Zod MIT. `axcanvas --licenses` prints embedded notices/license texts without starting a server. Standalone builds also expose /licenses/bun.txt with the exact upstream Bun 1.4.2 licensing inventory; [the checked-in notice](../licenses/Bun-LICENSE.md) links runtime dependencies and LGPL-covered JavaScriptCore/WebKit. Do not describe the entire executable as MIT-only.

Corresponding application source and build scripts are available from this repository's matching release tag. The compiler source is [Bun bun-v1.4.2](https://github.com/oven-sh/bun/tree/bun-v1.4.2); use its pinned WebKit revision and upstream build instructions in the notice to build a modified runtime. To relink the application:

```sh
# In the matching application source checkout; use Bun 1.4.2 as compiler:
npm ci
npm run build:binary -- --runtime-executable /absolute/path/to/modified/bun
```

Use a replacement runtime for the same target platform, or specify its matching --target. That option passes the replacement executable to Bun's --compile-executable-path instead of silently downloading/reusing the standard runtime. No application restriction on debugging or reverse engineering LGPL runtime modifications is imposed. Preserve source availability and relevant notices when redistributing; compiler changes require a fresh licensing/support review.

## Observed local verification — 2026-11-26

- Before implementation, a production-only installation of the original tarball could not run axcanvas --version: npm reported that it could not determine an executable.
- Source checks passed: 83 tests, TypeScript and public browser JavaScript syntax checks. The first package probe exposed prepack logging on stdout (fixed to stderr); a Host-header probe was changed to a real node:http request because fetch did not send the requested Host override.
- The actual npm tarball installed with production dependencies and install scripts disabled. npm exec invoked its CLI; TypeScript, Puppeteer and ELK were absent from consumer dependencies. Default/overridden DB paths, help/version/invalid options, all 16 embedded assets, Host/Origin/schema failures, durable layout/review/one-shot watch and restart persistence passed.
- A Bun 1.4.2 Windows x64 executable, copied alone into a fresh temporary directory, passed the same consumer scenarios, embedded runtime-license access and independence from invocation-directory .env settings. Windows subprocess tests force-terminate processes; they do not prove graceful SIGTERM behavior on Unix.
- Real Chrome ran 8 native Worker layout scenarios and 6 reviewed authoring scenarios against each installed variant, including cancellation, exact Undo, canonical races, node/relationship editing, rebase and final submission. Screenshots are local test-results/distribution-package.png and distribution-binary.png.
- Release workflow YAML parsed successfully. Native macOS/Linux runners, modified-runtime relinking, signing/notarization and actual registry/GitHub publication were not exercised locally. No user document was edited, no paid model session was started, and neither npm publish nor GitHub Release creation ran.

## Region-layout distribution update — 2026-11-26

Both local artifacts were rebuilt with the shared regions.js asset instead of neighborhood.js. In addition to the initial 8 layout and 6 authoring scenarios, each installed variant passed 9 tag/region scenarios covering connected-component and original-selected-tag targeting, counts, scoped/fixed geometry, exact Undo, reload and final reviewed publication. Source checks now pass 85 tests and the full source browser suite. This extends the local Windows evidence only; publication and foreign-platform execution remain unclaimed.
