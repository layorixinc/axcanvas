import { $, notice, newId } from '/core/dom.js';
import { state, visibleEdges, layoutLocked, hasUnsaved } from '/core/state.js';
import { prepareSwitch, scheduleProperties, closeEditSession, changeDraft, editGroup } from '/editing/draft.js';
import { saveFailure, layoutControls } from '/ui/status.js';
import { KIND_NAMES } from '/core/kinds.js';
import { renderNodeRoles } from '/editing/flow-editor.js';
import { draw } from '/canvas/render.js';
import { tagKey, TAG_PALETTE, tagColor } from '/shared/tags.js';
import { renderInstructionEditor, saveInstructions } from '/editing/instructions.js';

export function formSnapshot(kind) {
  return JSON.stringify([(kind === 'node' ? ['node-label', 'node-detail', 'node-tags', 'node-status', 'node-type', 'node-x', 'node-y'] : ['edge-source', 'edge-target', 'edge-relation']).map(id => $(id).value), kind === 'node' ? [...$('node-tag-palette').querySelectorAll('select')].map(select => [select.dataset.tag, select.value]) : []]);
}

/** `reveal` opens Properties; draft refreshes pass false so the active Inspector tab and focus stay put. */
export function select(id, discard = false, focus, additive = false, reveal = true) {
  if ((state.dirty || state.edgeDirty || state.instructionDirty) && !discard) { prepareSwitch().then(() => select(id, true, focus, additive, reveal)).catch(saveFailure); return; }
  if (typeof focus === 'boolean') $('focus-relations').checked = focus;
  if (!additive) state.selection = new Set(id ? [id] : []);
  state.selected = state.graph.nodes.find(n => n.id === id); state.dirty = false;
  state.newNode = false; $('new-node-position').hidden = true; $('edge-editor').hidden = true;
  $('editor').hidden = !state.selected; $('hint').hidden = !!state.selected; $('edit-warning').hidden = true;
  $('node-label').setCustomValidity('');
  $('node-tags').setCustomValidity('');
  if (state.selected) {
    $('inspector-title').textContent = 'Node details and editing'; $('node-kind').textContent = KIND_NAMES[state.selected.kind]; $('node-id').textContent = state.selected.id;
    $('node-label').value = state.selected.label; $('node-detail').value = state.selected.detail; $('node-status').value = state.selected.status;
    $('node-type').value = state.selected.kind;
    $('node-tags').value = (state.selected.tags ?? []).join(', ');
    $('node-tag-palette').replaceChildren(); renderTagPalette();
    $('sources').replaceChildren();
    for (const source of state.selected.sources) {
      const li = document.createElement('li');
      if (source.kind === 'url' && /^https?:\/\//i.test(source.ref)) { const a = document.createElement('a'); a.href = source.ref; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = source.ref; li.append(a); }
      else li.textContent = `${source.kind}: ${source.ref}`;
      $('sources').append(li);
    }
  }
  $('relation-panel').hidden = !state.selected;
  $('node-relations').replaceChildren();
  if (state.selected) for (const edge of state.graph.edges) if (edge.status === 'active' && (edge.source === state.selected.id || edge.target === state.selected.id)) {
    const item = document.createElement('li'), source = state.graph.nodes.find(n => n.id === edge.source), target = state.graph.nodes.find(n => n.id === edge.target);
    item.textContent = `${source.label} → ${target.label}: ${edge.relation}${state.activeFlowId && !visibleEdges().some(member => member.id === edge.id) ? ' (outside selected flow)' : ''}`;
    $('node-relations').append(item);
  }
  const target = state.selection.size === 1 ? [...state.selection][0] : null;
  if (state.instructionTarget !== target) {
    // Paths that skip prepareSwitch (e.g. Retire) must not carry unsaved text to the next target: save it to its own owner first.
    if (state.instructionDirty) { saveInstructions().catch(saveFailure); state.instructionDirty = false; }
    state.instructionTarget = target;
  }
  renderInstructionEditor();
  renderNodeRoles();
  if (state.selection.size > 1) { $('editor').hidden = true; $('relation-panel').hidden = true; $('node-flow-panel').hidden = true; $('hint').hidden = false; $('hint').textContent = `${state.selection.size} nodes selected`; $('inspector-title').textContent = 'Selection'; }
  else if (!state.selected) $('hint').textContent = 'Select an object to inspect it.';
  if (state.selected && reveal) state.workspace?.showPanel('properties');
  draw(); layoutControls();
}

export function nodeTags() {
  const tags = $('node-tags').value.split(',').map(tag => tag.trim()).filter(Boolean);
  const message = tags.length > 32 ? 'Use at most 32 tags.' : tags.some(tag => tag.length > 64 || /[\s,#]/u.test(tag)) ? 'Each tag must be 1–64 characters without whitespace, commas or #.' : new Set(tags.map(tag => tag.normalize('NFKC').toLowerCase())).size !== tags.length ? 'Tags must be unique.' : '';
  $('node-tags').setCustomValidity(message);
  return tags;
}

export function renderTagPalette() {
  const host = $('node-tag-palette'), existing = new Map([...host.querySelectorAll('select')].map(select => [select.dataset.tag, select.value])); host.replaceChildren();
  for (const tag of nodeTags()) {
    const label = document.createElement('label'); label.textContent = '#' + tag;
    const select = document.createElement('select'); select.setAttribute('aria-label', `Color for #${tag}`); select.dataset.tag = tagKey(tag);
    select.add(new Option('Automatic', ''));
    for (const name of Object.keys(TAG_PALETTE)) select.add(new Option(name[0].toUpperCase() + name.slice(1), name));
    select.value = existing.has(tagKey(tag)) ? existing.get(tagKey(tag)) : Object.hasOwn(state.selected?.tagColors ?? {}, tagKey(tag)) ? state.selected.tagColors[tagKey(tag)] : '';
    select.style.borderColor = tagColor(state.selected ?? {}, tag);
    select.disabled = layoutLocked() || state.reviewBusy;
    label.append(select); host.append(label);
  }
}

export async function saveNode(report = true) {
  if (!state.selected || !state.dirty || state.composing) return;
  $('node-label').setCustomValidity($('node-label').value.trim() ? '' : 'Enter a node label.');
  const tags = nodeTags();
  const tagColors = Object.fromEntries([...$('node-tag-palette').querySelectorAll('select')].filter(select => select.value && tags.some(tag => tagKey(tag) === select.dataset.tag)).map(select => [select.dataset.tag, select.value]));
  if (!(report ? $('editor').reportValidity() : $('editor').checkValidity())) throw new Error('Complete the node form before saving.');
  const snapshot = formSnapshot('node'), creating = state.newNode;
  const node = { ...state.selected, kind: $('node-type').value, label: $('node-label').value, detail: $('node-detail').value, status: $('node-status').value, ...(state.selected.tags !== undefined || tags.length ? { tags } : {}), ...(state.selected.tagColors !== undefined || Object.keys(tagColors).length ? { tagColors } : {}) };
  const operation = node.status === 'retired' && !creating ? { type: 'retire_node', nodeId: node.id } : { type: 'node', node };
  if (creating) { operation.position = { x: Number($('node-x').value), y: Number($('node-y').value) }; operation.flowId = state.nodeFormFlowId; }
  await changeDraft(operation, creating ? undefined : editGroup(`node:${node.id}`));
  state.saveError = ''; state.newNode = false; state.selected = state.graph.nodes.find(n => n.id === node.id);
  if (snapshot === formSnapshot('node')) { state.dirty = false; if (creating) select(node.id, true); else { renderNodeRoles(); draw(); } }
  if (creating) { state.tool = 'select'; state.penMode = false; state.workspace.setTool(state.tool); draw(); }
  layoutControls();
}

export function placeNode(position) {
  if (hasUnsaved()) { notice('Save or discard active input before adding a node.'); return; }
  if (state.strokes.length) { notice('Clear or submit drawings before changing geometry.'); return; }
  state.selected = { id: newId(), kind: state.placementKind, label: '', detail: '', status: 'proposed', sources: [] }; state.newNode = true; state.dirty = true;
  state.nodeFormFlowId = state.activeFlowId;
  $('node-flow-panel').hidden = true;
  $('editor').hidden = false; $('hint').hidden = true; $('new-node-position').hidden = false; $('inspector-title').textContent = 'Create node';
  $('node-id').textContent = state.selected.id; $('node-kind').textContent = KIND_NAMES[state.placementKind]; $('node-type').value = state.placementKind; $('node-label').value = ''; $('node-detail').value = ''; $('node-status').value = 'proposed';
  $('node-tags').value = ''; $('node-tags').setCustomValidity('');
  $('node-tag-palette').replaceChildren();
  $('node-x').value = Math.round(position.x); $('node-y').value = Math.round(position.y);
  state.selection.clear(); state.instructionTarget = null; renderInstructionEditor(); state.workspace.showPanel('properties');
  $('sources').replaceChildren(); $('node-label').focus(); layoutControls();
}

export function initNodeEditor() {
  $('editor').addEventListener('input', () => { $('node-label').setCustomValidity(''); $('node-tags').setCustomValidity(''); state.dirty = true; state.review = null; scheduleProperties(); layoutControls(); });
  $('cancel').onclick = () => { closeEditSession(); state.saveError = ''; state.dirty = false; if (state.newNode) { state.newNode = false; state.selected = null; } select(state.selected?.id, true); };
  $('editor').onsubmit = async e => {
    e.preventDefault();
    try { await saveNode(); notice('Saved to draft.'); }
    catch (error) { saveFailure(error); }
  };
  $('node-tags').addEventListener('change', renderTagPalette);
  $('retire-node').onclick = async () => {
    if (!state.selected) return;
    if (state.dirty) { notice('Save or discard node input before retiring it.'); return; }
    if (state.strokes.length) { notice('Clear or submit drawings before changing geometry.'); return; }
    try {
      await prepareSwitch();
      const nodeId = state.selected.id, instructed = !!state.draft.nodeInstructions[nodeId];
      await changeDraft({ type: 'retire_node', nodeId }); select(null, true);
      if (instructed) notice('Node retired. Its agent instruction is kept and will be flagged in review.');
    } catch (error) { notice(error.message); }
  };
}
