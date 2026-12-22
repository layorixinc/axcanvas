# Changelog

## Unreleased

- Fix: with the same canvas open in several tabs, nodes dragged in one tab snapped back, and every later change in that tab failed until reload. Tabs now follow each other's saved draft. A move made in a tab that missed an update is kept. Other changes show the latest draft and ask to repeat. A draft version mismatch no longer shows the "canonical graph changed" banner.
- Fix: after an update, a browser could combine the new page with older cached scripts. The canvas then stopped while starting and looked empty, although no data was lost. Page assets are now sent with `Cache-Control: no-store`. Any uncaught failure now shows a banner: a failed start says the data is safe and offers Reload; a later error offers Reload or Dismiss.
- Per-node agent instructions:
  - Select one node to write an instruction for that node only; with nothing selected, the same field edits the general instruction. Several selected nodes cannot take an instruction. Text can no longer drift to another node when the selection changes.
  - The instructions moved from the Agent tab to the bottom of Properties (Inspector tabs: Properties, History). Instructed nodes show a badge on the canvas, minimap and submitted image.
  - Retiring a node keeps its instruction. Review flags it until you remove it or confirm sending it.
  - Packets gain `nodeInstructions`, the draft API adds `node_instruction` and `draft_review` adds `instructionWarnings`. Older drafts and packets read as empty.
  - A review opened before this upgrade must be reopened before Submit.
- Fix: draft refreshes (autosave, Undo/Redo, drawing saves) no longer switch the Inspector back to Properties or take focus away from the field being typed in; only selecting a node yourself opens Properties.
- Restructure the source into documented modules with explicit contracts ([docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)), enforced by `tests/architecture.test.ts`. Server code is in `src/{domain,store,agent,feedback,http,watcher}`. Code that runs in both Node and the browser is in `src/shared/`, served at `/shared/*.js`. The browser app is split into feature modules under `public/` around one shared state object. This removes the store↔domain import cycle and the server's imports of browser files. No change to HTTP routes, tools, schemas, the database or UI behavior. Browser module URLs other than `/app.js` changed (for example, `/flows.js` is now `/shared/flows.js`).
- Contributors: work follows Planning → Asset production → Design → TDD implementation → Live verification (see AGENTS.md).

## 0.2.0 — 2026-12-08

- A published canvas (`AXCANVAS_PUBLIC_URL` set) now opens from a link on another site, such as "Open in a new tab" in a chat app view: a cross-site top-level GET navigation of `/` is admitted. Assets, other paths, fetches and API calls stay same-origin, and local-only servers keep refusing every cross-site request.
- Auto layout no longer fails when the layout Worker cannot start (a blocked worker script, a stricter embedding policy or a wrapped `Worker`): it retries once in the page with the unmodified ELKjs bundled build at `/vendor/elk.bundled.js`, loaded only on that failure, and says so in the result notice. The Worker stays the first choice; cancel and the 30-second limit still apply, but a large in-page layout can keep the page busy until it finishes.
- `AXCANVAS_FRAME_ANCESTORS` (space-separated https origins) lets approved embedders — such as a chat host's MCP Apps sandbox through axbridge — frame the canvas document; only the framed document navigation is admitted cross-site, assets and API calls stay same-origin. Default remains `frame-ancestors 'none'`.
- The axbridge manifest keeps its `endpoint` on the host the connector fetched it from (loopback/LAN) even when `AXCANVAS_PUBLIC_URL` is set; the public URL only applies to agent-facing links.
- Serve an axbridge tool manifest at `GET /api/agent/v1/axbridge-manifest.json`: every registry tool as an HTTP function with the agent envelope mapping, so axbridge (or any compatible gateway) imports the tools without application-specific adapter code.
- Add `session_list`: a read-only, session-free tool returning every session (sessionId, title, revision, updatedAt, canvasUrl), most recently updated first, bounded to 500. This replaces the former "no global session directory" rule: sessions are discoverable by anyone who reaches the server, so the reviewed axbridge integration is what gates who reaches it.

## 0.1.1 — 2026-11-26 (first npm publication)

