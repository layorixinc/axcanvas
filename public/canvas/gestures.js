import { $, notice, svg } from '/core/dom.js';
import { state, layoutLocked, hasUnsaved, activeNodes, point } from '/core/state.js';
import { refreshWorkspace, saveFailure, layoutControls } from '/ui/status.js';
import { screenPoint, view } from '/canvas/camera.js';
import { renderInk, drawEdges, draw, renderConnector } from '/canvas/render.js';
import { drawMinimap } from '/canvas/minimap.js';
import { closeEditSession, changeDraft, prepareSwitch } from '/editing/draft.js';
import { saveInstructions } from '/editing/instructions.js';
import { select, placeNode } from '/editing/node-editor.js';
import { openEdge } from '/editing/edge-editor.js';

function startPan(e) {
  e.preventDefault();
  const inverse = $('canvas').getScreenCTM().inverse();
  state.dragging = { camera: { ...state.camera }, clientX: e.clientX, clientY: e.clientY, pointerId: e.pointerId, scaleX: inverse.a, scaleY: inverse.d };
  $('canvas').classList.add('panning');
  $('canvas').setPointerCapture(e.pointerId);
  refreshWorkspace();
}

async function endDrag(e) {
  if (!state.dragging || (state.dragging.pointerId !== undefined && state.dragging.pointerId !== e.pointerId)) return;
  const d = state.dragging; state.dragging = null;
  $('canvas').classList.remove('panning');
  if (d.pointerId !== undefined && $('canvas').hasPointerCapture(d.pointerId)) $('canvas').releasePointerCapture(d.pointerId);
  if (d.ink) { if (e.type !== 'pointerup' || d.stroke.points.length < 2) state.strokes.pop(); renderInk(); if (e.type === 'pointerup' && d.stroke.points.length > 1) { closeEditSession(); state.instructionDirty = true; saveInstructions().then(closeEditSession).catch(saveFailure); } layoutControls(); return; }
  if (d.id && d.moved && e.type === 'pointerup') {
    try { await changeDraft({ type: 'batch', operations: Object.entries(d.positions).map(([nodeId, position]) => ({ type: 'move', nodeId, position, flowId: d.flowId })) }); }
    catch (error) { notice(error.message); draw(); }
  } else if (d.id && e.type === 'pointerup') select(d.id, true, e.ctrlKey);
  else draw();
  layoutControls();
}

export function nodePointerDown(e, node) {
  if (e.button !== 0 || state.spaceTool || ['hand', 'draw', 'erase', 'node'].includes(state.tool)) return;
  e.stopPropagation();
  e.preventDefault();
  $('canvas').focus({ preventScroll: true });
  if (state.tool === 'connect') {
    if (state.connector) completeConnector(node.id);
    else beginConnector(e, node.id, false);
    return;
  }
  if (hasUnsaved() || state.pending) {
    prepareSwitch().then(() => {
      if (e.shiftKey) { if (state.selection.has(node.id)) state.selection.delete(node.id); else state.selection.add(node.id); }
      select(e.shiftKey ? [...state.selection].at(-1) : node.id, true, e.ctrlKey, e.shiftKey);
    }).catch(saveFailure); return;
  }
  closeEditSession();
  if (e.shiftKey) {
    if (state.selection.has(node.id)) state.selection.delete(node.id); else state.selection.add(node.id);
    select(state.selection.has(node.id) ? node.id : [...state.selection].at(-1), true, e.ctrlKey, true);
    return;
  }
  if (!state.selection.has(node.id)) select(node.id, true, e.ctrlKey);
  else select(node.id, true, e.ctrlKey, true);
  if (layoutLocked() || state.reviewBusy || state.strokes.length) { if (state.strokes.length) notice('Clear or submit drawings before moving nodes.'); draw(); return; }
  const origins = Object.fromEntries(activeNodes().filter(n => state.selection.has(n.id)).map(n => [n.id, { ...point(n) }]));
  state.dragging = { id: node.id, flowId: state.activeFlowId, start: screenPoint(e), origins, positions: structuredClone(origins), moved: false, pointerId: e.pointerId };
  $('canvas').setPointerCapture(e.pointerId);
  refreshWorkspace();
}

