import { state, layoutLocked, hasUnsaved } from '/core/state.js';
import { flowView } from '/shared/flows.js';
import { $, svg, notice } from '/core/dom.js';
import { shortRelation } from '/shared/layout.js';
import { qualifiedRoles, appendBadges, appendInstructionBadge, wrap, appendTagChips } from '/canvas/render.js';
import { KIND_COLORS, KIND_NAMES } from '/core/kinds.js';
import { layoutControls } from '/ui/status.js';
import { flushForms, closeEditSession, resetDraft, acceptDraft, mutateDraft, changeDraft } from '/editing/draft.js';
import { api } from '/core/api.js';
import { cancelLayout } from '/layout/runner.js';
import { watcherStatus } from '/session/session.js';
import { announceDraft } from '/editing/draft-sync.js';

export function drawReviewSnapshot() {
  const source = state.draft.graph, flowId = state.draft.captureFlowId ?? null, captured = flowView(source, flowId), canvas = $('review-canvas');
  canvas.replaceChildren(); canvas.hidden = false; $('review-snapshot').before(canvas);
  canvas.setAttribute('aria-label', `${captured.flow?.label ?? 'Whole graph'} · captured drawing and boundary roles`);
  const positions = Object.fromEntries(captured.nodes.map((node, i) => [node.id, captured.positions[node.id] ?? { x: 90 + (i % 3) * 440, y: 100 + Math.floor(i / 3) * 235 }]));
  const points = [];
  for (const edge of captured.edges) {
    const route = captured.routes[edge.id], a = positions[edge.source], b = positions[edge.target];
    const group = svg('g', { class: 'review-edge' });
    if (route) {
      for (const section of route.sections) { points.push(...section); group.append(svg('path', { d: section.map((p, i) => `${i ? 'L' : 'M'}${p.x},${p.y}`).join(' '), class: 'edge-line' })); }
      points.push(route.label, { x: route.label.x + route.label.width, y: route.label.y + route.label.height });
      group.append(svg('rect', { ...route.label, rx: 5, class: 'edge-label-bg' }), svg('text', { x: route.label.x + route.label.width / 2, y: route.label.y + route.label.height / 2 + 4, class: 'edge-label' }, route.label.text));
    } else {
      const dx = b.x - a.x, dy = b.y - a.y; let x1 = a.x + 170, y1 = a.y + 75, x2 = b.x + 170, y2 = b.y + 75;
      if (Math.abs(dx) > Math.abs(dy)) { x1 += Math.sign(dx) * 172; x2 -= Math.sign(dx) * 177; } else { y1 += Math.sign(dy) * 77; y2 -= Math.sign(dy) * 82; }
      const parallel = captured.edges.filter(item => item.source === edge.source && item.target === edge.target || item.source === edge.target && item.target === edge.source), offset = (parallel.indexOf(edge) - (parallel.length - 1) / 2) * 44;
      const self = edge.source === edge.target, cx = (x1 + x2) / 2 + (Math.abs(dx) <= Math.abs(dy) ? offset : 0), cy = (y1 + y2) / 2 + (Math.abs(dx) > Math.abs(dy) ? offset : 0);
      group.append(svg('path', { d: self ? `M${a.x + 260},${a.y} C${a.x + 420 + offset},${a.y - 110} ${a.x - 80 - offset},${a.y - 110} ${a.x + 80},${a.y}` : `M${x1},${y1} Q${cx},${cy} ${x2},${y2}`, class: 'edge-line' }), svg('text', { x: self ? a.x + 170 : cx, y: self ? a.y - 75 - Math.abs(offset) / 3 : cy - 10, class: 'edge-label' }, shortRelation(edge.relation)));
      points.push({ x: self ? a.x - 80 - Math.abs(offset) : cx, y: self ? a.y - 110 - Math.abs(offset) : cy }, { x: self ? a.x + 420 + Math.abs(offset) : cx, y: cy });
    }
    canvas.append(group);
  }
  for (const node of captured.nodes) {
    const p = positions[node.id], group = svg('g', { transform: `translate(${p.x},${p.y})`, class: 'review-node', 'data-review-node-id': node.id, 'aria-label': `${node.label}; ${qualifiedRoles(source, node.id)}` });
    points.push(p, { x: p.x + 340, y: p.y + 150 });
    group.append(svg('rect', { class: 'body', width: 340, height: 150 }), svg('text', { x: 20, y: 27, class: 'kind', fill: KIND_COLORS[node.kind] }, KIND_NAMES[node.kind].toUpperCase()));
    appendBadges(group, source, node.id, flowId);
    wrap(node.label).forEach((line, i) => group.append(svg('text', { x: 20, y: 57 + i * 23, class: 'label' }, line)));
    appendTagChips(group, node);
    appendInstructionBadge(group, node.id);
    group.append(svg('text', { x: 20, y: 144, class: 'status' }, `${node.status === 'confirmed' ? 'Confirmed' : 'Proposed'} · ${node.sources.length} sources`)); canvas.append(group);
  }
  for (const stroke of state.draft.strokes) { points.push(...stroke.points); canvas.append(svg('polyline', { points: stroke.points.map(p => `${p.x},${p.y}`).join(' '), fill: 'none', stroke: '#ffca70', 'stroke-width': 5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })); }
  let minX = 0, minY = 0, maxX = 400, maxY = 250;
  for (const p of points) { minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y); }
  canvas.setAttribute('viewBox', `${minX - 40} ${minY - 40} ${maxX - minX + 80} ${maxY - minY + 80}`);
}

