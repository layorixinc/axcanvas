import { $ } from '/core/dom.js';
import { closeEditSession, changeDraft, editGroup } from '/editing/draft.js';
import { state, currentView } from '/core/state.js';
import { renderInk } from '/canvas/render.js';
import { saveFailure, layoutControls } from '/ui/status.js';
import { navigateSearchNode } from '/search/navigation.js';

/** The field records which instruction its text belongs to (dataset.scope general|node|multiple, dataset.nodeId); saves use that owner, never the live selection. */
export function renderInstructionEditor() {
  const target = state.instructionTarget, node = state.graph?.nodes.find(node => node.id === target), multiple = state.selection.size > 1, field = $('feedback-note');
  if (!state.instructionDirty) {
    field.value = multiple ? '' : target === null ? state.draft?.note ?? '' : state.draft?.nodeInstructions[target] ?? '';
    field.dataset.scope = multiple ? 'multiple' : target === null ? 'general' : 'node';
    field.dataset.nodeId = target ?? '';
  }
  $('feedback-target').textContent = multiple ? 'Select one node to write its instruction. Multiple selections cannot have instructions.' : target === null ? 'General instruction for this draft' : `Instruction for: ${node?.label ?? 'Removed node'}${node?.status === 'retired' ? ' (retired node)' : ''}`;
  const warning = target !== null && (!node || node.status === 'retired');
  $('instruction-warning').hidden = !warning;
  $('instruction-warning').textContent = warning ? `${node ? 'Retired' : 'Removed'} node · will be flagged in review` : '';
  $('node-instruction-list').replaceChildren();
  for (const [nodeId, note] of Object.entries(state.draft?.nodeInstructions ?? {})) {
    const node = state.graph.nodes.find(node => node.id === nodeId), item = document.createElement('li'), label = document.createElement('button'), excerpt = document.createElement('p');
    item.dataset.instructionNodeId = nodeId;
    label.textContent = node?.label ?? 'Removed node';
    label.disabled = !node;
    label.onclick = () => navigateSearchNode(nodeId).catch(saveFailure);
    excerpt.textContent = note.length > 160 ? `${note.slice(0, 160)}…` : note;
    item.append(label, excerpt);
    if (!node || node.status === 'retired') {
      const warning = document.createElement('p'); warning.className = 'warning';
      warning.textContent = `${node ? 'Retired' : 'Removed'} node · will be flagged in review`; item.append(warning);
    }
    $('node-instruction-list').append(item);
  }
  layoutControls();
}

export async function saveInstructions() {
  clearTimeout(state.instructionTimer);
  if (!state.draft || !state.instructionDirty || state.composing) return;
  const field = $('feedback-note'), scope = field.dataset.scope ?? 'general', owner = field.dataset.nodeId ?? '';
  const note = field.value, savedStrokes = structuredClone(state.strokes), flowId = state.strokes.length ? state.captureFlowId : state.activeFlowId;
  const members = new Set(currentView().nodes.map(node => node.id));
  const nodeIds = state.draft.nodeIds.filter(id => members.has(id));
  if (scope === 'node' && note !== (state.draft.nodeInstructions[owner] ?? '')) await changeDraft({ type: 'node_instruction', nodeId: owner, note }, editGroup(`node_instruction:${owner}`));
  if (JSON.stringify(savedStrokes) !== JSON.stringify(state.draft.strokes) || scope === 'general' && note !== state.draft.note) {
    await changeDraft({ type: 'instruction', note: scope === 'general' ? note : state.draft.note, strokes: savedStrokes, nodeIds, flowId }, editGroup('instruction'));
  }
  if (field.dataset.scope === scope && field.dataset.nodeId === owner && field.value === note && JSON.stringify(state.strokes) === JSON.stringify(savedStrokes)) { state.instructionDirty = false; state.saveError = ''; }
  layoutControls();
}

export function initInstructions() {
  $('clear-ink').onclick = () => { closeEditSession(); state.strokes = []; state.instructionDirty = true; renderInk(); saveInstructions().then(closeEditSession).catch(saveFailure); layoutControls(); };
  $('feedback-note').oninput = () => { state.instructionDirty = true; state.review = null; clearTimeout(state.instructionTimer); if (!state.composing) state.instructionTimer = setTimeout(() => saveInstructions().catch(saveFailure), 600); layoutControls(); };
  $('feedback-note').addEventListener('blur', () => { if (!state.composing) saveInstructions().then(closeEditSession).catch(saveFailure); });
}
