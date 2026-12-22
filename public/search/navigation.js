import { state, activeNodes } from '/core/state.js';
import { $ } from '/core/dom.js';
import { renderFlowSelector } from '/editing/flow-editor.js';
import { renderEdgePicker } from '/editing/edge-editor.js';
import { closeEditSession, prepareSwitch } from '/editing/draft.js';
import { select } from '/editing/node-editor.js';
import { centerSelection } from '/canvas/camera.js';

export function searchNavigationBlock() {
  if (state.dirty || state.edgeDirty || state.flowDirty || state.composing || state.newNode || state.flowEditing || state.edgeEditing && !state.graph?.edges.some(edge => edge.id === state.edgeEditing.id)) return 'Save or discard the active form before navigating. You can still search.';
  if (state.pending || state.layoutJob || state.layoutSaving || state.reviewBusy || state.dragging || state.gesture || state.connector || document.querySelector('dialog[open]')) return 'Finish the current gesture, save or dialog before navigating.';
  return '';
}

export async function navigateSearchNode(id) {
  if (state.instructionDirty && !state.dirty && !state.edgeDirty && !state.flowDirty) await prepareSwitch();
  const blocked = searchNavigationBlock(); if (blocked) throw new Error(blocked);
  const node = state.graph?.nodes.find(node => node.id === id);
  if (!node || node.status === 'retired' && !$('show-retired').checked) throw new Error('This result is no longer available. Search again.');
  if (!activeNodes().some(node => node.id === id)) {
    if (state.strokes.length) throw new Error('Clear or submit the captured drawing before navigating outside this scope.');
    state.activeFlowId = null; state.layoutUndo = null; state.review = null; state.edgeEditing = null;
    renderFlowSelector(); renderEdgePicker();
  }
  closeEditSession(); select(id, true, false);
  await centerSelection(); $('canvas').focus({ preventScroll: true });
  return true;
}
