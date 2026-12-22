import '/vendor/elk-api.js';
import { watcherStatus, loadHistory, refresh, initSession } from '/session/session.js';
import { state, activeNodes } from '/core/state.js';
import { initWorkspace } from '/workspace/workspace.js';
import { setTool, dispatchCommand, initShortcuts } from '/editing/commands.js';
import { saveFailure, layoutControls } from '/ui/status.js';
import { initGraphSearch } from '/search/search.js';
import { $, notice } from '/core/dom.js';
import { searchNavigationBlock, navigateSearchNode } from '/search/navigation.js';
import { initFlowEditor } from '/editing/flow-editor.js';
import { initMinimap } from '/canvas/minimap.js';
import { initCanvas } from '/canvas/gestures.js';
import { initCamera } from '/canvas/camera.js';
import { initNodeEditor } from '/editing/node-editor.js';
import { initInstructions } from '/editing/instructions.js';
import { initLayoutControls } from '/layout/runner.js';
import { initEdgeEditor } from '/editing/edge-editor.js';
import { initDraftControls } from '/editing/draft.js';
import { initDraftSync } from '/editing/draft-sync.js';
import { initReview } from '/review/review.js';

initFlowEditor();

initMinimap();

initCanvas();

initCamera();

initSession();

initNodeEditor();

initInstructions();

initLayoutControls();

initEdgeEditor();

initDraftControls();

initDraftSync();

initReview();

initShortcuts();

setInterval(watcherStatus, 5000);

state.workspace = initWorkspace({ onTool: setTool, onCommand: command => dispatchCommand(command).catch(saveFailure), onPanel: tab => { if (tab === 'history' && state.graph) loadHistory().catch(saveFailure); } });

state.graphSearch = initGraphSearch({ getState: () => ({ graph: state.graph, nodes: activeNodes(), flowId: state.activeFlowId, includeRetired: $('show-retired').checked, blocked: searchNavigationBlock() }), navigate: navigateSearchNode });

layoutControls();

// public/boot.js reports failures before this point as a failed startup.
document.documentElement.dataset.appReady = 'true';

refresh().catch(e => notice(e.message));
