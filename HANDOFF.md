# axcanvas — session handoff

Prepared 2026-11-28; updated 2026-12-22 after the modularization and the unreleased fixes listed below. This is source-checkout continuation context, not the generated runtime `/agents.md` guide. Implementation files and current repository state take precedence over this historical snapshot. No credentials, private canvas IDs or live graph contents belong here.

## Resume here

1. Read [AGENTS.md](AGENTS.md), this document, [README.md](README.md), [SECURITY.md](SECURITY.md) and the task-specific design document before changing code.
2. Inspect the current branch, working tree and relevant files. Preserve any uncommitted edits you did not make; do not reset, silently commit or overwrite them.
3. Determine whether the next task belongs to axcanvas or the independent sibling project `../axbridge`. Cloud publication/authentication/MCP infrastructure belongs to axbridge; changes to this application's behavior require an explicit integration task.
4. Identify any running server and its owner before restarting it. Do not assume a previous session's process handles, browser tabs or service names remain valid.
5. Use temporary databases and isolated ports for verification. The existing `.axcanvas/` directory contains private persistent data and backups; it is not a disposable test fixture.

## Product and implemented behavior

axcanvas is a local or explicitly trusted-LAN knowledge canvas. Agents use ordinary HTTP, while people edit the same document through a browser. No authentication, tenant access control or native MCP endpoint has been implemented.

- `GET /agents.md`: generated agent workflow and actual tool descriptions.
- `GET /openapi.json`: generated HTTP API schemas.
- `POST /api/agent/v1`: `{requestId, sessionId, tool, arguments}`; actor is informational, not identity.
- `session_open` resumes a stable session without resetting its contents. Reuse the real conversation ID when available; otherwise generate and retain one UUID.
- The reviewed registry has 18 tools, covering canonical graph operations, durable drafts, review/submission and feedback. Discover the current registry rather than treating this count as a permanent contract.
- Semantic graph state, global/scoped geometry, draft checkpoints and immutable submitted feedback are persisted separately in SQLite.
- Human autosaves and intermediate edits stay in a durable unpublished draft. Review produces a version-bound token; final Submit atomically publishes the exact reviewed work and creates the watcher-deliverable packet.
- The common watcher waits for a reviewed submission, returns once and does not acknowledge it. Delivery is not agent processing and does not guarantee a finished cloud conversation will resume.
- Product UI/documentation are English; multilingual user content must remain unchanged.

### Canvas capabilities already implemented

- Compact Office-style workspace, contextual Inspector, direct node/connection creation, multi-selection, grouped movement, clipboard operations and durable Undo/Redo.
- Graph/Turn/custom Flow scopes with independent geometry and scope-qualified START/END roles; shared nodes retain one identity.
- Native ELK Worker automatic layout, routed edges/labels, direction selection and exact layout Undo. Worker completion saves one atomic draft operation: there is no layout preview/Apply step. Cancel applies during computation; final Submit remains a separate boundary.
- Middle-button/temporary-Hand navigation, minimap and zoom-preserving Center selection.
- Ranked graph search over semantic fields, normalized tags and scoped boundary roles (`is:start`, `is:end`).
- Persistent colored tag chips and per-node palette overrides. Tags classify content; they are not Flow boundary roles.
- Layout connected component: traverse active incoming/outgoing edges recursively within the selected Scope; retain Shift+L.
- Layout matching tags: use the original selected-tag union, including disconnected matches. Do not expand through newly matched tags; untagged seeds do not join solely because they were selected.
- Region commands show target counts and preserve outside geometry, draft safety and exact Undo.

## Code map

Module boundaries, entries and allowed dependencies are defined in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and enforced by `tests/architecture.test.ts`.

| Area | Source of truth |
| --- | --- |
| CLI and runtime configuration | [src/cli.ts](src/cli.ts) |
| HTTP routes, Host/Origin policy, SSE and long-poll | [src/http/server.ts](src/http/server.ts) |
| Tool registry, schemas, errors and generated agent guide | [src/agent/api.ts](src/agent/api.ts) |
| Domain and operation schemas, `GraphError` | [src/domain/schema.ts](src/domain/schema.ts), [src/domain/errors.ts](src/domain/errors.ts) |
| SQLite, transactions, replay and persistence | [src/store/graph-store.ts](src/store/graph-store.ts) |
| Draft operations and review/rebase behavior | [src/domain/review.ts](src/domain/review.ts) |
| Immutable feedback SVG rendering | [src/feedback/feedback-image.ts](src/feedback/feedback-image.ts) |
| Browser bootstrap, state and feature modules | [public/app.js](public/app.js), `public/core/`, `public/canvas/`, `public/editing/`, `public/layout/`, `public/review/`, `public/session/`, `public/ui/` |
| Workspace shell | [public/workspace/workspace.js](public/workspace/workspace.js) |
| Isomorphic flow projection, layout, regions, search and tags | `src/shared/` (served at `/shared/*.js`) |
| Shared embedded assets | [src/http/assets.ts](src/http/assets.ts), [scripts/build.mjs](scripts/build.mjs) |
| Watcher | [src/watcher/watch.mjs](src/watcher/watch.mjs) |
| Installed package verification | [scripts/test-package.mjs](scripts/test-package.mjs), [scripts/distribution-smoke.mjs](scripts/distribution-smoke.mjs) |
| Version preparation/publication | [scripts/release.mjs](scripts/release.mjs) |
| Native release automation | [.github/workflows/release.yml](.github/workflows/release.yml) |

