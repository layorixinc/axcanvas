import { activeNodes, point, state, currentView } from '/core/state.js';
import { $ } from '/core/dom.js';
import { updateMinimapView } from '/canvas/minimap.js';
import { refreshWorkspace } from '/ui/status.js';
import { regionBounds } from '/shared/regions.js';
import { draw } from '/canvas/render.js';

export function geometryBounds(nodes = activeNodes()) {
  if (!nodes.length) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const include = (x, y) => { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); };
  for (const n of nodes) { const p = point(n); include(p.x, p.y); include(p.x + 340, p.y + 150); }
  if (!state.dragging?.id) for (const route of Object.values(currentView().routes ?? {})) {
    for (const section of route.sections) for (const p of section) include(p.x, p.y);
    include(route.label.x, route.label.y); include(route.label.x + route.label.width, route.label.y + route.label.height);
  }
  return { minX, minY, maxX, maxY };
}

export function view() { $('canvas').setAttribute('viewBox', `${state.camera.x} ${state.camera.y} ${state.camera.w} ${state.camera.h}`); updateMinimapView(); refreshWorkspace(); }

export function fit() { const bounds = geometryBounds(); if (bounds) fitBounds(bounds); }

export function fitRegion(layout) { const b = regionBounds(layout); fitBounds({ minX: b.left, minY: b.top, maxX: b.right, maxY: b.bottom }); }

export function fitBounds({ minX, minY, maxX, maxY }) {
  const width = Math.max(900, maxX - minX + 140), height = Math.max(600, maxY - minY + 140);
  const ratio = $('canvas').clientWidth / Math.max(1, $('canvas').clientHeight);
  const w = Math.max(width, height * ratio), h = Math.max(height, width / ratio);
  state.camera = { x: (minX + maxX - w) / 2, y: (minY + maxY - h) / 2, w, h }; view();
}

export function canCenterSelection() {
  return !!(state.graph && state.selection.size && !state.layoutJob && !state.layoutSaving && !state.reviewBusy && !state.dragging && !state.gesture && !state.connector && !state.minimapDrag &&
    !document.querySelector('dialog[open]') && $('canvas').clientWidth > 0 && $('canvas').clientHeight > 0 &&
    activeNodes().some(node => state.selection.has(node.id)));
}

export async function centerSelection() {
  if (!canCenterSelection()) return;
  if (state.workspace.revealCanvas()) await new Promise(requestAnimationFrame);
  if (!canCenterSelection()) return;
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const node of activeNodes()) if (state.selection.has(node.id)) {
    const p = point(node);
    left = Math.min(left, p.x); top = Math.min(top, p.y);
    right = Math.max(right, p.x + 340); bottom = Math.max(bottom, p.y + 150);
  }
  const canvas = $('canvas'), frame = canvas.getBoundingClientRect(), tools = $('toolbox').getBoundingClientRect();
  let usableLeft = frame.left, usableTop = frame.top;
  if ($('toolbox').getAttribute('aria-orientation') === 'horizontal') usableTop = Math.max(usableTop, tools.bottom + 8);
  else usableLeft = Math.max(usableLeft, tools.right + 8);
  if (usableLeft >= frame.right || usableTop >= frame.bottom) return;
  const matrix = canvas.getScreenCTM(); if (!matrix) return;
  const center = new DOMPoint((left + right) / 2, (top + bottom) / 2).matrixTransform(matrix);
  const dx = center.x - (usableLeft + frame.right) / 2, dy = center.y - (usableTop + frame.bottom) / 2, inverse = matrix.inverse();
  state.camera.x += inverse.a * dx + inverse.c * dy;
  state.camera.y += inverse.b * dx + inverse.d * dy;
  view();
}

export function screenPoint(e) { const p = $('canvas').createSVGPoint(); p.x = e.clientX; p.y = e.clientY; return p.matrixTransform($('canvas').getScreenCTM().inverse()); }

export function zoom(factor) { const w = Math.min(20000, Math.max(350, state.camera.w * factor)), ratio = w / state.camera.w; state.camera.x += (state.camera.w - w) / 2; state.camera.y += (state.camera.h - state.camera.h * ratio) / 2; state.camera.w = w; state.camera.h *= ratio; view(); }

export function initCamera() {
  $('canvas').addEventListener('wheel', e => { e.preventDefault(); zoom(e.deltaY > 0 ? 1.1 : .9); }, { passive: false });
  $('fit').onclick = fit;
  $('zoom-in').onclick = () => zoom(.8);
  $('zoom-out').onclick = () => zoom(1.25);
  $('show-retired').onchange = draw;
}
