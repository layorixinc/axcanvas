import { boundaryRoles, flowView } from '/shared/flows.js';
import { svg, $ } from '/core/dom.js';
import { state, visibleEdges, activeNodes, currentView, point } from '/core/state.js';
import { shortRelation } from '/shared/layout.js';
import { prepareSwitch } from '/editing/draft.js';
import { openEdge } from '/editing/edge-editor.js';
import { saveFailure, refreshWorkspace } from '/ui/status.js';
import { KIND_NAMES, KIND_COLORS } from '/core/kinds.js';
import { completeConnector, nodePointerDown, beginConnector } from '/canvas/gestures.js';
import { select } from '/editing/node-editor.js';
import { setTool } from '/editing/commands.js';
import { drawMinimap } from '/canvas/minimap.js';
import { tagChips } from '/shared/tags.js';

export function roleText(role) { return role.start && role.end ? 'START + END' : role.start ? 'START' : 'END'; }

export function qualifiedRoles(source, nodeId) { return boundaryRoles(source, nodeId).map(role => `${role.label} · ${roleText(role)}`).join('; '); }

export function appendBadges(group, source, nodeId, flowId) {
  const roles = boundaryRoles(source, nodeId), flow = flowView(source, flowId).flow;
  const role = roles.find(item => item.flowId === flow?.id), others = roles.filter(item => item !== role);
  const title = qualifiedRoles(source, nodeId);
  if (role) {
    group.append(svg('rect', { x: 142, y: 9, width: 145, height: 25, rx: role.start && role.end ? 2 : 8, class: 'flow-badge-outline' }));
    const badge = svg('text', { x: 214, y: 26, class: 'flow-badge', 'data-flow-role': role.start && role.end ? 'both' : role.start ? 'start' : 'end', 'data-flow-id': role.flowId, 'aria-label': `${role.label} · ${roleText(role)}` }, roleText(role));
    badge.append(svg('title', {}, `${role.label} · ${roleText(role)}`)); group.append(badge);
  }
  if (others.length) { const extra = svg('text', { x: 300, y: 26, class: 'flow-extra', 'aria-label': `${others.length} additional roles: ${title}` }, `+${others.length}`); extra.append(svg('title', {}, title)); group.append(extra); }
}

export function appendInstructionBadge(group, nodeId) {
  if (!state.draft?.nodeInstructions[nodeId]) return;
  group.classList.add('has-instruction');
  const badge = svg('g', { class: 'instruction-badge', transform: 'translate(305,122)' });
  badge.append(svg('title', {}, 'Agent instruction'), svg('path', { d: 'M2 0h22a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H10l-7 6v-6H2a2 2 0 0 1-2-2V2a2 2 0 0 1 2-2Z', fill: '#ffca70' }), svg('path', { d: 'M6 6h14M6 11h10', stroke: '#18202c', 'stroke-width': 2 }));
  group.append(badge);
}

export function wrap(text, max = 21) {
  const lines = []; let rest = text;
  while (rest.length && lines.length < 3) { lines.push(rest.slice(0, max)); rest = rest.slice(max); }
  if (rest) lines[2] = lines[2].slice(0, max - 1) + '…'; return lines;
}

function neighbors() {
  const ids = new Set(state.selected ? [state.selected.id] : []);
  if (state.selected) for (const e of visibleEdges()) if (e.source === state.selected.id || e.target === state.selected.id) { ids.add(e.source); ids.add(e.target); }
  return ids;
}

