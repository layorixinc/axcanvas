import { state, layoutLocked, hasDraft } from '/core/state.js';
import { layoutTargetIds, selectedRegion, placeRegion } from '/shared/regions.js';
import { flowView } from '/shared/flows.js';
import { draw } from '/canvas/render.js';
import { layoutControls } from '/ui/status.js';
import { notice, newId, $ } from '/core/dom.js';
import { shortRelation, buildLayoutGraph, extractLayout } from '/shared/layout.js';
import { changeDraft, mutateDraft } from '/editing/draft.js';
import { fitRegion, fit, view } from '/canvas/camera.js';

export function canLayoutRegion() {
  return !!(state.graph && !state.draftConflict && !layoutLocked() && !state.pending && !hasDraft() && !state.reviewBusy && !state.dragging && !state.gesture && !state.connector && !document.querySelector('dialog[open]'));
}

export function regionCount(mode) { return state.graph ? layoutTargetIds(flowView(state.graph, state.activeFlowId), state.selection, mode).length : 0; }

export function cancelLayout(reason = '') {
  if (!state.layoutJob || state.layoutSaving) return;
  const job = state.layoutJob; state.layoutJob = null; job.reject(new Error('Layout cancelled')); stopElk(job); clearTimeout(job.timer);
  draw(); layoutControls(); if (reason) notice(reason);
}

export async function runLayout(mode = 'scope') {
  if (!state.graph || layoutLocked() || state.pending || hasDraft() || state.reviewBusy || state.draftConflict) return;
  if (mode !== 'scope' && (!canLayoutRegion() || !regionCount(mode))) { notice(mode === 'tags' ? 'Select active nodes with tags and finish forms, drawings or gestures before laying out tag matches.' : 'Select active nodes and finish forms, drawings or gestures before laying out their connected components.'); return; }
  const cancelled = Promise.withResolvers();
  const job = { id: newId(), sessionId: state.graph.sessionId, draftId: state.draft.id, version: state.draft.version, flowId: state.activeFlowId, baseRevision: state.graph.revision, baseLayoutRevision: state.graph.layoutRevision, snapshot: structuredClone(state.graph), mode, selectedIds: mode !== 'scope' ? [...state.selection] : null, direction: $('layout-direction').value, elk: null, reject: cancelled.reject, timer: null };
  let saving = false;
  state.layoutJob = job; layoutControls();
  job.timer = setTimeout(() => job.reject(new Error('Layout exceeded 30 seconds. The existing layout is preserved.')), 30000);
  try {
    await Promise.race([document.fonts.ready, cancelled.promise]);
    if (state.layoutJob !== job) return;
    const region = job.mode !== 'scope' ? selectedRegion(job.snapshot, job.flowId, job.selectedIds, job.mode) : null;
    const inputGraph = region?.graph ?? job.snapshot, inputFlowId = region ? null : job.flowId;
    const measure = document.createElement('canvas').getContext('2d');
    if (!measure || typeof window.ELK !== 'function') throw new Error('The layout engine or font measurement is unavailable.');
    measure.font = `13px ${getComputedStyle(document.body).fontFamily}`;
    const labels = Object.fromEntries(flowView(inputGraph, inputFlowId).edges.map(e => { const text = shortRelation(e.relation); return [e.id, { text, width: Math.ceil(measure.measureText(text).width) + 20, height: 28 }]; }));
    const input = buildLayoutGraph(inputGraph, job.direction, labels, inputFlowId);
    const workerFailed = Promise.withResolvers(); workerFailed.promise.catch(() => {}); // observed only while racing the Worker
    let output;
    try {
      job.elk = new window.ELK({
        workerUrl: '/vendor/elk-worker.js', algorithms: ['layered'],
        workerFactory: url => {
          const worker = new Worker(url);
          worker.addEventListener('error', event => { event.preventDefault(); workerFailed.reject(new Error(event.message || 'Could not load the layout Worker.')); });
          worker.addEventListener('messageerror', () => workerFailed.reject(new Error('Could not read the layout Worker response.')));
          return worker;
        }
      });
      output = await Promise.race([job.elk.layout(input), workerFailed.promise, cancelled.promise]);
    } catch (error) {
      if (state.layoutJob !== job || error?.message === 'Layout cancelled' || !workerUnavailable(error)) throw error;
      // The Worker could not start (blocked script, CSP, wrapped Worker): compute the same layout in the page instead.
      stopElk(job); job.inPage = true;
      const InPageELK = await Promise.race([inPageElk(), cancelled.promise]);
      if (state.layoutJob !== job) return;
      job.elk = new InPageELK({ algorithms: ['layered'] });
      output = await Promise.race([job.elk.layout(input), cancelled.promise]);
    }
    if (state.layoutJob !== job) return;
    if (!layoutMatches(job)) throw new Error('The draft or selected flow changed. Calculate a fresh layout.');
    const computed = extractLayout(output, job.direction, inputGraph, inputFlowId);
    const patch = region ? placeRegion(job.snapshot, job.flowId, region, computed, job.direction) : null;
    const cameraBefore = { ...state.camera };
    clearTimeout(job.timer); stopElk(job);
    state.layoutJob = null; saving = true; state.layoutSaving = true; layoutControls();
    await changeDraft(patch ? { type: 'layout_region', nodeIds: region.nodeIds, ...patch, flowId: job.flowId } : { type: 'layout', ...computed, flowId: job.flowId });
    state.layoutUndo = { sessionId: job.sessionId, draftId: job.draftId, flowId: job.flowId, version: state.draft.version, cameraBefore };
    if (patch) fitRegion(patch); else fit();
    const where = job.inPage ? ' Computed in the page because the layout Worker is unavailable.' : '';
    notice((patch ? `${job.mode === 'tags' ? 'Matching tags' : 'Connected component'} layout saved to draft (${region.nodeIds.length} nodes).` : 'Auto layout saved to draft.') + where);
  } catch (error) { if (saving || state.layoutJob === job) notice(`Could not ${saving ? 'save' : 'compute'} layout: ${error.message}`); }
  finally { clearTimeout(job.timer); stopElk(job); if (state.layoutJob === job) state.layoutJob = null; if (saving) state.layoutSaving = false; layoutControls(); if (saving) draw(); }
}

