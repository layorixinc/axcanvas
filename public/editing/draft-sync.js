import { state } from '/core/state.js';
import { api } from '/core/api.js';
import { notice } from '/core/dom.js';
import { acceptDraft } from '/editing/draft.js';
import { loadGraph } from '/session/session.js';

// Tabs of one browser share the session draft (its ID is in localStorage); keep them on the latest saved version.
// Contract: docs/REVIEW-WORKFLOW.md#several-tabs-on-one-draft-2026-12-22
let channel = null;

/** Tell other tabs that this draft was saved, submitted or discarded. */
export function announceDraft(sessionId, draftId) {
  channel?.postMessage({ sessionId, draftId });
}

/** The draft is no longer editable (submitted or discarded elsewhere): open the browser's current draft for this session. */
export function reopenCurrentDraft(draftState) {
  const sessionId = state.graph?.sessionId;
  if (!sessionId) return;
  state.mutationTail.then(async () => {
    state.draft = null; state.draftConflict = false; state.layoutUndo = null;
    await loadGraph(sessionId);
    notice(`This draft was ${draftState} in another tab. Opened the current draft.`);
  }).catch(error => notice(error.message));
}

/** Read the shared draft behind pending mutations and accept a newer saved version; dirty forms are kept by acceptDraft. */
export function syncDraft() {
  if (!state.draft || !state.graph) return;
  const draftId = state.draft.id, sessionId = state.graph.sessionId;
  state.mutationTail = state.mutationTail.then(async () => {
    if (state.draft?.id !== draftId) return;
    const current = await api('draft_read', { draftId }, sessionId);
    if (state.draft?.id !== draftId) return;
    if (current.state !== 'editing') { reopenCurrentDraft(current.state); return; }
    if (current.version !== state.draft.version) acceptDraft(current, false, { remote: true });
  }).catch(error => notice(error.message));
}

export function initDraftSync() {
  if (typeof BroadcastChannel === 'function') {
    channel = new BroadcastChannel('axcanvas-drafts');
    channel.onmessage = ({ data }) => { if (data?.sessionId === state.graph?.sessionId && data?.draftId === state.draft?.id) syncDraft(); };
  }
  // Fallback for missed messages: re-check when the tab becomes visible again.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncDraft(); });
}