export async function openReview() {
  if (!state.draft || layoutLocked() || state.dragging) return;
  state.reviewBusy = true; layoutControls();
  try {
    await flushForms();
    closeEditSession();
    const result = await api('draft_review', { draftId: state.draft.id, baseDraftVersion: state.draft.version });
    state.review = result; state.draftConflict = !!result.conflict;
    $('review-summary').textContent = `Draft version ${result.version} · ${result.changes.length} changes${result.conflict ? ' · Canonical conflict: back to editing and inspect latest.' : ''}${!result.canSubmit && !result.conflict ? ' · Nothing meaningful to submit.' : ''}`;
    $('review-keep-retired-instructions').checked = false;
    $('review-instruction-warnings').hidden = !result.instructionWarnings.length;
    $('review-instruction-warning-list').replaceChildren();
    for (const warning of result.instructionWarnings) {
      const item = document.createElement('li'), label = document.createElement('span'), button = document.createElement('button');
      const node = state.graph.nodes.find(node => node.id === warning.nodeId);
      label.textContent = `${node?.label ?? 'Removed node'} · ${warning.reason === 'retired' ? 'Retired' : 'Removed'} node · will be flagged in review`;
      button.dataset.removeInstruction = warning.nodeId; button.textContent = 'Remove instruction';
      button.onclick = async () => {
        button.disabled = true;
        try { await changeDraft({ type: 'node_instruction', nodeId: warning.nodeId, note: '' }); await openReview(); }
        catch (error) { notice(error.message); button.disabled = false; }
      };
      item.append(label, button); $('review-instruction-warning-list').append(item);
    }
    $('review-changes').replaceChildren();
    for (const change of result.changes) {
      const section = document.createElement('section'), heading = document.createElement('h3'), before = document.createElement('pre'), after = document.createElement('pre');
      section.dataset.entity = change.entity; section.dataset.changeId = change.id;
      heading.textContent = `${change.entity} · ${change.id} · ${change.change}`;
      before.textContent = `Before:\n${JSON.stringify(change.before, null, 2)}`; after.textContent = `After:\n${JSON.stringify(change.after, null, 2)}`;
      section.append(heading, before, after); $('review-changes').append(section);
    }
    $('review-snapshot').textContent = JSON.stringify({ graph: state.draft.graph, note: state.draft.note, nodeInstructions: state.draft.nodeInstructions, strokes: state.draft.strokes, nodeIds: state.draft.nodeIds, captureFlowId: state.draft.captureFlowId ?? null }, null, 2);
    drawReviewSnapshot();
    if (!$('review-dialog').open) $('review-dialog').showModal();
  } catch (error) { notice(error.message); }
  finally { state.reviewBusy = false; layoutControls(); }
}

