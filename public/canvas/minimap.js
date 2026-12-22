import { activeNodes, state, point, visibleEdges, currentView } from '/core/state.js';
import { geometryBounds, view, fit } from '/canvas/camera.js';
import { $, svg } from '/core/dom.js';
import { KIND_COLORS } from '/core/kinds.js';
import { boundaryRoles } from '/shared/flows.js';
import { roleText } from '/canvas/render.js';
import { refreshWorkspace } from '/ui/status.js';

export function drawMinimap(nodes = activeNodes()) {
  state.minimapBounds = geometryBounds(nodes);
  $('minimap-panel').hidden = !state.minimapBounds;
  $('minimap-nodes').replaceChildren(); $('minimap-edges').replaceChildren();
  if (!state.minimapBounds) return;
  const positions = new Map(nodes.map(n => [n.id, point(n)]));
  for (const edge of visibleEdges()) {
    const a = positions.get(edge.source), b = positions.get(edge.target);
    if (!a || !b || (!$('show-retired').checked && edge.status === 'retired')) continue;
    const route = state.dragging?.id ? null : currentView().routes?.[edge.id];
    const d = route ? route.sections.map(section => `M ${section.map(p => `${p.x} ${p.y}`).join(' L ')}`).join(' ') : `M ${a.x + 170} ${a.y + 75} L ${b.x + 170} ${b.y + 75}`;
    $('minimap-edges').append(svg('path', { d }));
  }
  for (const n of nodes) {
    const p = positions.get(n.id);
    $('minimap-nodes').append(svg('rect', { x: p.x, y: p.y, width: 340, height: 150, rx: 20, fill: KIND_COLORS[n.kind], class: `${state.selected?.id === n.id ? 'selected' : ''} ${state.draft?.nodeInstructions[n.id] ? 'has-instruction' : ''}`, 'data-minimap-node': n.id }));
    const role = boundaryRoles(state.graph, n.id).find(item => item.flowId === currentView().flow?.id);
    if (role) { const mark = svg('text', { x: p.x + 170, y: p.y + 95, class: 'minimap-role', 'aria-label': `${role.label} · ${roleText(role)}` }, roleText(role)); mark.append(svg('title', {}, `${role.label} · ${roleText(role)}`)); $('minimap-nodes').append(mark); }
  }
  updateMinimapView();
}

export function updateMinimapView() {
  if (!state.minimapBounds) return;
  const canvas = $('canvas'), matrix = canvas.getScreenCTM(); if (!matrix) return;
  const box = canvas.getBoundingClientRect(), inverse = matrix.inverse();
  const a = new DOMPoint(box.left, box.top).matrixTransform(inverse), b = new DOMPoint(box.right, box.bottom).matrixTransform(inverse);
  const viewport = { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y };
  const x = Math.min(state.minimapBounds.minX, viewport.x) - 40, y = Math.min(state.minimapBounds.minY, viewport.y) - 40;
  state.minimapFrame = state.minimapDrag?.frame ?? { x, y, w: Math.max(state.minimapBounds.maxX, b.x) + 40 - x, h: Math.max(state.minimapBounds.maxY, b.y) + 40 - y };
  const f = state.minimapFrame; $('minimap').setAttribute('viewBox', `${f.x} ${f.y} ${f.w} ${f.h}`);
  for (const [name, value] of Object.entries({ x: viewport.x, y: viewport.y, width: viewport.w, height: viewport.h })) $('minimap-viewport').setAttribute(name, value);
}

function endMinimapDrag(e) {
  const d = state.minimapDrag; if (!d || d.pointerId !== e.pointerId) return;
  state.minimapDrag = null;
  if (e.type === 'pointerup' && !d.moved) { state.camera.x = d.start.x - state.camera.w / 2; state.camera.y = d.start.y - state.camera.h / 2; }
  if ($('minimap').hasPointerCapture(e.pointerId)) $('minimap').releasePointerCapture(e.pointerId);
  view();
}

export function initMinimap() {
  $('minimap').addEventListener('pointerdown', e => {
    if (e.button !== 0 || state.dragging || state.minimapDrag || !state.minimapFrame) return;
    e.preventDefault(); $('minimap').focus();
    const inverse = $('minimap').getScreenCTM().inverse(), p = new DOMPoint(e.clientX, e.clientY).matrixTransform(inverse);
    const inside = e.target === $('minimap-viewport');
    state.minimapDrag = { pointerId: e.pointerId, inverse, frame: { ...state.minimapFrame }, start: p, clientX: e.clientX, clientY: e.clientY, offsetX: inside ? p.x - state.camera.x : state.camera.w / 2, offsetY: inside ? p.y - state.camera.y : state.camera.h / 2, moved: false };
    $('minimap').setPointerCapture(e.pointerId);
    if (!inside) { state.camera.x = p.x - state.camera.w / 2; state.camera.y = p.y - state.camera.h / 2; view(); }
  });
  $('minimap').addEventListener('pointermove', e => {
    const d = state.minimapDrag; if (!d || d.pointerId !== e.pointerId) return;
    d.moved ||= Math.hypot(e.clientX - d.clientX, e.clientY - d.clientY) > 2;
    if (!d.moved) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(d.inverse);
    state.camera.x = p.x - d.offsetX; state.camera.y = p.y - d.offsetY; view();
  });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) $('minimap').addEventListener(event, endMinimapDrag);
  $('minimap').addEventListener('keydown', e => {
    const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (e.key === 'Home') { e.preventDefault(); fit(); }
    else if (delta) { e.preventDefault(); state.camera.x += delta[0] * state.camera.w / 10; state.camera.y += delta[1] * state.camera.h / 10; view(); }
  });
  $('minimap-toggle').onclick = () => {
    const collapsed = !$('minimap').hasAttribute('hidden');
    $('minimap').toggleAttribute('hidden', collapsed);
    $('minimap-toggle').setAttribute('aria-expanded', String(!collapsed));
    $('minimap-toggle').textContent = collapsed ? 'Expand' : 'Collapse';
  };
  if (matchMedia('(max-width: 850px)').matches) { $('minimap').setAttribute('hidden', ''); $('minimap-toggle').setAttribute('aria-expanded', 'false'); $('minimap-toggle').textContent = 'Expand'; }
  new ResizeObserver(() => { updateMinimapView(); refreshWorkspace(); }).observe($('canvas'));
}
