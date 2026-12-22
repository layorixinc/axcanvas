import { state, layoutLocked } from '/core/state.js';
import { checkCanonical } from '/review/review.js';
import { api } from '/core/api.js';
import { newId, notice, $ } from '/core/dom.js';
import { closeEditSession, acceptDraft, prepareSwitch } from '/editing/draft.js';
import { select } from '/editing/node-editor.js';
import { fit } from '/canvas/camera.js';
import { layoutControls, saveFailure, refreshWorkspace } from '/ui/status.js';

export async function loadGraph(id) {
  if (state.pending) { await state.mutationTail; if (state.pending) return; }
  const ticket = ++state.loading, isNew = state.graph?.sessionId !== id;
  if (!isNew && state.draft) { await checkCanonical(); return; }
  const latest = await api('graph_read', {}, id);
  let draftId;
  try { draftId = localStorage.getItem(`axcanvas-draft:${id}`); } catch { /* Storage can be unavailable. */ }
  draftId ||= newId();
  let opened = await api('draft_open', { draftId }, id);
  if (opened.state !== 'editing') { draftId = newId(); opened = await api('draft_open', { draftId }, id); }
  if (ticket !== state.loading) return;
  try { localStorage.setItem(`axcanvas-draft:${id}`, draftId); } catch { notice('Browser storage is unavailable; this draft cannot be automatically restored after reload.'); }
  closeEditSession(); state.selection.clear(); state.connector = null; state.saveError = ''; state.selected = null; state.newNode = false; state.dirty = false; state.edgeDirty = false; state.edgeEditing = null; state.instructionDirty = false;
  state.tool = 'select'; state.penMode = false; state.spaceTool = null; state.gesture = null; state.dragging = null; state.workspace.setTool(state.tool);
  state.activeFlowId = opened.strokes.length ? opened.captureFlowId ?? null : null; state.captureFlowId = opened.captureFlowId ?? null; state.flowDirty = false; state.flowEditing = null;
  $('editor').hidden = true; $('edge-editor').hidden = true; $('hint').hidden = false;
  acceptDraft(opened, true);
  select(null, true);
  state.draftConflict = latest.revision !== opened.baseRevision || latest.layoutRevision !== opened.baseLayoutRevision;
  location.hash = id; remember(id, latest.title); renderSessions(); $('sessions').value = id;
  $('title').textContent = latest.title; $('subtitle').textContent = `Session ${id}`;
  $('turn-detail').textContent = 'Only reviewed submissions notify a connected watcher. Connection does not prove agent execution.';
  connectEvents(id); fit(); layoutControls(); await loadFeedback(); await watcherStatus();
}

export async function refresh(id) {
  const target = id ?? state.graph?.sessionId ?? decodeURIComponent(location.hash.slice(1));
  renderSessions();
  if (target) await loadGraph(target);
}

export async function loadHistory() {
  const { history: list } = await api('graph_history'); $('history').replaceChildren();
  for (const item of list.slice(-12).reverse()) { const li = document.createElement('li'); li.textContent = `rev ${item.revision} · ${item.actor} · ${item.changedNodeIds.length} nodes · ${new Date(item.at).toLocaleTimeString('en-US')}`; $('history').append(li); }
}

function remember(id, title) {
  const list = visited().filter(item => item.id !== id); list.unshift({ id, title });
  try { localStorage.setItem('axcanvas-recent', JSON.stringify(list.slice(0, 30))); } catch { /* Optional local history; the session URL still works. */ }
}

function visited() {
  try { const items = JSON.parse(localStorage.getItem('axcanvas-recent') ?? '[]'); return Array.isArray(items) ? items.filter(item => item && typeof item.id === 'string' && typeof item.title === 'string') : []; }
  catch { return []; }
}

export function renderSessions() {
  const list = visited(); $('sessions').replaceChildren();
  const placeholder = document.createElement('option'); placeholder.value = ''; placeholder.textContent = 'Recent sessions'; $('sessions').append(placeholder);
  for (const item of list) { const option = document.createElement('option'); option.value = item.id; option.textContent = item.title; $('sessions').append(option); }
}

