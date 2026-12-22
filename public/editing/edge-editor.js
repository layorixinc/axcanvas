import { $, notice, newId } from '/core/dom.js';
import { visibleEdges, state, layoutLocked, currentView } from '/core/state.js';
import { layoutControls, saveFailure } from '/ui/status.js';
import { formSnapshot, select } from '/editing/node-editor.js';
import { changeDraft, editGroup, scheduleProperties, closeEditSession } from '/editing/draft.js';
import { draw } from '/canvas/render.js';

export function renderEdgePicker() {
  const picker = $('edge-picker'); picker.replaceChildren(new Option('Choose a relationship', ''));
  for (const edge of visibleEdges()) picker.add(new Option(`${edge.source} → ${edge.target}: ${edge.relation}`, edge.id));
  picker.value = state.edgeEditing?.id ?? '';
}

export function openEdge(id) {
  if (state.pending || layoutLocked() || state.dirty || state.edgeDirty) { notice('Save or discard active edits first.'); return; }
  const edge = state.graph.edges.find(e => e.id === id);
  state.edgeEditing = edge ? { ...edge } : { id: newId(), source: state.selected?.id ?? '', target: '', relation: '', status: 'active' };
  state.edgeFormFlowId = state.activeFlowId;
  for (const field of ['edge-source', 'edge-target']) {
    $(field).replaceChildren(new Option('Choose a node', ''));
    for (const node of currentView().nodes) $(field).add(new Option(`${node.label} · ${node.id}`, node.id));
  }
  $('edge-id').textContent = state.edgeEditing.id; $('edge-source').value = state.edgeEditing.source; $('edge-target').value = state.edgeEditing.target;
  $('edge-relation').value = state.edgeEditing.relation; $('edge-editor').hidden = false; $('edge-retire').hidden = !edge;
  $('editor').hidden = true; $('relation-panel').hidden = true; $('node-flow-panel').hidden = true; $('hint').hidden = true; $('inspector-title').textContent = 'Relationship'; state.workspace?.showPanel('properties');
  state.edgeDirty = !edge; $('edge-source').focus(); layoutControls();
}

export async function saveEdge(report = true) {
  if (!state.edgeDirty || state.composing) return;
  $('edge-relation').setCustomValidity($('edge-relation').value.trim() ? '' : 'Enter a relationship label.');
  if (!(report ? $('edge-editor').reportValidity() : $('edge-editor').checkValidity())) throw new Error('Complete the relationship form before saving.');
  const snapshot = formSnapshot('edge'), creating = !state.graph.edges.some(e => e.id === state.edgeEditing.id);
  const edge = { ...state.edgeEditing, source: $('edge-source').value, target: $('edge-target').value, relation: $('edge-relation').value };
  await changeDraft({ type: 'edge', edge, flowId: state.edgeFormFlowId }, creating ? undefined : editGroup(`edge:${edge.id}`));
  state.saveError = ''; if (snapshot === formSnapshot('edge')) state.edgeDirty = false;
  state.edgeEditing = edge; $('edge-retire').hidden = false;
  if (creating) { state.connector = null; state.tool = 'select'; state.penMode = false; state.workspace.setTool(state.tool); draw(); }
  layoutControls();
}

export function initEdgeEditor() {
  $('edge-picker').onchange = () => { if ($('edge-picker').value) openEdge($('edge-picker').value); };
  $('edge-editor').oninput = () => { $('edge-relation').setCustomValidity(''); state.edgeDirty = true; state.review = null; scheduleProperties(); layoutControls(); };
  $('edge-reverse').onclick = () => { const source = $('edge-source').value; $('edge-source').value = $('edge-target').value; $('edge-target').value = source; state.edgeDirty = true; state.review = null; scheduleProperties(); layoutControls(); };
  $('edge-editor').onsubmit = async e => { e.preventDefault(); try { await saveEdge(); notice('Relationship saved to draft.'); } catch (error) { saveFailure(error); } };
  $('edge-cancel').onclick = () => { closeEditSession(); state.saveError = ''; state.edgeDirty = false; state.edgeEditing = null; $('edge-editor').hidden = true; select(state.selected?.id, true, undefined, true); layoutControls(); };
  $('edge-retire').onclick = async () => {
    if (state.edgeDirty) { notice('Save or discard relationship input before retiring it.'); return; }
    try { await changeDraft({ type: 'retire_edge', edgeId: state.edgeEditing.id }); state.edgeEditing = null; $('edge-editor').hidden = true; } catch (error) { notice(error.message); }
  };
}
