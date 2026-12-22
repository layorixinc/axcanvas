# axcanvas architecture and module contracts

This document is the source of truth for module boundaries. `tests/architecture.test.ts` enforces the dependency rules below; change this document and that test together.

## Work procedure

Every change, including refactors, follows five phases in order:

1. **Planning** — problem, goals, non-goals and observable acceptance criteria, written down before code.
2. **Asset production** — diagrams, UI mockups, icons, copy and fixtures the change needs. State explicitly when a change needs no user-facing assets.
3. **Design** — module placement, public API, contracts between modules and data/state ownership.
4. **TDD implementation** — observe a failing test for the new contract or behavior first, then implement until it passes.
5. **Live verification** — run the real server on a temporary database and port, exercise HTTP clients and the browser (Puppeteer), and record what was and was not verified.

## 1. Planning: modularization (2026-12-21)

### Findings

- `src/` was flat. `GraphError` lived in `store.ts`, while `review.ts` and `flows.ts` imported it and `store.ts` imported them: a circular dependency.
- Server code imported browser files (`src/review.ts` and `src/feedback-image.ts` imported `public/regions.js`, `public/flows.js`, `public/tags.js`). Code shared by both runtimes had no home of its own.
- `public/app.js` was a 1,244-line script with about fifty top-level mutable variables. Rendering, gestures, draft persistence, forms, layout, review and session code all mutated them directly.
- `scripts/watch.mjs` is runtime code (served at `/watch.mjs` and run by `axcanvas watch`) but lived among build tooling.

### Goals

- Every source file belongs to a named module folder with one documented entry and an explicit list of modules it may import.
- No cycles between server modules. Server code never imports browser-only code.
- Code that runs in both Node and the browser lives in one isomorphic `shared` module.
- Browser code is split by feature around one explicit shared state object and explicit `init*()` wiring.

### Non-goals

- No change to HTTP routes, tool registry, schemas, database format, generated `/agents.md`, CLI flags or user-visible UI behavior.
- No dependency upgrades.
- The server `flowView` (strict validation; `null` means the whole graph) and the shared/browser `flowView` (lenient projection; `null` selects the active graph-scope flow) intentionally differ. Unifying them is a behavior change and out of scope.

### Acceptance criteria

1. `tests/architecture.test.ts` passes: module placement, entry-only imports, the allowed-dependency matrix, no server import of `public/`, DOM-free shared code and resolvable browser imports.
2. `npm run check` passes with the existing behavior tests unchanged apart from import paths.
3. `npm run build` embeds every browser module; `npm run test:browser` passes all Puppeteer scenarios with no page errors.
4. A live server on a temporary database serves `/`, `/agents.md`, `/openapi.json` and the agent endpoint, and the page loads, edits and lays out a graph without console errors.
5. `npm run test:package` passes from an installed tarball.

## 2. Assets: module map

This change has no user-facing visual, copy or UI assets. Its asset is the module dependency map. Arrows point from importer to imported module.

```mermaid
flowchart LR
  cli[cli.ts] --> http
  cli --> watcher
  http --> agent
  http --> store
  http --> feedback
  http --> domain
  agent --> store
  agent --> domain
  store --> domain
  feedback --> domain
  feedback --> shared
  domain --> shared
  subgraph browser[public/ — browser only]
    app[app.js] --> features[canvas · editing · layout · review · session · search · workspace · ui]
    features --> core
    core --> sharedURL[/shared/*.js/]
  end
  sharedURL -.same files.-> shared
```

## 3. Design: module contracts

### Server and shared modules (`src/`)

