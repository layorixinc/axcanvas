import { flowView } from '/shared/flows.js';
import { $ } from '/core/dom.js';

export const state = {
  graph: null,
  selected: null,
  dirty: false,
  changed: new Set(),
  dragging: null,
  loading: 0,
  camera: { x: 0, y: 0, w: 1500, h: 1000 },
  penMode: false,
  strokes: [],
  events: undefined,
  layoutJob: null,
  layoutUndo: null,
  layoutSaving: false,
  draft: null,
  mutationTail: Promise.resolve(),
  pending: 0,
  review: null,
  inspectedLatest: null,
  newNode: false,
  edgeEditing: null,
  edgeDirty: false,
  instructionDirty: false,
  instructionTarget: null,
  instructionTimer: undefined,
  draftConflict: false,
  reviewBusy: false,
  activeFlowId: null,
  captureFlowId: null,
  flowEditing: null,
  flowDirty: false,
  nodeFormFlowId: null,
  edgeFormFlowId: null,
  tool: 'select',
  spaceTool: null,
  selection: new Set(),
  clipboard: null,
  connector: null,
  gesture: null,
  placementKind: 'concept',
  workspace: undefined,
  saveError: '',
  deliveryState: '',
  composing: false,
  propertyTimer: undefined,
  editSession: null,
  propertySave: Promise.resolve(),
  graphSearch: undefined,
  minimapBounds: null,
  minimapFrame: null,
  minimapDrag: null,
};

export function currentView() { return flowView(state.graph, state.activeFlowId); }

export function activeNodes() { return state.graph ? state.activeFlowId ? currentView().nodes : state.graph.nodes.filter(n => $('show-retired').checked || n.status !== 'retired') : []; }

export function visibleEdges() { return !state.activeFlowId && $('show-retired').checked ? state.graph.edges : currentView().edges; }

export function point(node) {
  if (state.dragging?.positions?.[node.id]) return state.dragging.positions[node.id];
  const i = currentView().nodes.findIndex(n => n.id === node.id);
  return currentView().positions[node.id] ?? { x: 90 + (i % 3) * 440, y: 100 + Math.floor(i / 3) * 235 };
}

export function hasUnsaved() { return state.dirty || state.edgeDirty || state.instructionDirty || state.flowDirty; }

export function hasDraft() { return hasUnsaved() || state.strokes.length > 0; }

export function layoutLocked() { return !!(state.layoutJob || state.layoutSaving); }