export function drawEdges() {
  $('edges').replaceChildren();
  const ids = new Set(activeNodes().map(n => n.id));
  for (const edge of visibleEdges()) {
    if ((!$('show-retired').checked && edge.status === 'retired') || !ids.has(edge.source) || !ids.has(edge.target)) continue;
    const route = state.dragging?.id ? null : currentView().routes?.[edge.id];
    const focused = state.selected && $('focus-relations').checked && (edge.source === state.selected.id || edge.target === state.selected.id);
    const dimmed = state.selected && $('focus-relations').checked && !focused;
    const group = svg('g', { class: `graph-edge ${route ? 'routed' : ''} ${focused ? 'focused' : ''} ${dimmed ? 'dimmed' : ''}`, 'data-edge-id': edge.id, opacity: edge.status === 'retired' ? .3 : 1 });
    group.append(svg('title', {}, edge.relation));
    let label;
    if (route) {
      for (const section of route.sections) group.append(svg('path', { d: section.map((p, i) => `${i ? 'L' : 'M'}${p.x},${p.y}`).join(' '), class: 'edge-line' }));
      group.append(svg('rect', { x: route.label.x, y: route.label.y, width: route.label.width, height: route.label.height, rx: 5, class: 'edge-label-bg' }));
      label = svg('text', { x: route.label.x + route.label.width / 2, y: route.label.y + route.label.height / 2 + 4, class: 'edge-label' }, route.label.text);
    } else {
      const a = point(state.graph.nodes.find(n => n.id === edge.source)), b = point(state.graph.nodes.find(n => n.id === edge.target));
      const dx = b.x - a.x, dy = b.y - a.y;
      let x1 = a.x + 170, y1 = a.y + 75, x2 = b.x + 170, y2 = b.y + 75;
      if (Math.abs(dx) > Math.abs(dy)) { x1 += Math.sign(dx) * 172; x2 -= Math.sign(dx) * 177; } else { y1 += Math.sign(dy) * 77; y2 -= Math.sign(dy) * 82; }
      const parallel = visibleEdges().filter(e => (e.source === edge.source && e.target === edge.target) || (e.source === edge.target && e.target === edge.source));
      const offset = (parallel.indexOf(edge) - (parallel.length - 1) / 2) * 44;
      const self = edge.source === edge.target, cx = (x1 + x2) / 2 + (Math.abs(dx) <= Math.abs(dy) ? offset : 0), cy = (y1 + y2) / 2 + (Math.abs(dx) > Math.abs(dy) ? offset : 0);
      group.append(svg('path', { d: self ? `M${a.x + 260},${a.y} C${a.x + 420 + offset},${a.y - 110} ${a.x - 80 - offset},${a.y - 110} ${a.x + 80},${a.y}` : `M${x1},${y1} Q${cx},${cy} ${x2},${y2}`, class: 'edge-line' }));
      label = svg('text', { x: self ? a.x + 170 : cx, y: self ? a.y - 75 - Math.abs(offset) / 3 : cy - 10, class: 'edge-label' }, shortRelation(edge.relation));
    }
    group.append(label); $('edges').append(group);
    group.setAttribute('tabindex', '0'); group.setAttribute('role', 'button'); group.setAttribute('aria-label', `Edit relationship: ${edge.relation}`);
    group.addEventListener('click', () => { if (state.tool === 'select' && !state.spaceTool) prepareSwitch().then(() => openEdge(edge.id)).catch(saveFailure); });
    group.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openEdge(edge.id); } });
  }
}