export function connectEvents(sessionId) {
  state.events?.close(); state.events = new EventSource(`/api/events?sessionId=${encodeURIComponent(sessionId)}`);
  state.events.onopen = () => { $('connection').textContent = 'Server connected'; $('connection').className = 'connection'; refreshWorkspace(); };
  state.events.onerror = () => { $('connection').textContent = 'Server disconnected · reconnecting'; $('connection').className = 'connection offline'; refreshWorkspace(); };
  state.events.onmessage = async () => {
    try { await checkCanonical(); if (state.graph?.sessionId === sessionId) await loadFeedback(); }
    catch (error) { notice(error.message); }
  };
}

export async function loadFeedback() {
  const sessionId = state.graph?.sessionId; if (!sessionId) return;
  const result = await api('feedback_read', { status: 'all' }, sessionId);
  if (state.graph?.sessionId !== sessionId) return;
  $('feedback-list').replaceChildren();
  const status = { pending: 'Pending', applied: 'Applied', needs_clarification: 'Needs clarification', rejected: 'Rejected' };
  state.deliveryState = result.feedback.length ? status[result.feedback.at(-1).status] ?? 'Unknown response' : '';
  refreshWorkspace();
  for (const item of result.feedback.slice(-5).reverse()) {
    const li = document.createElement('li'); li.dataset.feedbackId = item.id;
    const summary = document.createElement('strong'); summary.textContent = `${status[item.status]} · ${item.strokes.length} strokes`;
    const note = document.createElement('p'); note.textContent = item.note || 'Drawing instruction';
    const link = document.createElement('a'); link.href = item.imageUrl; link.target = '_blank'; link.rel = 'noopener'; link.textContent = 'Submitted drawing';
    li.append(summary, note, link); if (item.resolution) { const resolution = document.createElement('p'); resolution.textContent = item.resolution; li.append(resolution); }
    $('feedback-list').append(li);
  }
}

export async function watcherStatus() {
  if (!state.graph) return;
  const id = state.graph.sessionId;
  try {
    const response = await fetch(`/api/submissions/status?sessionId=${encodeURIComponent(id)}`);
    if (!response.ok) throw new Error('Status unavailable');
    const status = await response.json();
    if (state.graph?.sessionId === id) $('watcher-status').textContent = status.connected ? 'Watcher connected' : 'No watcher';
  } catch { $('watcher-status').textContent = 'Watcher status unavailable'; }
  refreshWorkspace();
}

export function initSession() {
  $('sessions').onchange = async () => {
    const id = $('sessions').value; $('sessions').value = state.graph?.sessionId ?? '';
    try { await prepareSwitch(); if (layoutLocked()) throw new Error('Finish the layout before changing sessions.'); await loadGraph(id); } catch (error) { saveFailure(error); }
  };
  $('history-toggle').onclick = async () => { $('history').hidden = !$('history').hidden; $('history-toggle').setAttribute('aria-expanded', String(!$('history').hidden)); $('history-toggle').textContent = $('history').hidden ? 'Show history' : 'Collapse'; if (!$('history').hidden && state.graph) try { await loadHistory(); } catch (e) { notice(e.message); } };
  $('open-session').onclick = async () => {
    const id = $('session-id').value.trim() || newId();
    try { await prepareSwitch(); if (layoutLocked()) throw new Error('Finish the layout before changing sessions.'); await api('session_open', { title: `Canvas ${id}` }, id); await refresh(id); $('session-id').value = ''; }
    catch (error) { saveFailure(error); }
  };
  window.addEventListener('hashchange', async () => {
    const id = decodeURIComponent(location.hash.slice(1));
    if (!id || id === state.graph?.sessionId) return;
    try { await prepareSwitch(); if (layoutLocked()) throw new Error('Finish the layout before changing sessions.'); await loadGraph(id); }
    catch (error) { location.hash = state.graph?.sessionId ?? ''; saveFailure(error); }
  });
}