- Rename the npm package to `@layorixinc/axcanvas` after npm rejected the unscoped name as too similar to `canvas`. Keep the `axcanvas` executable; migrate lockfile identity, installed-consumer paths, release tarball selection and installation/publication instructions.
- Add `npm run release -- patch|minor|major|current [--publish]` to update package/lockfile versions, run source and installed-package browser checks, and optionally publish the exact verified tarball to the public npm registry. Publication is explicit; failures stop without rollback or automatic retry, and Git commits/tags/push remain manual.
- Align region-layout terminology and examples across the user/reference documents; document first interactive npm publication, 2FA prerequisites and the subsequent trusted-publisher workflow, including the prohibition on republishing an existing version.
- Expand selected-node layout from direct neighbors to complete active in-scope connected components, retaining Shift+L. Add a separate Matching tags layout using the original selected-tag union without transitive tag expansion, including disconnected matches and excluding untagged seeds. Show target counts in Arrange/context menus; preserve outside geometry, exact Undo and final reviewed submission.
- Add a shared axcanvas serve/watch CLI, source-independent prebuilt npm package and Bun standalone builds with embedded web/ELK Worker/license assets. Preserve loopback defaults and invocation-directory databases; add help/version/license output and explicit host/port/db flags.
- Verify installed tarballs and standalone executables from empty consumer directories; add native-platform release artifacts/checksums and manual protected npm/GitHub publication gates. Include pinned runtime licensing and relinking instructions.
- Review public documentation against current code; add task-oriented usage/keyboard guidance and an agent geometry reference covering coordinate frames, Flow layouts, storage and reviewed delivery. Align generated /agents.md, draft operation references, search/tag palettes and historical design status with the implementation.
- Render node tags as high-contrast colored chips with automatic normalized-name colors and per-node palette overrides in Properties, review and feedback images. Preserve color metadata for older clients.
- Search actual scoped flow boundaries using `is:start`, `is:end` and a Flow role filter; distinguish roles from classification tags.
- Save both whole-scope and selected-neighborhood layout directly to the draft when computation completes. Remove the preview/Apply step; retain computation cancellation, exact Undo and final reviewed submission. Reject newer canonical/draft revisions atomically rather than saving stale geometry.

- Add optional node tags across agent writes, human Properties, draft/review/rebase/history and search. Support exact `#tag` queries while preserving omitted tags for older clients; keep classification separate from scoped START/END roles.
- Add partial-region layout through Arrange/context commands, with native Worker computation and one undoable draft save. Connected-component and tag-overlap targeting share geometry preservation and collision placement.

- Add indexed graph search with ranked multi-field literal matching, Unicode normalization, scope/type filters, visible match highlights, keyboard navigation and zoom-preserving result selection. Preserve drafts and captured drawing frames; document Graphify research and matching limitations.

- Add Center selection below Hand in the toolbox, with F and View/context-menu access. Preserve zoom, tools, scoped geometry and draft state while navigating; support saved/fallback positions and mobile Inspector dismissal.

- Replace stacked editing panels with a compact two-row workspace, accessible SVG toolbox, contextual Inspector tabs/drawer and consolidated status.
- Add direct node placement/connector gestures, selection marquee, scoped group moves, nudging, alignment/distribution and identity-safe Copy/Paste/Duplicate.
- Add annotation-only stroke erasing, temporary Space Hand, contextual keyboard controls and input-local Undo/IME safeguards.
- Add grouped existing-object property autosave and atomic draft batches. Preserve monotonic versions, failed-input retention, durable Undo/Redo and final reviewed publication.

- Add graph, turn and custom flow memberships with multiple scoped START/END roles. Shared nodes keep one identity across flows.
- Add scope selection, qualified canvas/minimap badges, role and membership editors, and independently persisted turn/custom layouts.
- Enforce selected-flow boundary bands in native Worker layout; reject infeasible or invalid geometry without replacing the previous view.
- Carry flows and scoped drawing frames through durable drafts, rebase, review, immutable feedback images and final one-shot submission. Additive migration preserves existing graph/history data.

- Add durable human drafts, node/relationship creation and editing, retirement, persistent Undo/Redo, full before/after review and atomic final submission.
- Add inspected three-way rebase with explicit conflict resolution, immutable submitted packets and captured drawing-frame protection.
- Add one common dependency-free Node watcher: draft saves remain silent, final reviewed Submit completes one background command, and delivery never acknowledges processing.
- Change human node saves and layout application from immediate canonical writes to draft-local changes. Existing agent graph tools remain available.
- Add backend, real-process watcher and actual browser coverage for the complete workflow.

- Default application text, accessibility labels and public documentation to English without translating user graph or feedback content.
- Format history times in English while retaining the local time zone.
- Add Korean-locale/multilingual browser coverage and keep the minimap clear of canvas controls at narrow and medium widths.

## 0.1.0 — experimental — 2026-11-24

- Agent-neutral HTTP tools, discoverable schemas/OpenAPI, SQLite graph history and idempotent mutations.
- Shared human editing, drawing feedback and atomic feedback acknowledgement.
- Explicit native-Worker graph layout, preview/apply/cancel/undo, Ctrl-click relationship focus and interactive minimap.
- Default listener changed from all interfaces to loopback. LAN use now requires explicit AXCANVAS_HOST=0.0.0.0. Existing running processes are unaffected until restarted.
- Upgraded to Zod 4.6.7 for GHSA-mrhx-c7xc-m3w5; removed zod-to-json-schema in favor of native input/output-aware conversion.
- Added MIT licensing, third-party source/license notices, public documentation, standalone Puppeteer tests and GitHub Actions.
- Excluded runtime databases, agent sessions, artifacts and private historical verification reports from Git without deleting local originals.

This release has no authentication and is not suitable for public hosting. Compatibility with every agent or deployment platform is not guaranteed.