Design references: [HTTP architecture](docs/DESIGN.md), [user guide](docs/USER-GUIDE.md), [layout data](docs/LAYOUT-DATA.md), [review workflow](docs/REVIEW-WORKFLOW.md), [scoped Flow contract](docs/SCOPED-FLOW-CONTRACT.md), [search](docs/GRAPH-SEARCH.md), [tag/region contracts](docs/TAGS-AND-NEIGHBORHOOD.md) and [distribution](docs/DISTRIBUTION.md).

## Distribution and publication

- npm identity is **`@layorixinc/axcanvas`**; the executable is still **`axcanvas`**.
- Published on npm: **0.1.1** (manual, 2026-11-26; `0.0.0-stage` also listed). Prepared and tagged: **0.2.0** (2026-12-08), published only through the GitHub release workflow; check `npm view @layorixinc/axcanvas versions` for the current registry state.
- npm rejected the old unscoped name `axcanvas` as too similar to `canvas`. This was an actual user-reported 403, not a transient error to retry.
- Scoped-name migration covered package/lockfile identity, installed-consumer paths, CI tarball selection and installation/publication instructions.
- The tested scoped tarball for 0.2.0 is `artifacts/layorixinc-axcanvas-0.2.0.tgz`. Older tarballs also exist locally; do not publish them or infer that they match current source.
- Node package consumers require Node.js >=24.16. The native build pins Bun 1.4.2; preserve its bundled licensing and relinking notices. Foreign-platform execution and hosted workflow success are not established by a local Windows run.
- See the release record in [DISTRIBUTION.md](docs/DISTRIBUTION.md#release-record). Inspect registry state before attempting a release; local files are not registry evidence.

Maintainer commands, run only for the requested release task:

```sh
# Bump package and lockfile, then check/build/install/browser-verify; no publication:
npm run release -- patch
# Also supported: minor, major. current retains the existing version:
npm run release -- current
# Public external action: verify and publish the CURRENT version, without another bump:
npm run release -- current --publish
```

The release script stops on the first failure, keeps bumped metadata, does not retry publication automatically and creates no Git commit/tag/push. `--publish` checks public-registry login before version mutation. It requires npm scope permissions and applicable interactive 2FA. Do not copy secrets into chat or source files.

GitHub release publication is a separate explicit workflow on a matching version tag, with protected-environment approval and trusted publishing. Do not publish the same scoped name/version manually and through CI. Use [DISTRIBUTION.md](docs/DISTRIBUTION.md) for exact steps, not remembered commands from an older unscoped release.

## Work since 0.2.0 (unreleased, 2026-12-21 → 2026-12-22)

Every change followed the five-phase procedure now recorded in AGENTS.md and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#work-procedure). [CHANGELOG.md](CHANGELOG.md) `Unreleased` lists the user-visible effects.

- **Modular structure.** Server modules live in `src/{domain,store,agent,feedback,http,watcher}`. Code shared by Node and the browser is in `src/shared/` (served at `/shared/*.js`). The browser app is split by feature under `public/` with one shared `state` object. `tests/architecture.test.ts` enforces placement, entry-only imports, the dependency matrix and load-time side effects.
- **Inspector tab retention.** Draft refreshes no longer switch the Inspector back to Properties (`select(…, reveal=false)`).
- **Per-node agent instructions.** Design and acceptance are in [docs/NODE-INSTRUCTIONS.md](docs/NODE-INSTRUCTIONS.md): a `node_instruction` draft operation, `nodeInstructions` in drafts and packets, `instructionWarnings` in `draft_review`. The Agent tab was replaced by a section at the bottom of Properties.
- **Startup failures and caching.** Assets are served `no-store`. `public/boot.js` shows uncaught failures on the page ([ARCHITECTURE.md](docs/ARCHITECTURE.md#startup-failures-and-asset-caching-2026-12-22)).
- **Several tabs on one draft.** `public/editing/draft-sync.js` keeps tabs of one browser on the latest draft. Version conflicts reconcile instead of leaving a tab stuck ([REVIEW-WORKFLOW.md](docs/REVIEW-WORKFLOW.md#several-tabs-on-one-draft-2026-12-22)).

Open proposals the user deferred, not started:

- **Collaboration auto-merge.** When the canonical graph changes and the draft has no real conflict, rebase automatically with `resolution:'fail'` instead of asking. Also rebase stored Undo checkpoints so Undo survives remote changes, and show a readable conflict list.
- **Web canvas creation.** Add a File → New canvas button with a title, a way to rename a canvas title, and an empty-canvas hint for starting without an agent.

Operational note observed on 2026-12-22: the user's own service ran from this checkout (`node src/cli.ts --host 0.0.0.0 --port 43821`). Assets are read once at startup, so a running server keeps serving the code it started with until restarted. Its data was intact; never restart it without the user's request.

Git note: `8d4708a`, `0d161c4` and `29ffe9d` were created and pushed by a process outside the agent session. It committed the worktree while temporary splitting edits were in place. Those three commits contain `public/boot.js`, `public/editing/draft-sync.js` and their tests without the wiring, serve assets with `no-cache`, and fail `tests/architecture.test.ts`. `473e09a` (startup banner and `no-store`) and `262b552` (multi-tab draft sync) complete them. Skip the three when bisecting. Do not rewrite this published history.

## Verification already observed — historical, not rerun for this handoff

- At the 2026-12-22 update: `npm run check` (102 tests, TypeScript, 29 browser-module syntax checks), `npm run build`, the full `npm run test:browser` suite and isolated live servers on temporary databases passed. One earlier session ran `npm run test:package -- --browser` after the modularization. Native binaries were not rebuilt.
- Earlier source checks: 85 tests, TypeScript and configured browser-module syntax checks passed during scoped-package work.
- An isolated release-script run advanced 0.1.0 to 0.1.1, built and installed the actual package, exercised Chrome consumer scenarios and stopped in prepare-only mode.
- Scoped package installation and offline `npm exec` succeeded with executable name `axcanvas`. The consumer check must run from the consumer directory; the initial prefix-only invocation failed and was corrected.
- Scoped installed-package Chrome scenarios covered native Worker layout/cancel/Undo, reviewed editing/submission and both connected-component and original-tag-overlap commands.
- Native Windows executable checks passed earlier, before the scoped-name migration. Do not claim the current native artifact was rebuilt or foreign binaries were exercised afterward.
- Isolated cloud-readiness probes verified configured public HTTPS-origin acceptance, generated HTTPS canvas URLs, SSE, long-poll and rejection of a different Origin.
- Earlier probes confirmed unauthenticated HTTP writes, `/mcp` returning 404 and `frame-ancestors 'none'`. These establish missing authentication/MCP/embedding layers, not cloud readiness.
- No actual axcanvas integration in an authenticated Claude web or Codex Cloud session was completed. No axbridge deployment was performed.

Ignored `artifacts/` and `test-results/` contain historical proofs and screenshots; some filenames include failure captures. They are neither a current test result nor material for automatic publication. Re-run only checks relevant to the new change.

## axbridge decisions and boundary

The independent sibling project `../axbridge` was initialized with an English `AGENTS.md` contract (initial commit `ce22afb4c3`). At the last inspection it had no runtime implementation. Read its current files before starting work there.

Agreed design:

- A cloud gateway provides stable HTTPS routing, login, access policy and publication lifecycle.
- A local connector initiates an authenticated outbound tunnel to the gateway and forwards only to registered upstream apps.
- An MCP adapter converts explicit OpenAPI/tool manifests or application-specific definitions into authenticated Streamable HTTP tools.
- Browser, agent and connector identities remain separate. App-level access does not automatically grant document/session-level permissions.
- axcanvas and its database remain local; data still transits the gateway. The local host must stay online unless the app is moved to an always-on machine.
- Start with one modular gateway server and a separate connector process, not a microservice fleet. A shared existing server was approved for development hosting only; host-specific credentials and routing details are deliberately excluded here. Existing infrastructure must not be disturbed.
- TypeScript/Node.js is the preferred direction; identity provider, tunnel implementation and deployed domains have not been selected or provisioned.
- axcanvas is the first reference integration. Reuse its registry and preserve all draft/review/replay/conflict contracts instead of duplicating domain logic.
- MCP Apps UI and user-authorized conversation messages are separate from ordinary MCP tools. No automatic iframe embedding or guaranteed agent wake-up is assumed.

Do not restore the removed native axcanvas MCP server, omp extension or global agent configuration to achieve this architecture. Any future adapter belongs to the reviewed axbridge integration boundary.

## Choosing the next task

- **If asked to continue axcanvas:** clarify the requested behavior from the current instruction; preserve local data and the invariants in AGENTS.md.
- **If asked to publish:** first establish scoped registry/version state, intended npm identity and ownership of the pre-existing package edits. Use `current` when an already-prepared version should be published without another bump. Publication needs explicit authorization.
- **If asked to continue axbridge:** work in that sibling project, read its AGENTS.md, specify gateway/connector/adapter interfaces and authentication ownership, then exercise a narrow real integration. Do not silently expand an axcanvas task into infrastructure deployment.
- **If asked to restart a live service:** identify it first, preserve a consistent SQLite backup including relevant WAL state, and verify the changed surface after the cutover. Do not copy a live database casually or delete runtime state.

This handoff task changes documentation only. It does not change runtime behavior, version metadata, credentials, application data, hosting, npm state or remote Git refs.
