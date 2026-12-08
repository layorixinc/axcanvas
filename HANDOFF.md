# axcanvas — session handoff

Prepared 2026-11-28. This is source-checkout continuation context, not the generated runtime `/agents.md` guide. Implementation files and current repository state take precedence over this historical snapshot. No credentials, private canvas IDs or live graph contents belong here.

## Resume here

1. Read [AGENTS.md](AGENTS.md), this document, [README.md](README.md), [SECURITY.md](SECURITY.md) and the task-specific design document before changing code.
2. Inspect the current branch, working tree and relevant files. There were pre-existing modifications to package.json and package-lock.json when this handoff was prepared; preserve them and do not reset, silently commit or overwrite them.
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

| Area | Source of truth |
| --- | --- |
| CLI and runtime configuration | [src/cli.ts](src/cli.ts) |
| HTTP routes, Host/Origin policy, SSE and long-poll | [src/server.ts](src/server.ts) |
| Tool registry, schemas, errors and generated agent guide | [src/agent.ts](src/agent.ts) |
| Domain and operation schemas | [src/schema.ts](src/schema.ts) |
| SQLite, transactions, replay and persistence | [src/store.ts](src/store.ts) |
| Draft operations and review/rebase behavior | [src/review.ts](src/review.ts) |
| Immutable feedback SVG rendering | [src/feedback-image.ts](src/feedback-image.ts) |
| Browser editing and workspace shell | [public/app.js](public/app.js), [public/workspace.js](public/workspace.js) |
| Flow projection and layout | [public/flows.js](public/flows.js), [public/layout.js](public/layout.js), [public/regions.js](public/regions.js) |
| Search and tag rendering | [public/search.js](public/search.js), [public/tags.js](public/tags.js) |
| Shared embedded assets | [src/assets.ts](src/assets.ts), [scripts/build.mjs](scripts/build.mjs) |
| Watcher | [scripts/watch.mjs](scripts/watch.mjs) |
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

## Git baseline before these handoff edits

Observed branch: `main`. Local HEAD was `27c220ef66` before this documentation task; the handoff commit itself will be newer.

| Commit | Meaning | Observed publication state |
| --- | --- | --- |
| `055211b9ba` | Align layout docs and explain first npm publication | Last observed origin/main baseline |
| `9e585a629d` | Scripted version bump and explicit npm publication | Local commit ahead of origin/main |
| `27c220ef66` | Move npm publication to @layorixinc/axcanvas | Local commit ahead of origin/main |

The pre-edit working tree reported modified package.json and package-lock.json. These include pre-existing version/formatting changes and are not owned by this handoff task. Recheck ownership before any future commit. No push, tag creation or registry publication is implied by this document.

## Verification already observed — historical, not rerun for this handoff

- Source checks: 85 tests, TypeScript and configured browser-module syntax checks passed during scoped-package work.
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