| Module | Entry | Responsibility | Public API | May import |
| --- | --- | --- | --- | --- |
| `shared` | every file | Isomorphic graph logic used by both Node and the browser. No DOM, no `node:` builtins, no third-party packages. Served to browsers at `/shared/<file>`. | `flows.js`: `flowView`, `boundaryRoles` · `tags.js`: `TAG_PALETTE`, `tagKey`, `tagColor`, `tagChips` · `layout.js`: `NODE_WIDTH`, `NODE_HEIGHT`, `shortRelation`, `buildLayoutGraph`, `extractLayout` · `regions.js`: `layoutTargetIds`, `selectedRegion`, `regionBounds`, `mergeRegionGeometry`, `placeRegion` · `search.js`: `createSearchIndex`, `searchNodes` | `shared` |
| `domain` | `index.ts` | Zod schemas and types, `GraphError`, server flow validation, draft operations, diff and three-way merge. Pure: no I/O. | `GraphError`; every schema/type from `schema.ts`; `flowView`, `annotationFrame`, `validateFlows`, `validateGeometry`, `invalidateFlowRoutes`, `pruneFlowLayouts`; `graphView`, `stable`, `validateWork`, `applyOperation`, `diff`, `mergeGraph`, `DraftWork` | `shared`, `zod` |
| `store` | `index.ts` | SQLite persistence, transactions, replay records, drafts, feedback, change notification. | `GraphStore` | `domain`, `node:` |
| `agent` | `index.ts` | Tool registry, input/output validation, structured errors, generated guide, OpenAPI and axbridge manifest. | `AgentAPI`, `errorResponse`, `sessionIdSchema`, `requestSchema`, `errorSchema`, `errorReplySchema`, `publicFeedback`, `jsonSchema`, types `ToolError`, `ErrorReply`, `ToolContext` | `store`, `domain`, `zod` |
| `feedback` | `index.ts` | Immutable feedback SVG rendering. | `feedbackImage` | `domain`, `shared` |
| `http` | `index.ts` | HTTP server: Host/Origin/CSP policy, body limits, static assets, SSE, long-poll. Composition root for store and agent. | `startServer`, `ServerOptions`, `assets` | `agent`, `store`, `domain`, `feedback`, `node:` |
| `watcher` | `watch.mjs` | Dependency-free one-shot submission watcher. Must stay one self-contained file because it is served at `/watch.mjs` and run directly. | `runWatcher`, `waitForSubmission` | `node:` only |
| `cli.ts` | — | Executable entry: argument parsing, environment, process signals. | — | `http`, `watcher` |

Rules:

- Inside a module, files import siblings by relative path. Across modules, import only the target module's entry (any file for `shared`).
- `src/` never imports `public/`.
- Type-only imports count as dependencies. JSDoc `import()` type references in `shared` JavaScript are documentation only and do not count.

### Browser modules (`public/`)

