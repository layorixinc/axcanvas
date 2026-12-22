import { state, hasUnsaved, layoutLocked, currentView } from '/core/state.js';
import { newId, $, notice } from '/core/dom.js';
import { refreshWorkspace, saveFailure, layoutControls } from '/ui/status.js';
import { saveNode, select } from '/editing/node-editor.js';
import { saveEdge, renderEdgePicker } from '/editing/edge-editor.js';
import { saveInstructions, renderInstructionEditor } from '/editing/instructions.js';
import { layoutMatches, cancelLayout } from '/layout/runner.js';
import { renderFlowSelector, renderNodeRoles } from '/editing/flow-editor.js';
import { draw } from '/canvas/render.js';
import { api } from '/core/api.js';
import { loadGraph } from '/session/session.js';
import { announceDraft, reopenCurrentDraft } from '/editing/draft-sync.js';

export function closeEditSession() { clearTimeout(state.propertyTimer); state.editSession = null; }

export function editGroup(target) { if (state.editSession?.target !== target) state.editSession = { target, id: newId() }; return state.editSession.id; }

export function scheduleProperties() {
  clearTimeout(state.propertyTimer); state.saveError = ''; refreshWorkspace();
  if (!state.composing) state.propertyTimer = setTimeout(() => persistProperties().catch(saveFailure), 600);
}

export function persistProperties() {
  clearTimeout(state.propertyTimer);
  state.propertySave = state.propertySave.catch(() => {}).then(async () => {
    if (state.composing) return;
    if (state.dirty && !state.newNode) await saveNode(false);
    if (state.edgeDirty && state.graph?.edges.some(e => e.id === state.edgeEditing?.id)) await saveEdge(false);
  });
  return state.propertySave;
}

export async function prepareSwitch() {
  if (state.composing) throw new Error('Finish composing text before continuing.');
  await persistProperties(); await state.mutationTail;
  if (state.instructionDirty) await saveInstructions();
  if (hasUnsaved()) throw new Error('Save or discard the active new object or flow form before continuing.');
  closeEditSession();
}

/** `remote`: the draft was saved by another tab; warn when it changed the object of an unsaved form, which keeps its input. */
export function acceptDraft(next, restoreInstructions = false, { remote = false } = {}) {
  const priorVersion = state.draft?.version;
  if (remote) {
    const changedNode = state.dirty && !state.newNode && state.selected && JSON.stringify(next.graph.nodes.find(n => n.id === state.selected.id)) !== JSON.stringify(state.graph.nodes.find(n => n.id === state.selected.id));
    const changedEdge = state.edgeDirty && state.edgeEditing && JSON.stringify(next.graph.edges.find(e => e.id === state.edgeEditing.id)) !== JSON.stringify(state.graph.edges.find(e => e.id === state.edgeEditing.id));
    const label = changedNode ? state.selected.label : changedEdge ? state.edgeEditing.relation : '';
    if (changedNode || changedEdge) notice(`${label} changed in another tab. Saving this form will replace that change; Discard form edits to keep it.`);
  }
  state.draft = next; state.graph = next.graph; state.review = null;
  if (priorVersion !== next.version && !state.layoutSaving) state.layoutUndo = null;
  if (restoreInstructions || !state.instructionDirty) { state.strokes = structuredClone(next.strokes); state.captureFlowId = next.captureFlowId ?? null; }
  if ((restoreInstructions || !state.instructionDirty) && state.strokes.length) state.activeFlowId = state.captureFlowId;
  if (state.activeFlowId && !state.graph.flows?.some(flow => flow.id === state.activeFlowId && flow.status !== 'retired')) state.activeFlowId = null;
  if (state.layoutJob && !layoutMatches(state.layoutJob)) cancelLayout();
  renderFlowSelector();
  if (!layoutLocked() && currentView().layoutDirection) $('layout-direction').value = currentView().layoutDirection;
  if (restoreInstructions) state.instructionDirty = false;
  if (state.selected && !state.dirty && !state.newNode && $('edge-editor').hidden) { const retained = new Set(state.selection); select(state.selected.id, true, undefined, true, false); state.selection = retained; }
  renderInstructionEditor();
  renderNodeRoles();
  $('revision').textContent = `rev ${next.baseRevision}`;
  $('counts').textContent = `${currentView().nodes.length} nodes · ${currentView().edges.length} relations`;
  $('turn-status').textContent = `Draft version ${next.version} · not submitted`;
  $('turn-status').className = 'turn-status';
  renderEdgePicker(); draw(); layoutControls();
}