export function draw() {
  if (!state.graph || state.dragging) return;
  $('nodes').replaceChildren(); drawEdges();
  const nodes = activeNodes(), adjacent = neighbors();
  for (const n of nodes) {
    const p = point(n), group = svg('g', { transform: `translate(${p.x},${p.y})`, class: `graph-node ${state.selection.has(n.id) ? 'selected' : ''} ${state.connector?.source === n.id ? 'connect-source' : ''} ${state.changed.has(n.id) ? 'changed' : ''} ${n.status === 'retired' ? 'retired' : ''} ${state.selected && $('focus-relations').checked && !adjacent.has(n.id) ? 'dimmed' : ''}`, 'data-node-id': n.id, tabindex: 0, role: 'button', 'aria-label': `${KIND_NAMES[n.kind]}: ${n.label}` });
    group.append(svg('title', {}, n.label), svg('rect', { class: 'body', width: 340, height: 150 }), svg('line', { x1: 0, y1: 25, x2: 0, y2: 125, class: 'accent-line', stroke: KIND_COLORS[n.kind] }));
    group.append(svg('text', { x: 20, y: 27, class: 'kind', fill: KIND_COLORS[n.kind] }, KIND_NAMES[n.kind].toUpperCase()));
    appendBadges(group, state.graph, n.id, state.activeFlowId);
    group.setAttribute('aria-label', `${KIND_NAMES[n.kind]}: ${n.label}${qualifiedRoles(state.graph, n.id) ? `; ${qualifiedRoles(state.graph, n.id)}` : ''}`);
    wrap(n.label).forEach((line, i) => group.append(svg('text', { x: 20, y: 57 + i * 23, class: 'label' }, line)));
    appendTagChips(group, n);
    group.append(svg('text', { x: 20, y: 144, class: 'status' }, `${n.status === 'confirmed' ? 'Confirmed' : n.status === 'retired' ? 'Retired' : 'Proposed'}  ·  ${n.sources.length} source${n.sources.length === 1 ? '' : 's'}`));
    appendInstructionBadge(group, n.id);
    group.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (state.tool === 'connect') { if (state.connector) completeConnector(n.id); else { state.connector = { source: n.id, point: { x: p.x + 340, y: p.y + 75 } }; renderConnector(); } } else prepareSwitch().then(() => select(n.id, true, e.ctrlKey)).catch(saveFailure); } });
    group.addEventListener('pointerdown', e => nodePointerDown(e, n, group));
    if (state.tool === 'connect' || state.selection.has(n.id)) {
      const handle = svg('circle', { cx: 340, cy: 75, r: 11, fill: '#8aabff', stroke: '#fff', 'stroke-width': 2, class: 'connector-handle', 'data-source-id': n.id, role: 'button', tabindex: 0, 'aria-label': `Connect from ${n.label}` });
      handle.addEventListener('pointerdown', e => { if (e.button !== 0 || state.tool === 'hand' || state.spaceTool) return; e.stopPropagation(); beginConnector(e, n.id); });
      handle.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); setTool('connect').then(() => { state.connector = { source: n.id, point: { x: p.x + 340, y: p.y + 75 } }; renderConnector(); }); } });
      group.append(handle);
    }
    $('nodes').append(group);
  }
  renderInk();
  drawMinimap(nodes);
  renderConnector(); refreshWorkspace();
  $('empty').hidden = nodes.length > 0;
}

export function renderInk() {
  $('ink').replaceChildren();
  for (const stroke of state.strokes) $('ink').append(svg('polyline', { points: stroke.points.map(p => `${p.x},${p.y}`).join(' '), fill: 'none', stroke: '#ffca70', 'stroke-width': 5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
}

export function appendTagChips(group, node) {
  for (const chip of tagChips(node)) {
    const item = svg('g', { class: 'tag-chip', 'aria-label': chip.title });
    item.append(svg('title', {}, chip.title), svg('rect', { x: chip.x, y: 109, width: chip.width, height: 22, rx: 7, fill: chip.color }), svg('text', { x: chip.x + 8, y: 124, fill: '#142033', 'font-size': 12, 'font-weight': 700 }, chip.text));
    group.append(item);
  }
}

export function renderConnector() {
  $('connector-preview')?.remove();
  for (const group of $('nodes').children) {
    const active = group.dataset.nodeId === state.connector?.source || group.dataset.nodeId === state.connector?.target;
    group.classList.toggle('connect-target', group.dataset.nodeId === state.connector?.target);
    const body = group.querySelector('.body');
    if (body) { body.style.stroke = active ? '#70c8ac' : ''; body.style.strokeWidth = active ? '5' : ''; }
  }
  if (!state.connector || !state.graph) return;
  const source = state.graph.nodes.find(n => n.id === state.connector.source); if (!source) return;
  const p = point(source), end = state.connector.point;
  $('edges').append(svg('path', { id: 'connector-preview', d: `M${p.x + 340},${p.y + 75} L${end.x},${end.y}`, fill: 'none', stroke: '#70c8ac', 'stroke-width': 4, 'stroke-dasharray': '9 6', 'pointer-events': 'none' }));
}