export function beginConnector(e, source, drag = true) {
  if (state.pending || hasUnsaved() || layoutLocked() || state.strokes.length) { notice('Save forms and clear or submit drawings before connecting nodes.'); return; }
  closeEditSession(); state.tool = 'connect'; state.penMode = false; state.workspace.setTool(state.tool);
  state.connector = { source, point: screenPoint(e), drag };
  if (drag) $('canvas').setPointerCapture(e.pointerId);
  draw();
}

export function completeConnector(target) {
  if (!state.connector) return;
  const source = state.connector.source; state.connector = null;
  openEdge();
  if (!state.edgeEditing) return;
  $('edge-source').value = source; $('edge-target').value = target; state.edgeDirty = true;
  $('edge-relation').focus(); draw();
}

function eraseAt(p) {
  const radius = 12 * state.camera.w / Math.max(1, $('canvas').getBoundingClientRect().width);
  const hit = stroke => stroke.points.some((b, i) => {
    const a = stroke.points[Math.max(0, i - 1)], dx = b.x - a.x, dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy) <= radius;
  });
  const retained = state.strokes.filter(stroke => !hit(stroke));
  if (retained.length !== state.strokes.length) { state.strokes = retained; state.gesture.changed = true; renderInk(); }
}

async function finishGesture(e) {
  if (state.connector?.drag) {
    const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-node-id]')?.dataset.nodeId;
    if (e.type === 'pointerup' && target) completeConnector(target); else { state.connector = null; draw(); }
  }
  if (!state.gesture) return;
  const g = state.gesture; state.gesture = null; $('selection-marquee')?.remove();
  if (g.kind === 'erase') {
    if (e.type !== 'pointerup') state.strokes = g.original;
    else if (g.changed) { closeEditSession(); state.instructionDirty = true; saveInstructions().then(closeEditSession).catch(saveFailure); }
    renderInk(); layoutControls();
  } else if (e.type === 'pointerup') {
    try { await prepareSwitch(); } catch (error) { saveFailure(error); return; }
    const left = Math.min(g.start.x, g.point.x), right = Math.max(g.start.x, g.point.x), top = Math.min(g.start.y, g.point.y), bottom = Math.max(g.start.y, g.point.y);
    state.selection = g.prior;
    if (right - left > 3 || bottom - top > 3) for (const n of activeNodes()) {
      const p = point(n); if (p.x <= right && p.x + 340 >= left && p.y <= bottom && p.y + 150 >= top) state.selection.add(n.id);
    }
    select([...state.selection].at(-1), true, false, true);
  }
}

export function cancelGesture() {
  state.connector = null;
  if (state.gesture?.kind === 'erase') state.strokes = state.gesture.original;
  state.gesture = null; $('selection-marquee')?.remove();
  if (state.dragging?.ink) state.strokes = state.strokes.filter(s => s !== state.dragging.stroke);
  state.dragging = null; $('canvas').classList.remove('panning');
  if (state.newNode) { state.newNode = false; state.dirty = false; state.selected = null; state.selection.clear(); $('editor').hidden = true; }
  if (state.edgeEditing && !state.graph?.edges.some(e => e.id === state.edgeEditing.id)) { state.edgeEditing = null; state.edgeDirty = false; $('edge-editor').hidden = true; }
  state.tool = 'select'; state.penMode = false; state.spaceTool = null; state.workspace.setTool(state.tool); $('canvas').classList.remove('drawing'); renderInk(); draw(); layoutControls();
}