export async function checkCanonical() {
  if (!state.draft) return;
  const id = state.draft.id, latest = await api('graph_read');
  if (state.draft?.id !== id) return;
  state.draftConflict = latest.revision !== state.draft.baseRevision || latest.layoutRevision !== state.draft.baseLayoutRevision;
  if (state.draftConflict) {
    state.review = null;
    if (state.layoutJob) cancelLayout();
    $('edit-warning').hidden = false;
    notice('The canonical graph changed. Your draft and active input are preserved. Stale layout calculations cannot be saved. Inspect latest before submitting.');
  }
  layoutControls(); await watcherStatus();
}

export function initReview() {
  $('send-feedback').onclick = openReview;
  $('review-keep-retired-instructions').onchange = layoutControls;
  $('review-back').onclick = () => { $('review-dialog').close(); state.review = null; layoutControls(); };
  $('review-dialog').addEventListener('cancel', () => { state.review = null; });
  $('review-submit').onclick = async () => {
    if (!state.review?.canSubmit || state.review.version !== state.draft.version || state.pending || state.reviewBusy || hasUnsaved() || state.review.instructionWarnings.length && !$('review-keep-retired-instructions').checked) return;
    state.reviewBusy = true; const approved = state.review; layoutControls();
    try {
      const submitted = state.draft.id, sessionId = state.graph.sessionId;
      await api('draft_submit', { draftId: submitted, baseDraftVersion: approved.version, reviewToken: approved.token });
      $('review-dialog').close(); await resetDraft(); announceDraft(sessionId, submitted); notice('Reviewed changes submitted to agent. Delivery does not prove processing.');
    } catch (error) { state.review = null; $('review-summary').textContent = `Submission failed; draft preserved. ${error.message}`; }
    finally { state.reviewBusy = false; layoutControls(); }
  };
  $('inspect-latest').onclick = async () => {
    state.reviewBusy = true; layoutControls();
    try {
      await state.mutationTail;
      // Explicit inspection refreshes the shared draft version but never replaces active form input.
      const current = await api('draft_read', { draftId: state.draft.id });
      if (current.state !== 'editing') throw new Error(`This draft was ${current.state} in another tab. Reopen the page to start a new draft.`);
      acceptDraft(current);
      state.inspectedLatest = await api('graph_read');
      $('rebase-snapshot').textContent = JSON.stringify({ latest: state.inspectedLatest, draft: current }, null, 2);
      $('rebase-conflicts').textContent = 'Latest graph inspected. Active form input is preserved; save it before merging.';
      $('rebase-draft').disabled = true; $('rebase-latest').disabled = true;
      $('rebase-dialog').showModal();
    } catch (error) { notice(error.message); }
    finally { state.reviewBusy = false; layoutControls(); }
  };
  for (const [button, resolution] of [['rebase-merge', 'fail'], ['rebase-draft', 'draft'], ['rebase-latest', 'latest']]) $(button).onclick = async () => {
    if (hasUnsaved()) { $('rebase-conflicts').textContent = 'Back to editing: save or explicitly discard active form input, then inspect latest again.'; return; }
    for (const id of ['rebase-merge', 'rebase-draft', 'rebase-latest', 'rebase-back']) $(id).disabled = true;
    try {
      await mutateDraft('draft_rebase', { baseRevision: state.inspectedLatest.revision, baseLayoutRevision: state.inspectedLatest.layoutRevision, resolution });
      state.draftConflict = false; $('rebase-dialog').close(); notice('Draft rebased. Review the complete changes before submitting.');
    } catch (error) {
      $('rebase-conflicts').textContent = `${error.message}\n${JSON.stringify(error.payload?.error ?? {}, null, 2)}`;
      $('rebase-draft').disabled = false; $('rebase-latest').disabled = false;
    } finally { $('rebase-merge').disabled = false; $('rebase-back').disabled = false; layoutControls(); }
  };
  $('rebase-back').onclick = () => $('rebase-dialog').close();
}