/** Saves to the shared draft. A newer version saved by another tab is accepted first; `reapply` re-sends move-only changes at that version. */
export function mutateDraft(tool, args, { reapply = false } = {}) {
  const id = state.draft.id, sessionId = state.graph.sessionId;
  state.pending++; state.review = null; layoutControls();
  const task = state.mutationTail.then(async () => {
    if (state.draft.id !== id) throw new Error('The active draft changed. Your action was not applied.');
    let next;
    try { next = await api(tool, { draftId: id, baseDraftVersion: state.draft.version, ...args }, sessionId); }
    catch (error) {
      if (error.payload?.error?.code !== 'DRAFT_VERSION_CONFLICT') throw error;
      const current = await api('draft_read', { draftId: id }, sessionId);
      if (current.state !== 'editing') { reopenCurrentDraft(current.state); throw new Error(`This draft was ${current.state} in another tab. Your action was not applied.`); }
      acceptDraft(current, false, { remote: true });
      if (!reapply) throw new Error('This draft changed in another tab. The latest version is now shown; repeat your change.');
      next = await api(tool, { draftId: id, baseDraftVersion: current.version, ...args }, sessionId);
    }
    acceptDraft(next);
    if (tool !== 'draft_discard') announceDraft(sessionId, id);
    return next;
  });
  state.mutationTail = task.catch(error => {
    state.saveError = error.message;
    if (error.payload?.error?.code === 'DRAFT_BASE_CONFLICT') { state.draftConflict = true; $('edit-warning').hidden = false; }
  }).finally(() => { state.pending--; layoutControls(); });
  return task;
}

export function changeDraft(operation, group) {
  const operations = operation.type === 'batch' ? operation.operations : [operation];
  if (state.strokes.length && operations.some(op => ['move', 'layout', 'layout_region', 'retire_node', 'retire_edge', 'flow', 'retire_flow', 'edge'].includes(op.type) || (op.type === 'node' && (!state.graph.nodes.some(n => n.id === op.node.id) || op.node.status === 'retired')))) return Promise.reject(new Error('Clear or submit drawings before changing geometry or flow membership.'));
  if (!group) closeEditSession();
  return mutateDraft('draft_change', { operation, ...(group ? { editGroup: group } : {}) }, { reapply: operations.every(op => op.type === 'move') });
}

export async function flushForms() {
  if (state.composing) throw new Error('Finish composing text before saving.');
  clearTimeout(state.instructionTimer); await persistProperties(); await state.mutationTail;
  await saveNode(); await saveEdge(); if (state.flowDirty) throw new Error('Save or discard the flow editor before reviewing.'); await saveInstructions(); await state.mutationTail;
  if (hasUnsaved()) throw new Error('Save or explicitly discard all active input before continuing.');
}

export async function resetDraft() {
  const id = state.graph.sessionId;
  try { localStorage.removeItem(`axcanvas-draft:${id}`); } catch { /* Optional browser storage. */ }
  clearTimeout(state.instructionTimer);
  state.instructionDirty = false; state.strokes = []; $('feedback-note').value = '';
  state.draft = null; state.draftConflict = false; state.layoutUndo = null; await loadGraph(id);
}

export function initDraftControls() {
  for (const direction of ['undo', 'redo']) $(`draft-${direction}`).onclick = async () => {
    try { await prepareSwitch(); await mutateDraft('draft_step', { direction }); } catch (error) { saveFailure(error); }
  };
  $('discard-draft').onclick = async () => {
    if (!confirm('Discard this entire draft, including unsaved form input, notes and drawings? The canonical graph will not change.')) return;
    clearTimeout(state.instructionTimer);
    try { const id = state.draft.id, sessionId = state.graph.sessionId; await mutateDraft('draft_discard', {}); await state.mutationTail; await resetDraft(); announceDraft(sessionId, id); } catch (error) { notice(error.message); }
  };
  document.addEventListener('compositionstart', () => { state.composing = true; clearTimeout(state.propertyTimer); clearTimeout(state.instructionTimer); });
  document.addEventListener('compositionend', () => { state.composing = false; scheduleProperties(); if (state.instructionDirty) state.instructionTimer = setTimeout(() => saveInstructions().catch(saveFailure), 600); });
  for (const id of ['editor', 'edge-editor']) {
    $(id).addEventListener('focusout', event => {
      if (state.composing) return;
      persistProperties().then(() => { if (!$(id).contains(event.relatedTarget)) closeEditSession(); }).catch(saveFailure);
    });
    $(id).addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing && !state.composing && !event.target.matches('textarea,button,select')) {
        if (id === 'editor' && !state.newNode || id === 'edge-editor' && state.graph?.edges.some(e => e.id === state.edgeEditing?.id)) { event.preventDefault(); persistProperties().catch(saveFailure); }
      }
    });
  }
  window.addEventListener('beforeunload', event => { if (state.pending || hasUnsaved()) { event.preventDefault(); event.returnValue = ''; } });
}
