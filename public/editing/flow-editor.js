import { $, newId, notice } from '/core/dom.js';
import { state, currentView, layoutLocked, hasUnsaved } from '/core/state.js';
import { boundaryRoles } from '/shared/flows.js';
import { roleText } from '/canvas/render.js';
import { layoutControls, saveFailure } from '/ui/status.js';
import { prepareSwitch, changeDraft } from '/editing/draft.js';
import { renderEdgePicker } from '/editing/edge-editor.js';
import { select } from '/editing/node-editor.js';
import { fit } from '/canvas/camera.js';

export function renderFlowSelector() {
  $('flow-selector').replaceChildren(new Option('Whole graph', ''));
  for (const flow of state.graph.flows ?? []) if (flow.status !== 'retired' && flow.scope !== 'graph') $('flow-selector').add(new Option(flow.label, flow.id));
  $('flow-selector').value = state.activeFlowId ?? '';
  const scope = currentView();
  $('flow-context').textContent = scope.flow ? `${scope.flow.label} · ${scope.flow.scope}${scope.flow.turnId ? ` · ${scope.flow.turnId}` : ''}` : 'Whole graph · no boundaries defined';
  $('counts').textContent = `${scope.nodes.length} nodes · ${scope.edges.length} relations`;
}

export function renderNodeRoles() {
  $('node-flow-panel').hidden = !state.selected || state.newNode;
  $('node-flow-roles').replaceChildren();
  if (!state.selected || state.newNode) return;
  const flow = currentView().flow;
  $('node-flow-heading').textContent = `${flow?.label ?? 'Whole graph'} · boundaries`;
  $('node-flow-start').checked = flow?.startNodeIds.includes(state.selected.id) ?? false;
  $('node-flow-end').checked = flow?.endNodeIds.includes(state.selected.id) ?? false;
  for (const item of state.graph.flows ?? []) {
    if (item.status === 'retired' || state.selected.status === 'retired' || item.scope !== 'graph' && !item.nodeIds.includes(state.selected.id)) continue;
    const role = boundaryRoles(state.graph, state.selected.id).find(role => role.flowId === item.id);
    const li = document.createElement('li'); li.textContent = `${item.label} · ${role ? roleText(role) : 'Member'}`; $('node-flow-roles').append(li);
  }
}

function emptyFlow(scope) { return { id: newId(), scope, label: scope === 'graph' ? 'Whole graph' : '', status: 'active', nodeIds: [], edgeIds: [], startNodeIds: [], endNodeIds: [] }; }

function selectedValues(id) { return Array.from($(id).selectedOptions, option => option.value); }

export function updateFlowFields() {
  const whole = $('flow-scope').value === 'graph', turn = $('flow-scope').value === 'turn';
  $('flow-turn-id').disabled = !turn; $('flow-turn-id').required = turn;
  $('flow-nodes').disabled = whole; $('flow-edges').disabled = whole;
}

export function openFlow(create) {
  if (!state.graph || state.pending || layoutLocked() || hasUnsaved() || state.strokes.length) { notice('Save or discard forms and clear or submit drawings before editing flow membership.'); return; }
  state.flowEditing = structuredClone(create ? emptyFlow('custom') : currentView().flow ?? emptyFlow('graph'));
  $('flow-label').value = state.flowEditing.label; $('flow-scope').value = state.flowEditing.scope; $('flow-turn-id').value = state.flowEditing.turnId ?? '';
  for (const [id, key] of [['flow-nodes', 'nodeIds'], ['flow-starts', 'startNodeIds'], ['flow-ends', 'endNodeIds']]) {
    $(id).replaceChildren();
    for (const node of state.graph.nodes.filter(node => node.status !== 'retired')) $(id).add(new Option(`${node.label} · ${node.id}`, node.id, false, state.flowEditing[key].includes(node.id)));
  }
  $('flow-edges').replaceChildren();
  for (const edge of state.graph.edges.filter(edge => edge.status === 'active')) $('flow-edges').add(new Option(`${edge.source} → ${edge.target}: ${edge.relation}`, edge.id, false, state.flowEditing.edgeIds.includes(edge.id)));
  $('flow-retire').hidden = !state.graph.flows?.some(flow => flow.id === state.flowEditing.id);
  state.flowDirty = true; updateFlowFields(); $('flow-editor').showModal(); layoutControls();
}

export function closeFlow() { state.flowDirty = false; state.flowEditing = null; $('flow-editor').close(); layoutControls(); }

export function initFlowEditor() {
  $('flow-selector').onchange = async () => {
    const next = $('flow-selector').value || null; $('flow-selector').value = state.activeFlowId ?? '';
    try { await prepareSwitch(); } catch (error) { saveFailure(error); return; }
    if (state.strokes.length || state.dragging || state.reviewBusy || layoutLocked()) { notice('Clear or submit the captured drawing before changing scope.'); return; }
    state.selection.clear(); state.activeFlowId = next; state.layoutUndo = null; state.review = null;
    state.edgeEditing = null; $('edge-editor').hidden = true;
    renderFlowSelector(); renderEdgePicker(); select(currentView().nodes.some(node => node.id === state.selected?.id) ? state.selected.id : null, true);
    if (currentView().layoutDirection) $('layout-direction').value = currentView().layoutDirection;
    fit();
  };
  $('add-flow').onclick = () => openFlow(true);
  $('edit-flow').onclick = () => openFlow(false);
  $('flow-form').oninput = () => { state.flowDirty = true; updateFlowFields(); };
  $('flow-cancel').onclick = closeFlow;
  $('flow-editor').addEventListener('cancel', event => { event.preventDefault(); if (!state.pending) closeFlow(); });
  $('flow-form').onsubmit = async event => {
    event.preventDefault();
    if (!$('flow-form').reportValidity() || state.pending) return;
    const scope = $('flow-scope').value;
    const flow = { id: state.flowEditing.id, status: 'active', scope, label: $('flow-label').value, nodeIds: scope === 'graph' ? [] : selectedValues('flow-nodes'), edgeIds: scope === 'graph' ? [] : selectedValues('flow-edges'), startNodeIds: selectedValues('flow-starts'), endNodeIds: selectedValues('flow-ends'), ...(scope === 'turn' ? { turnId: $('flow-turn-id').value } : {}) };
    try {
      await changeDraft({ type: 'flow', flow }); closeFlow();
      state.activeFlowId = scope === 'graph' ? null : flow.id; renderFlowSelector(); renderEdgePicker(); select(null, true); fit();
      notice('Flow saved to draft.');
    } catch (error) { notice(`${error.message}\nYour flow input is preserved.`); }
  };
  $('flow-retire').onclick = async () => {
    if (!state.flowEditing || state.pending) return;
    try { await changeDraft({ type: 'retire_flow', flowId: state.flowEditing.id }); closeFlow(); renderFlowSelector(); select(null, true); fit(); }
    catch (error) { notice(error.message); }
  };
  for (const [id, key] of [['node-flow-start', 'startNodeIds'], ['node-flow-end', 'endNodeIds']]) $(id).onchange = async () => {
    if (!state.selected || state.newNode || hasUnsaved() || state.strokes.length || state.pending || layoutLocked()) { renderNodeRoles(); return; }
    const flow = structuredClone(currentView().flow ?? emptyFlow('graph')), nodeId = state.selected.id;
    flow[key] = $(id).checked ? [...new Set([...flow[key], nodeId])] : flow[key].filter(member => member !== nodeId);
    try { await changeDraft({ type: 'flow', flow }); notice('Boundary role saved to draft.'); }
    catch (error) { notice(error.message); renderNodeRoles(); }
  };
}