`public/app.js` is the only module with side effects at load time, apart from the classic script `public/boot.js` (see [Startup failures and asset caching](#startup-failures-and-asset-caching)). Every other browser module declares constants and functions only; event listeners, observers and timers are registered inside exported `init*()` functions that `app.js` calls once.

| Folder / file | Responsibility | Exports |
| --- | --- | --- |
| `core/dom.js` | DOM helpers | `$`, `svg`, `newId`, `notice`, `editable` |
| `core/kinds.js` | Node kind colors and names | `KIND_COLORS`, `KIND_NAMES` |
| `core/state.js` | The single shared mutable state object and pure derived reads | `state`, `currentView`, `activeNodes`, `visibleEdges`, `point`, `hasUnsaved`, `hasDraft`, `layoutLocked` |
| `core/api.js` | Agent endpoint client (`POST /api/agent/v1`, actor `user`) | `api` |
| `ui/status.js` | Workspace status and enabled/disabled control state | `refreshWorkspace`, `layoutControls`, `saveFailure` |
| `canvas/render.js` | SVG rendering of nodes, edges, badges, tags, ink, connector preview | `draw`, `drawEdges`, `renderInk`, `renderConnector`, `appendBadges`, `appendInstructionBadge`, `appendTagChips`, `qualifiedRoles`, `roleText`, `wrap` |
| `canvas/camera.js` | Viewport, fit, zoom, centering | `screenPoint`, `geometryBounds`, `view`, `fit`, `fitBounds`, `fitRegion`, `zoom`, `canCenterSelection`, `centerSelection`, `initCamera` |
| `canvas/minimap.js` | Minimap rendering and navigation | `drawMinimap`, `updateMinimapView`, `initMinimap` |
| `canvas/gestures.js` | Pointer gestures: pan, drag, ink, erase, marquee, connector | `nodePointerDown`, `beginConnector`, `completeConnector`, `cancelGesture`, `initCanvas` |
| `editing/draft.js` | Durable draft mutation queue and edit sessions | `acceptDraft`, `mutateDraft`, `changeDraft`, `prepareSwitch`, `persistProperties`, `scheduleProperties`, `closeEditSession`, `editGroup`, `flushForms`, `resetDraft`, `initDraftControls` |
| `editing/draft-sync.js` | Keeps tabs that share one draft on its latest saved version ([REVIEW-WORKFLOW.md](REVIEW-WORKFLOW.md#several-tabs-on-one-draft-2026-12-22)) | `announceDraft`, `syncDraft`, `reopenCurrentDraft`, `initDraftSync` |
| `editing/node-editor.js` | Node selection, creation and properties | `select`, `placeNode`, `saveNode`, `nodeTags`, `renderTagPalette`, `formSnapshot`, `initNodeEditor` |
| `editing/edge-editor.js` | Relationship editing | `renderEdgePicker`, `openEdge`, `saveEdge`, `initEdgeEditor` |
| `editing/flow-editor.js` | Flow scope selector, flow editor, boundary roles | `renderFlowSelector`, `renderNodeRoles`, `updateFlowFields`, `openFlow`, `closeFlow`, `initFlowEditor` |
| `editing/instructions.js` | Per-node and general instruction editor, drawing persistence | `renderInstructionEditor`, `saveInstructions`, `initInstructions` |
| `editing/commands.js` | Tools, workspace commands, clipboard, keyboard shortcuts, context menu | `setTool`, `dispatchCommand`, `copySelection`, `pasteSelection`, `initShortcuts` |
| `layout/runner.js` | ELK Worker layout, in-page fallback, cancel, layout Undo | `runLayout`, `cancelLayout`, `undoLayout`, `layoutMatches`, `canLayoutRegion`, `regionCount`, `initLayoutControls` |
| `review/review.js` | Review dialog, submission, canonical conflict, inspect latest and rebase | `openReview`, `drawReviewSnapshot`, `checkCanonical`, `initReview` |
| `session/session.js` | Session loading, recent sessions, events, feedback list, history, watcher status | `loadGraph`, `refresh`, `loadHistory`, `loadFeedback`, `watcherStatus`, `renderSessions`, `connectEvents`, `initSession` |
| `search/search.js` | Graph search panel | `initGraphSearch` |
| `search/navigation.js` | Navigating the canvas to a search result | `searchNavigationBlock`, `navigateSearchNode` |
| `workspace/workspace.js` | Toolbox, Inspector tabs and status shell | `initWorkspace` |
| `app.js` | Bootstrap: calls `init*()` in a fixed order, marks `<html data-app-ready="true">`, then loads the session | — |
| `boot.js` | Classic (non-module) script that runs before `app.js` and shows uncaught failures on screen | — |

Rules:

- `core/*` imports only `core/*` and `/shared/*`. Feature modules may import `core`, `/shared/*`, `/vendor/*` and other feature modules' exports.
- Browser imports use absolute URLs (`/core/state.js`, `/shared/flows.js`). Each one must resolve to a served asset.
- **State contract.** All cross-feature mutable state lives in `state` (`core/state.js`). Modules read and write `state.<field>`; they never keep their own copies of shared fields. Module-private variables are allowed only for data no other module reads (for example, a notice timer or the in-page ELK loader promise).
- **Init contract.** Listeners on the same target and event run in registration order, and some handlers depend on it (`defaultPrevented`, gesture cleanup). `app.js` therefore calls `init*()` functions in an order that preserves the relative order of listeners on any shared target: canvas `pointermove`/`pointerup` (drag before gesture), then `document` `keydown` (shortcuts, then context-menu Escape, then search).

### Static asset URLs

| URL | Source |
| --- | --- |
| `/` | `public/index.html` |
| `/style.css` | `public/style.css` |
| `/<path>.js` | `public/<path>.js` (for example `/app.js`, `/core/state.js`) |
| `/shared/<file>.js` | `src/shared/<file>.js` |
| `/vendor/elk-api.js`, `/vendor/elk-worker.js`, `/vendor/elk.bundled.js` | pinned `elkjs` package files |
| `/watch.mjs` | `src/watcher/watch.mjs` |
| `/third-party-notices.txt`, `/licenses/*.txt` | license files |

`src/http/assets.ts` enumerates `public/` and `src/shared/` at development time. Release builds replace it with the exact embedded bytes, so a new browser module needs no manual registration.

## Startup failures and asset caching (2026-12-22)

### Planning

- **Problem.** After an update, a browser ran a new `index.html` with an older `workspace.js`. `initWorkspace` threw `Cannot read properties of null (reading 'addEventListener')` before `refresh()`, so no session loaded. The canvas showed only "Waiting for the first graph", which looked like data loss although every session was intact. The error appeared only in the developer console.
- **Causes.** Static assets were sent with `Cache-Control: no-cache` and no validator, so a browser could reuse an older module next to a newer page. The page also had no on-screen report for uncaught errors.
- **Goals.** Never mix asset versions from the browser cache. Make every uncaught failure visible on the page, in plain words, with a recovery action, and without changing any data.
- **Non-goals.** No offline mode or service worker. No remote error reporting. No change to draft, review or API behavior.
- **Acceptance criteria.**
  1. Every embedded asset (`/`, `/style.css`, browser and shared modules, `/vendor/*`, `/watch.mjs`, license files) is served with `Cache-Control: no-store`.
  2. If a browser module fails to load or bootstrap throws, a `role="alert"` banner `#app-error` states that the canvas failed to start, quotes the error, says the data is safe, and offers Reload. No draft or graph request is made and stored data is unchanged.
  3. An uncaught error or unhandled rejection after startup shows a dismissible banner saying the canvas hit an unexpected error and that saved drafts are safe.
  4. A normal page load shows no banner. The existing browser suite still reports no page errors.
  5. Application text is English; error messages are inserted as text, never HTML.

### Assets

No image assets. Banner copy (English, fixed):

| Case | Text |
| --- | --- |
| Startup failure | The canvas failed to start: {message}. Your saved data is safe. Reload the page; if this persists, reload without the cache (Ctrl+Shift+R, or Cmd+Shift+R on macOS). |
| Error after startup | The canvas hit an unexpected error: {message}. Saved drafts are safe. Reload if the canvas stops responding. |
| Buttons | Reload · Dismiss (after startup only) |

The banner sits fixed at the top with high-contrast error colors. Its styles are set from `boot.js` itself so that it renders even when `style.css` failed to load.

### Design

- **`index.html`** loads `<script src="/boot.js">` before `<script type="module" src="/app.js">`.
- **`public/boot.js`** registers, at load time:
  - `window` `error` in the capture phase, so failed `<script>`/`<link>` loads are also caught: `event.target` is the element, the message names its URL;
  - `window` `unhandledrejection`.

  Until `<html data-app-ready="true">` is set, any failure produces the startup banner; afterwards, the runtime banner. It never calls the API. This is the only browser script besides `app.js` that runs code at load time; `tests/architecture.test.ts` allows exactly these two.
- **`public/app.js`** sets `document.documentElement.dataset.appReady = 'true'` after all `init*()` calls and before `refresh()`. Session loading failures keep using the existing notice path.
- **`src/http/server.ts`** serves embedded assets with `Cache-Control: no-store`.
