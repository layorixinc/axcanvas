import { state, hasUnsaved, layoutLocked, hasDraft, activeNodes } from '/core/state.js';
import { canCenterSelection } from '/canvas/camera.js';
import { $, notice } from '/core/dom.js';
import { regionCount, canLayoutRegion } from '/layout/runner.js';
import { updateFlowFields } from '/editing/flow-editor.js';

const toolHints = { select: 'Select · Shift-click or drag to select several nodes', hand: 'Hand · Drag to pan', node: 'Add node · Click to place, then save', connect: 'Connect · Choose source and target, or drag a handle', draw: 'Draw · Annotate this scope', erase: 'Erase · Drag across whole annotation strokes' };

export function refreshWorkspace() {
  state.workspace?.refresh({ selectionCount: state.selection.size, hasSelection: state.selection.size > 0, toolHint: toolHints[state.tool], canCenter: canCenterSelection(),
    saveState: state.pending ? 'Saving…' : state.saveError ? 'Save failed' : hasUnsaved() ? 'Unsaved input' : state.draft ? 'Saved to draft' : 'No draft',
    saveError: state.saveError, connectionState: `${$('connection').textContent} · ${$('watcher-status').textContent}${state.deliveryState ? ` · ${state.deliveryState}` : ''}`,
    zoomPercent: Math.round(1500 / state.camera.w * 100), conflict: state.draftConflict });
  state.graphSearch?.refresh();
}

export function saveFailure(error) { state.saveError = error.message; notice(`${error.message} Your input is preserved; save or discard it before continuing.`); refreshWorkspace(); }

export function layoutControls() {
  const locked = layoutLocked() || state.pending > 0 || state.reviewBusy, unsaved = hasDraft(), available = !!state.graph && activeNodes().some(n => n.status !== 'retired');
  $('auto-layout').disabled = !available || locked || unsaved || state.draftConflict;
  for (const mode of ['connected', 'tags']) {
    const count = regionCount(mode), button = $(`auto-layout-${mode}`);
    button.disabled = !canLayoutRegion() || count === 0;
    button.textContent = `${mode === 'connected' ? 'Layout connected component' : 'Layout matching tags'} (${count})`;
  }
  $('auto-layout').textContent = state.layoutJob ? 'Computing…' : 'Auto layout';
  $('cancel-layout').hidden = !state.layoutJob;
  $('undo-layout').disabled = !state.layoutUndo || locked || unsaved;
  $('layout-direction').disabled = locked;
  for (const id of ['node-label', 'node-detail', 'node-tags', 'node-status', 'node-type', 'node-x', 'node-y', 'cancel', 'retire-node']) $(id).disabled = layoutLocked() || state.reviewBusy;
  for (const select of $('node-tag-palette').querySelectorAll('select')) select.disabled = layoutLocked() || state.reviewBusy;
  $('save').disabled = locked || !state.selected;
  for (const id of ['pen', 'clear-ink', 'feedback-note', 'sessions', 'open-session', 'session-id', 'show-retired', 'add-node', 'connect-nodes', 'edge-picker', 'edge-source', 'edge-target', 'edge-relation', 'edge-reverse', 'edge-save', 'edge-cancel', 'edge-retire', 'discard-draft', 'inspect-latest']) $(id).disabled = locked || !state.graph;
  for (const id of ['edge-source', 'edge-target', 'edge-relation', 'feedback-note']) $(id).disabled = layoutLocked() || state.reviewBusy || !state.graph;
  $('feedback-note').disabled ||= state.selection.size > 1;
  for (const id of ['flow-selector', 'add-flow', 'edit-flow']) $(id).disabled = locked || !state.graph;
  for (const id of ['node-flow-start', 'node-flow-end']) $(id).disabled = locked || hasUnsaved() || state.strokes.length > 0 || !state.selected || state.newNode || state.selected.status === 'retired';
  for (const id of ['flow-label', 'flow-scope', 'flow-turn-id', 'flow-nodes', 'flow-edges', 'flow-starts', 'flow-ends', 'flow-save', 'flow-retire', 'flow-cancel']) $(id).disabled = locked;
  if (!locked && state.flowEditing) updateFlowFields();
  $('send-feedback').disabled = layoutLocked() || state.reviewBusy || !state.graph || !!state.dragging;
  $('draft-undo').disabled = locked || !state.draft?.canUndo;
  $('draft-redo').disabled = locked || !state.draft?.canRedo;
  $('draft-version').textContent = state.draft ? `Draft version ${state.draft.version}${state.pending ? ' · Saving…' : ''}${state.draftConflict ? ' · Conflict: inspect latest before submitting' : ''}` : 'No draft';
  $('review-submit').disabled = locked || !state.review?.canSubmit || state.draftConflict || !!state.review?.instructionWarnings.length && !$('review-keep-retired-instructions').checked;
  const layoutState = state.layoutSaving ? 'saving' : state.layoutJob ? 'computing' : 'idle';
  $('layout-status').dataset.state = layoutState;
  $('layout-status').textContent = state.layoutSaving ? 'Saving layout…' : state.layoutJob ? 'Computing layout…' : '';
  refreshWorkspace();
}
