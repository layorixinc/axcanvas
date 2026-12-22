# Per-node agent instructions

Status: implemented on 2026-12-22. This document follows the five-phase procedure in [ARCHITECTURE.md](ARCHITECTURE.md#work-procedure).

## 1. Planning

### Problem

- A draft held exactly one instruction (`note`, `strokes`, `nodeIds`). Selecting another node kept showing the same text, so a person could not write different requests for different nodes.
- The instruction's target nodes were taken from whatever was selected at the moment of each autosave. After a person selected node B, one more keystroke silently retargeted an instruction written for node A. The Agent tab said "Selected: B" while the saved packet still targeted A until that keystroke.
- Instructions lived in a separate Agent tab, away from the node's properties.

### Goals

- Each node can carry its own instruction in the draft. Selecting a node shows and edits that node's instruction. With no selection, the same field edits the general instruction.
- Multiple selection cannot carry an instruction: the field is disabled and explains why.
- The instruction editor is a section at the bottom of Properties. The Agent tab is removed.
- Relationships have no instructions.
- An instruction whose node is retired, or removed from the draft, is kept and flagged. In review the person chooses, per item, to remove it or to send it.
- Submission stays one reviewed packet: the general instruction, drawings and every node instruction together. Only final Submit notifies a watcher.

### Non-goals

- No per-relationship or per-flow instructions.
- No change to drawings: strokes stay one per draft and belong to the general instruction.
- No change to rebase. Node instructions are draft-local, not graph data, so rebase never merges or drops them. A remote retirement surfaces as a review warning.
- Copy/Paste/Duplicate do not copy instructions.

### Acceptance criteria

1. With node A selected, typing in the instruction field saves `node_instruction` for A. After selecting B the field is empty and edits B. After reselecting A it shows A's text. No keystroke can move text between nodes.
2. With no selection the field edits the general instruction. With two or more nodes selected the field is disabled with an explanation, and nothing is saved.
3. The Inspector has Properties and History tabs only. The Agent instructions section sits at the bottom of Properties.
4. Nodes with an instruction show a badge on the canvas and a marker in the minimap. The section lists every node instruction in the draft. Selecting an item navigates to its node.
5. Retiring a node keeps its instruction and says so. Retiring a node created in this draft (which removes it) also keeps the instruction, as "removed node".
6. Review lists node instructions as changes. It warns about each retired or removed target and offers Remove instruction per item. Submit stays disabled until no warning remains or the person checks "Send instructions for retired or removed nodes".
7. The packet (`draft_submit`, `feedback_read`, watcher delivery) contains `nodeInstructions` entries with `nodeId`, `note`, `label` and `nodeStatus`. Older packets read as `nodeInstructions: []`. The feedback SVG highlights instructed nodes.
8. Invalid input (unknown node, note over 10,000 characters, more than 300 instructions) fails with a structured error and applies nothing. Undo/Redo covers instruction edits. Consecutive keystrokes for one node coalesce into one undo step.
9. Application text is English. User-authored instruction text in any language is preserved unchanged.

## 2. Assets

UI mockup: [images/node-instructions-mockup.svg](images/node-instructions-mockup.svg). The canvas badge is a small speech-bubble mark at the node's lower right, in the drawing accent color `#ffca70`. The minimap marks instructed nodes with the same color.

Application copy (English, fixed):

| Place | Text |
| --- | --- |
| Section heading | Agent instructions |
| Target line, no selection | General instruction for this draft |
| Target line, one node | Instruction for: {label} |
| Target line, retired node | Instruction for: {label} (retired node) |
| Target line, multiple selection | Select one node to write its instruction. Multiple selections cannot have instructions. |
| Field label | Instruction |
| Placeholder | What should the agent do here? |
| List heading | Node instructions in this draft |
| List item, retired / removed | Retired node · will be flagged in review / Removed node · will be flagged in review |
| Notice after retiring an instructed node | Node retired. Its agent instruction is kept and will be flagged in review. |
| Review warning heading | Instructions for retired or removed nodes |
| Review per-item button | Remove instruction |
| Review confirmation checkbox | Send instructions for retired or removed nodes |
| Feedback SVG badge | Instruction |

## 3. Design

### Server contract (`src/domain`, `src/store`, `src/agent`, `src/feedback`)

- **Draft work** gains `nodeInstructions: Record<nodeId, string>`. Older drafts read as `{}`.
- **New draft operation** (also allowed inside `batch`): `{ type: 'node_instruction', nodeId, note }`, with `note` up to 10,000 characters.
  - A note that is empty or only whitespace removes the entry.
  - A non-blank note requires `nodeId` to exist in the draft graph (any status), otherwise `INVALID_GRAPH`.
  - At most 300 entries (`VALIDATION_FAILED`).
  - It never touches graph data, routes or the captured drawing frame.
  - Consecutive same-node edits sharing an `editGroup` coalesce, with target `node_instruction:{nodeId}`.
- **Retirement:** `retire_node` and node removal keep the node's instruction entry.
- **`DraftView`** (draft_open/read/change/step/rebase/discard) gains `nodeInstructions`.
- **Review diff** adds `entity: 'node_instruction'`, `id: nodeId`, `before: null`, `after: note`.
- **`draft_review`** gains `instructionWarnings: [{ nodeId, reason: 'retired' | 'removed' }]`. A warning does not change `canSubmit`; confirming is a client decision recorded by the person's explicit choice.
- **Packet `Feedback`** gains `nodeInstructions: [{ nodeId, note, label, nodeStatus }]` in draft order.
  - `label` comes from the submitted graph, else the draft base graph, else `null`.
  - `nodeStatus` is the node's status in the submitted graph, or `'removed'`.
  - `feedback_submit` creates `[]`; stored packets without the field read as `[]`.
- **Feedback SVG:** instructed nodes get the drawing-accent outline and an "Instruction" badge.
- **`/agents.md`** documents the field and that each instruction applies to its node, while `note`/`strokes` are the general instruction.

### Browser contract (`public/`)

- **Inspector tabs:** `['properties', 'history']`. `#tab-agent` and `#panel-agent` are removed.
- **Agent section:** `section#agent-section` is the last section of `#panel-properties`. It contains, in order:
  - `#feedback-target`
  - the `#feedback-note` textarea
  - `#instruction-warning` (retired/removed target, hidden otherwise)
  - the existing edit note
  - `#node-instruction-list` (`li[data-instruction-node-id]`)
  - `#feedback-list`
- **Instruction target:** `state.instructionTarget` is `null` (general) or a node ID, and changes only when selection changes.
  - `renderInstructionEditor()` (`editing/instructions.js`) loads the field from `draft.note` or `draft.nodeInstructions[target]`.
  - It runs on selection change, and on draft acceptance when the field has no unsaved typing.
- **Multiple selection:** `#feedback-note` is disabled and the target line explains why.
- **`saveInstructions()`** saves against `state.instructionTarget`, never the current selection, and sends only what differs from the draft:
  - `node_instruction` for a node target whose text changed (edit group `node_instruction:{id}`);
  - `instruction` when strokes changed or the general text changed (note is the field for a general target, else `draft.note`; `nodeIds` keeps `draft.nodeIds`).
- **Flushing before a switch:** a selection change first flushes unsaved instruction text through the existing `prepareSwitch` path.
- **Canvas:** nodes with instructions get class `has-instruction` and a `.instruction-badge` group. Minimap rects get class `has-instruction`. The review snapshot marks them the same way.
- **Review dialog:** `#review-instruction-warnings` lists warnings, each with `button[data-remove-instruction]`, plus the checkbox `#review-keep-retired-instructions`.
  - `#review-submit` is disabled while warnings exist and the box is unchecked.
  - Remove instruction saves an empty `node_instruction`, then refreshes the review.