export function initCanvas() {
  $('canvas').addEventListener('pointermove', e => {
    if (!state.dragging || (state.dragging.pointerId !== undefined && state.dragging.pointerId !== e.pointerId)) return;
    const p = screenPoint(e);
    if (state.dragging.ink) {
      const points = state.dragging.stroke.points, last = points[points.length - 1];
      if (points.length < 2000 && Math.hypot(p.x - last.x, p.y - last.y) >= 3) points.push({ x: Math.round(p.x), y: Math.round(p.y) });
      renderInk(); return;
    }
    if (state.dragging.id) {
      const dx = p.x - state.dragging.start.x, dy = p.y - state.dragging.start.y;
      state.dragging.moved ||= Math.abs(dx) + Math.abs(dy) > 4;
      for (const [id, origin] of Object.entries(state.dragging.origins)) {
        const position = state.dragging.positions[id] = { x: Math.round(origin.x + dx), y: Math.round(origin.y + dy) };
        for (const element of $('nodes').children) if (element.dataset.nodeId === id) element.setAttribute('transform', `translate(${position.x},${position.y})`);
      }
      drawEdges(); drawMinimap();
    }
    else { state.camera.x = state.dragging.camera.x - (e.clientX - state.dragging.clientX) * state.dragging.scaleX; state.camera.y = state.dragging.camera.y - (e.clientY - state.dragging.clientY) * state.dragging.scaleY; view(); }
  });
  $('canvas').addEventListener('pointerup', endDrag);
  $('canvas').addEventListener('pointercancel', endDrag);
  $('canvas').addEventListener('lostpointercapture', endDrag);
  $('canvas').addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); });
  $('canvas').addEventListener('auxclick', e => { if (e.button === 1) e.preventDefault(); });
  $('canvas').addEventListener('pointerdown', e => {
    if (e.button === 0 || e.button === 1) e.preventDefault();
    $('canvas').focus({ preventScroll: true });
    if (e.button === 1 || e.button === 0 && (state.tool === 'hand' || state.spaceTool)) { if (!state.dragging) startPan(e); return; }
    if (layoutLocked() || state.pending && state.tool !== 'select' || state.reviewBusy || e.button !== 0 || !state.graph) return;
    if (state.tool === 'node') { placeNode(screenPoint(e)); return; }
    if (state.penMode) {
      if (state.strokes.length >= 100) { notice('Each instruction supports up to 100 strokes. Send or clear the current drawing first.'); return; }
      if (hasUnsaved()) { notice('Save or discard active forms before drawing.'); return; }
      if (!state.strokes.length) state.captureFlowId = state.activeFlowId;
      const p = screenPoint(e), stroke = { points: [{ x: Math.round(p.x), y: Math.round(p.y) }] };
      state.strokes.push(stroke); state.dragging = { ink: true, stroke, pointerId: e.pointerId }; $('canvas').setPointerCapture(e.pointerId); refreshWorkspace(); return;
    }
    if (state.tool === 'erase') { state.gesture = { kind: 'erase', original: structuredClone(state.strokes), changed: false }; eraseAt(screenPoint(e)); $('canvas').setPointerCapture(e.pointerId); refreshWorkspace(); return; }
    if (state.tool !== 'select' || e.target.closest('.graph-node,.graph-edge')) return;
    const start = screenPoint(e); state.gesture = { kind: 'marquee', start, point: start, prior: e.shiftKey ? new Set(state.selection) : new Set() };
    $('canvas').setPointerCapture(e.pointerId);
    refreshWorkspace();
  });
  $('canvas').addEventListener('pointermove', e => {
    const p = screenPoint(e);
    if (state.connector) {
      state.connector.point = p; state.connector.target = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-node-id]')?.dataset.nodeId;
      renderConnector();
    }
    if (state.gesture?.kind === 'erase') eraseAt(p);
    if (state.gesture?.kind === 'marquee') {
      state.gesture.point = p; $('selection-marquee')?.remove();
      const a = state.gesture.start;
      $('canvas').append(svg('rect', { id: 'selection-marquee', x: Math.min(a.x, p.x), y: Math.min(a.y, p.y), width: Math.abs(p.x - a.x), height: Math.abs(p.y - a.y), fill: '#8aabff22', stroke: '#8aabff', 'stroke-width': 2, 'pointer-events': 'none' }));
    }
  });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) $('canvas').addEventListener(event, finishGesture);
}