function workerUnavailable(error) { return error instanceof Error && /layout Worker|Worker|SecurityError/i.test(error.name + ' ' + error.message); }

function stopElk(job) {
  try { job.elk?.terminateWorker(); } catch { /* the in-page engine has no Worker to terminate */ }
  job.elk = null;
}

let inPageElkLoad = null;

function inPageElk() {
  inPageElkLoad ??= new Promise((resolve, reject) => {
    const previous = window.ELK, script = document.createElement('script');
    script.src = '/vendor/elk.bundled.js';
    script.onload = () => { const bundled = window.ELK; window.ELK = previous; typeof bundled === 'function' ? resolve(bundled) : reject(new Error('The in-page layout engine is unavailable.')); };
    script.onerror = () => { inPageElkLoad = null; reject(new Error('Could not load the in-page layout engine.')); };
    document.head.append(script);
  });
  return inPageElkLoad;
}

export async function undoLayout() {
  if (!state.layoutUndo || layoutLocked() || hasDraft()) return;
  const undo = state.layoutUndo; state.layoutSaving = true; layoutControls();
  try {
    if (undo.version !== state.draft.version || undo.draftId !== state.draft.id || undo.flowId !== state.activeFlowId || undo.sessionId !== state.graph.sessionId) throw new Error('The draft or selected flow changed after layout. Use draft Undo instead.');
    await mutateDraft('draft_step', { direction: 'undo' });
    state.layoutUndo = null; state.camera = { ...undo.cameraBefore }; view(); notice('The previous layout was restored in the draft.');
  } catch (error) { notice(`Could not undo layout: ${error.message}`); }
  finally { state.layoutSaving = false; layoutControls(); draw(); }
}

export function layoutMatches(candidate) {
  return candidate.sessionId === state.graph.sessionId && candidate.draftId === state.draft.id && candidate.version === state.draft.version && candidate.flowId === state.activeFlowId && candidate.baseRevision === state.graph.revision && candidate.baseLayoutRevision === state.graph.layoutRevision;
}

export function initLayoutControls() {
  $('auto-layout').onclick = () => runLayout();
  for (const mode of ['connected', 'tags']) $(`auto-layout-${mode}`).onclick = () => runLayout(mode);
  $('cancel-layout').onclick = () => cancelLayout();
  $('undo-layout').onclick = undoLayout;
  $('focus-relations').onchange = draw;
}
