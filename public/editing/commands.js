import { prepareSwitch, changeDraft, flushForms, mutateDraft } from '/editing/draft.js';
import { layoutLocked, state, activeNodes, visibleEdges, point, hasUnsaved } from '/core/state.js';
import { $, newId, editable } from '/core/dom.js';
import { draw } from '/canvas/render.js';
import { refreshWorkspace, saveFailure, layoutControls } from '/ui/status.js';
import { select } from '/editing/node-editor.js';
import { centerSelection, canCenterSelection } from '/canvas/camera.js';
import { runLayout, regionCount, canLayoutRegion } from '/layout/runner.js';
import { KIND_NAMES } from '/core/kinds.js';
import { cancelGesture } from '/canvas/gestures.js';

export async function setTool(next) {
  try { await prepareSwitch(); if (layoutLocked() || state.reviewBusy) return; state.connector = null; state.tool = next; state.penMode = next === 'draw'; state.workspace.setTool(next); $('canvas').classList.toggle('drawing', state.penMode); draw(); refreshWorkspace(); }
  catch (error) { state.workspace.setTool(state.tool); saveFailure(error); }
}

export function copySelection() {
  const nodes = activeNodes().filter(n => state.selection.has(n.id));
  if (!nodes.length) throw new Error('Select nodes to copy.');
  state.clipboard = { nodes: structuredClone(nodes), edges: structuredClone(visibleEdges().filter(e => e.status === 'active' && state.selection.has(e.source) && state.selection.has(e.target))), positions: Object.fromEntries(nodes.map(n => [n.id, { ...point(n) }])), offset: 0 };
}

export async function pasteSelection() {
  if (!state.clipboard) throw new Error('Copy nodes before pasting.');
  const ids = new Map(state.clipboard.nodes.map(n => [n.id, newId()])), offset = state.clipboard.offset + 40;
  const operations = state.clipboard.nodes.map(n => ({ type: 'node', node: { ...structuredClone(n), id: ids.get(n.id) }, position: { x: state.clipboard.positions[n.id].x + offset, y: state.clipboard.positions[n.id].y + offset }, flowId: state.activeFlowId }));
  operations.push(...state.clipboard.edges.map(e => ({ type: 'edge', edge: { ...structuredClone(e), id: newId(), source: ids.get(e.source), target: ids.get(e.target) }, flowId: state.activeFlowId })));
  if (operations.length > 300) throw new Error('Select fewer nodes and relationships (maximum 300 operations per paste).');
  await changeDraft({ type: 'batch', operations }); state.clipboard.offset = offset;
  state.selection = new Set(ids.values()); select([...state.selection].at(-1), true, false, true);
}

export async function dispatchCommand(command) {
  if (command === 'center-selection') { await centerSelection(); return; }
  if (command === 'layout-connected' || command === 'layout-tags') { await runLayout(command.slice('layout-'.length)); return; }
  if (command.startsWith('node-kind:')) {
    const kind = command.slice('node-kind:'.length);
    if (Object.hasOwn(KIND_NAMES, kind)) { state.placementKind = kind; if (state.newNode) { $('node-type').value = kind; state.dirty = true; layoutControls(); } }
    return;
  }
  if (command === 'cancel-tool') { cancelGesture(); return; }
  if (!state.graph) return;
  await prepareSwitch();
  if (layoutLocked() || state.reviewBusy || state.dragging) throw new Error('Finish the current gesture or layout before continuing.');
  if (command === 'copy-selection') { copySelection(); return; }
  if (state.strokes.length || hasUnsaved()) throw new Error('Save forms and clear or submit drawings before changing geometry.');
  if (command === 'duplicate-selection') { copySelection(); await pasteSelection(); return; }
  if (command === 'paste-selection') { await pasteSelection(); return; }
  const nodes = activeNodes().filter(n => state.selection.has(n.id));
  if (!nodes.length) throw new Error('Select nodes first.');
  if (command === 'retire-selection') {
    const instructed = nodes.some(node => state.draft.nodeInstructions[node.id]);
    await changeDraft({ type: 'batch', operations: nodes.map(n => ({ type: 'retire_node', nodeId: n.id })) }); select(null, true);
    if (instructed) notice('Node retired. Its agent instruction is kept and will be flagged in review.');
    return;
  }
  const positions = Object.fromEntries(nodes.map(n => [n.id, { ...point(n) }]));
  const axis = command === 'align-left' || command === 'distribute-horizontal' ? 'x' : 'y';
  if (command.startsWith('nudge:')) {
    const [, key, step] = command.split(':');
    for (const p of Object.values(positions)) { p.x += key === 'ArrowLeft' ? -Number(step) : key === 'ArrowRight' ? Number(step) : 0; p.y += key === 'ArrowUp' ? -Number(step) : key === 'ArrowDown' ? Number(step) : 0; }
  } else if (command === 'align-left' || command === 'align-top') {
    const value = Math.min(...Object.values(positions).map(p => p[axis])); for (const p of Object.values(positions)) p[axis] = value;
  } else if (command === 'distribute-horizontal' || command === 'distribute-vertical') {
    if (nodes.length < 3) throw new Error('Select at least three nodes to distribute.');
    const ordered = Object.values(positions).sort((a, b) => a[axis] - b[axis]), start = ordered[0][axis], step = (ordered.at(-1)[axis] - start) / (ordered.length - 1);
    ordered.forEach((p, i) => { p[axis] = Math.round(start + i * step); });
  } else throw new Error(`Unknown workspace command: ${command}`);
  await changeDraft({ type: 'batch', operations: Object.entries(positions).map(([nodeId, position]) => ({ type: 'move', nodeId, position, flowId: state.activeFlowId })) });
}

