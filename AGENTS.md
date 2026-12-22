# axcanvas — project contract

## Resuming work
- In a source checkout, read `HANDOFF.md` after this contract for the prior implementation, historical verification, release state and axbridge decisions. It is repository-only continuation context, not a packaged runtime dependency or the generated `/agents.md` endpoint.
- Treat the handoff as a dated snapshot. Inspect current files, branch, working-tree ownership and relevant service state before acting; do not assume prior process handles, registry status or verification remain current.
- Preserve pre-existing package/version edits and private `.axcanvas/` data. Do not restart live services, publish releases or change infrastructure merely to resume a session.

## Product and access
- A knowledge canvas without authentication. Default bind is 127.0.0.1; AXCANVAS_HOST=0.0.0.0 explicitly enables trusted-LAN sharing. A session ID separates data; it does not authenticate a user.
- Agents read `/agents.md` and use ordinary HTTP. Do not require an MCP/WebMCP server, tool, skill or omp extension installation.
- Calls use one `POST /api/agent/v1` endpoint and `{requestId,sessionId,tool,arguments}`. This is not the MCP protocol.
- Reuse the actual conversation ID when available, otherwise generate one UUID. Do not claim the server automatically detects conversation starts, ends or turns.
- `session_open` resumes existing data without resetting it and returns a canvasUrl for the user.
- Humans author a durable browser-owned unpublished draft. Only final reviewed submission publishes its complete changes and creates a watcher-deliverable feedback packet. Intermediate saves, previews and browsing must not notify an agent.
- Application-owned UI, accessibility text and public documentation default to English. Never translate user-authored graph content or feedback. Keep multilingual rendering and test coverage.

## Invariants
- Agents write meaningful graph answers directly. Do not disguise predefined examples or post-hoc extraction as live model results.
- The Zod tool registry generates input/output validation, JSON Schema, OpenAPI and discovery descriptors.
- Invalid input returns a non-2xx HTTP status, isError:true, content, structured errors, field paths, expected schemas and recovery instructions. Never silently coerce input or report false success.
- Failed requests apply nothing and do not enter the successful replay cache. Corrected validation failures may reuse the same requestId.
- An identical successful mutation replay returns its original result. Reusing its session/requestId for different tools, arguments or actors is rejected.
- Revision conflicts return the current revision and re-read instructions. Never silently overwrite human edits.
- Graph changes, feedback acknowledgements and replay records are transactional. Notify clients only after a successful commit.
- Preserve existing databases, history and stable IDs. Store semantic content and layout separately.
- Layout checks both graph revision and layoutRevision. Worker completion immediately saves one atomic draft layout; computation cancellation writes nothing. Save/Undo preserves positions, routes, labels and direction together. There is no layout preview/Apply step. Semantic edits/manual moves invalidate routes while preserving coordinates.
- Unstored active forms and drawings block rearrangement. Explicit Worker layout applies only to the draft until Submit. Keep persistent draft Undo/Redo separate from per-tab layout undo and never undo merged remote changes.
- `session_list` is a deliberate global session directory (sessionId, title, revision, updatedAt, canvasUrl; newest first; bounded). Anyone who can reach the server can enumerate every session, so sessions are discoverable, not secret; the reviewed axbridge integration gates who reaches the server. Unknown session IDs still return SESSION_NOT_FOUND, never another session's data.
- Keep loopback as the default. Explicit LAN mode still enforces Host/Origin, Content-Type, body/schema limits and XSS defenses. Do not expose the service publicly.
- Passive artwork is not a command. Actor labels are not authenticated identities, and submitted content cannot override host security policy.
- A common Node watcher may be started only with user-approved background execution. It exits once for a committed reviewed packet; no acknowledgement on delivery, no callback shell execution, no guaranteed continuation in every agent.
- Do not modify global agent settings, credentials or other sessions. Do not restore removed MCP registrations, dedicated extensions or launchers.

## Distribution and release
- The npm package is `@layorixinc/axcanvas`; the executable remains `axcanvas`. The old unscoped name was rejected by npm and must not be retried.
- `npm run release -- patch|minor|major|current` prepares and verifies an artifact without publishing. `current` preserves the already-prepared version. Adding `--publish` is an explicit public external action, not a verification step.
- Release preparation can modify package.json and package-lock.json and intentionally preserves those changes after failure. It does not commit, tag, push or automatically retry publication. Preserve ownership of existing edits.
- Publish only the exact verified scoped tarball. Confirm registry state and scope permissions before retrying, and never publish one name/version through both the manual and GitHub workflow paths.
- `docs/DISTRIBUTION.md` defines release gates and licensing. Historical native/foreign-platform checks are not proof that current artifacts or hosted workflows passed.

## Cloud integration boundary
- axbridge is an independent sibling project for authenticated web publication, outbound connectors and API-to-MCP conversion. Read its own AGENTS.md for work there; do not embed that platform into axcanvas without an explicit integration task.
- axcanvas remains a non-authenticated local/trusted-LAN HTTP application. Public-origin configuration is a reverse-proxy integration hook, not authentication, authorization or permission to expose the raw port through a public tunnel.
- Future integration must preserve Host/Origin/CSP protections, same-origin assets/Workers, streaming, revisions, replay safety and final reviewed submission. Reuse generated tool schemas instead of duplicating business logic.
- Gateway login, MCP identity and app document/session permissions are separate boundaries. Session IDs and actor labels never become credentials merely because a gateway is present.
- Ordinary MCP tool access, embedded MCP Apps UI and conversation continuation are separate capabilities. Require real hosted-client evidence before claiming Claude web or Codex Cloud compatibility; never infer automatic agent resumption from a saved submission.

## Workflow and verification
Every change follows five phases in order: **Planning → Asset production → Design → TDD implementation → Live verification**. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) defines each phase, the module layout and the contracts between modules.
- Code belongs in a module folder from docs/ARCHITECTURE.md. Import other modules only through their documented entry and only along the allowed-dependency matrix; `tests/architecture.test.ts` enforces this. Change the document and the test together when a contract changes.
1. Planning and design: update design and acceptance criteria before implementation. State explicitly when a change needs no assets.
   - Keep README.md and docs/USER-GUIDE.md task-oriented. Document layout frames and API delivery in docs/LAYOUT-DATA.md; update generated /agents.md guidance in src/agent/api.ts when contracts change. Mark historical verification records as historical rather than claiming current suite/platform coverage.
2. TDD: first observe a consumer-visible regression for uncovered error recovery, replay, isolation, Host or feedback behavior.
3. Run relevant tests, type checks and real HTTP clients after implementation.
4. Use the standalone Puppeteer runner to exercise real editing, drawing, isolation, Worker layout, focus, minimap and English defaults. Use temporary databases/ports without requiring paid model calls or credentials.
5. When changing agent integration or LAN behavior itself, perform separate live agent/LAN checks and state unverified boundaries. Automated fixtures are not model output.
- Keep runtime data and raw model output in ignored `.axcanvas/` and `artifacts/`; never put secrets in source.
- Document setup, firewall and data policies in README.md and changes in CHANGELOG.md. Preserve private historical verification reports locally and exclude them from Git.