function releaseSpace() { if (state.spaceTool) { state.spaceTool = null; state.workspace.setTool(state.tool); refreshWorkspace(); } }

export function initShortcuts() {
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || state.composing || event.isComposing || event.target.closest?.('dialog[open],#minimap')) return;
    const key = event.key.toLowerCase(), modifier = event.ctrlKey || event.metaKey;
    if (modifier && key === 's') { event.preventDefault(); flushForms().catch(saveFailure); return; }
    if (key === 'escape' && (state.newNode || state.connector || state.gesture || state.dragging?.ink || state.edgeEditing && !state.graph?.edges.some(e => e.id === state.edgeEditing.id))) { event.preventDefault(); cancelGesture(); return; }
    if (editable(event.target)) return;
    if (modifier) {
      const command = { c: 'copy-selection', v: 'paste-selection', d: 'duplicate-selection' }[key];
      if (command) { event.preventDefault(); dispatchCommand(command).catch(saveFailure); }
      else if (key === 'z' || key === 'y') { event.preventDefault(); prepareSwitch().then(() => mutateDraft('draft_step', { direction: key === 'y' || event.shiftKey ? 'redo' : 'undo' })).catch(saveFailure); }
      return;
    }
    if (event.altKey) return;
    if (key === 'f' && event.target.closest?.('#canvas,#toolbox')) { event.preventDefault(); centerSelection(); return; }
    if (key === 'l' && event.shiftKey && event.target.closest?.('#canvas,#toolbox')) { event.preventDefault(); runLayout('connected'); return; }
    if (event.code === 'Space') { if (event.target.closest?.('button')) return; event.preventDefault(); if (!state.spaceTool) { state.spaceTool = state.tool; state.workspace.setTool('hand'); } return; }
    if (key === 'escape') { event.preventDefault(); prepareSwitch().then(() => { cancelGesture(); select(null, true); }).catch(saveFailure); return; }
    if (event.key.startsWith('Arrow') && state.selection.size) { event.preventDefault(); dispatchCommand(`nudge:${event.key}:${event.shiftKey ? 10 : 1}`).catch(saveFailure); return; }
    const next = { v: 'select', h: 'hand', n: 'node', c: 'connect', p: 'draw', e: 'erase' }[key];
    if (next) { event.preventDefault(); setTool(next); }
  });
  document.addEventListener('keyup', event => { if (event.code === 'Space') releaseSpace(); });
  window.addEventListener('blur', releaseSpace);
  $('canvas').addEventListener('contextmenu', event => {
    event.preventDefault(); $('canvas-context-menu')?.remove();
    const clean = !hasUnsaved();
    const id = event.target.closest('[data-node-id]')?.dataset.nodeId;
    if (clean && id && !state.selection.has(id)) select(id, true);
    const menu = document.createElement('div'); menu.id = 'canvas-context-menu'; menu.setAttribute('role', 'menu');
    Object.assign(menu.style, { position: 'fixed', left: `${Math.min(event.clientX, innerWidth - 210)}px`, top: `${Math.min(event.clientY, innerHeight - 320)}px`, zIndex: '100', background: '#17212f', padding: '8px', border: '1px solid #8aabff', display: 'grid' });
    const commands = [['center-selection', 'Center selection'], ['layout-connected', `Layout connected component (${regionCount('connected')})`], ['layout-tags', `Layout matching tags (${regionCount('tags')})`], ...(clean ? [['copy-selection', 'Copy'], ['paste-selection', 'Paste'], ['duplicate-selection', 'Duplicate'], ['align-left', 'Align left'], ['align-top', 'Align top'], ['distribute-horizontal', 'Distribute horizontally'], ['distribute-vertical', 'Distribute vertically'], ['retire-selection', 'Retire selection']] : [])];
    for (const [command, text] of commands) {
      const button = document.createElement('button'); button.textContent = text; button.setAttribute('role', 'menuitem'); button.dataset.command = command;
      if (command === 'center-selection') button.disabled = !canCenterSelection();
      if (command === 'layout-connected' || command === 'layout-tags') button.disabled = !canLayoutRegion() || regionCount(command.slice('layout-'.length)) === 0;
      button.onclick = () => { menu.remove(); dispatchCommand(command).catch(saveFailure); }; menu.append(button);
    }
    document.body.append(menu); menu.firstElementChild.focus();
  });
  document.addEventListener('pointerdown', event => { if (!event.target.closest('#canvas-context-menu')) $('canvas-context-menu')?.remove(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') $('canvas-context-menu')?.remove(); });
}
