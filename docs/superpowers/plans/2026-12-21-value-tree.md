# Value tree implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Settings defines one tree of classes that ends at the Company level critical class, and each member shows any classes of that tree in the Flow view, placed left to right by causation.

**Architecture:** `FlowSettings` loses stage columns; a class's position comes from its single outgoing link. A new pure module `src/value-flow/tree.ts` answers every tree question for both Settings and the Flow view. The Flow chart's data, layout and queries change from "step i joins step i + 1" to "each step has a parent step", and a new `src/flow/shown.ts` decides which classes a member shows.

**Tech stack:** React 19, TypeScript, Vitest with Testing Library and happy-dom, hand-made SVG. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-21-value-tree-design.md`. It revises `docs/superpowers/specs/2026-12-17-value-flow-design.md`. Read both.

## Global constraints

1. No new dependency. Drawing stays hand-made SVG.
2. The interface always writes "Company level critical class" in full. Code and comments may say "critical class". Never "root".
3. Members see Settings read-only: no drag, no "+", no handles, panel fields as text.
4. Warnings never block Save.
5. `package.json` stays at 0.8.0.
6. Run tests with `npm test` (it already passes `--maxWorkers=4`). Run `npm run typecheck` before every commit. Never run Vitest without the worker cap.
7. Copy, comments and commit messages: plain sentences, no em dashes, sentence case. Exact copy from the spec is quoted in the tasks and must match letter for letter.
8. Scratch files go in the project's `tmp/`.
9. Commit messages follow the branch's style (`feat(value-flow): …`, `feat(flow): …`) and end with `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`.
10. Existing tests that assert stage columns, `stageId`, `linkProblem`, `moveProblem` or the chain-only Flow are rewritten for the new behaviour in the task that changes the code, never skipped.

## Review focus

1. A flow saved in the Dec 17 shape (with `stages`, `stageId`, several outgoing links per class, links with metric ids) opens as a tree and loses nothing but the extra links. Pinned in Task 2 (`store.test.ts`).
2. Stored links that form a loop (A leads to B, B leads to A, from a hand-edited document) must not hang `depths`, `boardOrder` or `boardLayout`; both classes are unplaced. Pinned in Task 1.
3. No goal, or the goal's class isn't in the flow: the board shows the slot text, every class is in the tray, the Flow button is off with its tooltip, nothing throws. Pinned in Tasks 1, 3 and 5.
4. A member's saved `shown` names classes that left the tree or lost their relationship: those drop from the view with a note naming them, and the rest still draw. Pinned in Task 5.
5. A recommended dimension or metric that no longer exists in the Data Mart isn't listed in the Flow menus, and "Show all" still appears only when something recommended survives. Pinned in Task 6.

---

### Task 1: Tree helpers

**Files:**
- Create: `src/value-flow/tree.ts`
- Test: `src/value-flow/tree.test.ts`

**Interfaces:**
- Consumes: `FlowSettings`, `FlowClass`, `FlowLink` from `./types` as they are today (the helpers read only `classes[].id`, `classes[].order`, `links[].from.classId`, `links[].to.classId`), `newId` from `./store`.
- Produces (all pure, all exported):

```ts
/** The class's first outgoing link, or null. The critical class's outgoing link is ignored by every helper below. */
leadsTo(flow: FlowSettings, classId: string): FlowLink | null
/** Classes whose first outgoing link goes to classId, by `order`, then array position. */
causesOf(flow: FlowSettings, classId: string): FlowClass[]
/** Links from the critical class outward; the critical class is 0. Only classes with a path to it. Empty when criticalId is null. */
depths(flow: FlowSettings, criticalId: string | null): Map<string, number>
/** Classes not in `depths`, in array order. */
unplaced(flow: FlowSettings, criticalId: string | null): FlowClass[]
/** Placed class ids, depth first from the critical class: a class, then each cause's whole branch in `order`. */
boardOrder(flow: FlowSettings, criticalId: string | null): string[]
/** classId and every class that leads to it, directly or through others. */
branchOf(flow: FlowSettings, classId: string): Set<string>
/** The flow with classId leading to toId (null: to nothing), or the reason it can't. */
setLeadsTo(flow: FlowSettings, classId: string, toId: string | null, criticalId: string | null): FlowSettings | string
/** classId placed before beforeId among the classes that lead to the same class (null: last). Orders renumbered 0, 1, 2. */
reorder(flow: FlowSettings, classId: string, beforeId: string | null): FlowSettings
/** Tidy positions for the board. col 0 is the leftmost column; the critical class is in col `cols - 1`. row may be fractional. */
boardLayout(flow: FlowSettings, criticalId: string | null): { cells: { id: string; col: number; row: number }[]; cols: number; rows: number }
/** From the critical class outward: it, then its first cause, then that one's first cause. Stops at a leaf, at `max` classes, or when `canStep` says no. */
defaultPath(flow: FlowSettings, criticalId: string | null, canStep: (cls: FlowClass, toward: FlowClass | null) => boolean, max: number): string[]
```

Decisions the signatures don't show:

1. `setLeadsTo` refusals, exact text: `'This would make a loop'` when `toId` is `classId` or is in `branchOf(flow, classId)`; `'Holds the target metric'` when `classId === criticalId` and `toId !== null`. Otherwise it removes every outgoing link of `classId` and, for a non-null `toId`, appends `{ id: newId('l_'), from: { classId, metricId: null }, to: { classId: toId, metricId: null }, name: '' }` and sets the class's `order` to one more than the largest `order` among `causesOf(flow, toId)`. When the old and new target are the same, the flow comes back unchanged (same object). `metricId: null` needs the Task 2 type; until then cast in this file with a comment, and Task 2 removes the cast.
2. `boardLayout`: leaves take rows 0, 1, 2 in `boardOrder`; a class with causes takes the mean of its first and last cause's rows; `col = maxDepth - depth`. `rows` is the leaf count. With no critical class the result is `{ cells: [], cols: 0, rows: 0 }`.
3. `defaultPath` calls `canStep(critical, null)` first and returns `[]` when it says no. "First cause" is `causesOf(...)[0]`; when it fails `canStep(cause, current)` the walk ends (no trying the second cause).
4. Every helper terminates on a loop in the stored links: track visited ids.

- [ ] **Step 1: Write the failing tests** in `tree.test.ts`. Build flows with a local helper `flowOf(links: [string, string][], orders?: Record<string, number>)` that makes classes from the ids it sees (cast to `FlowSettings`). Use the spec's example: `ads→visitors`, `emails→visitors`, `visitors→users`, `users→revenue`, `partners→revenue`, plus a lone `tickets`, critical `revenue`.

```ts
it('depths counts links to the critical class', () => { expect(Object.fromEntries(depths(f, 'revenue'))).toEqual({ revenue: 0, users: 1, partners: 1, visitors: 2, ads: 3, emails: 3 }); });
it('unplaced lists classes with no path', () => { expect(unplaced(f, 'revenue').map((c) => c.id)).toEqual(['tickets']); });
it('with no critical class every class is unplaced', () => { expect(unplaced(f, null)).toHaveLength(7); expect(boardLayout(f, null)).toEqual({ cells: [], cols: 0, rows: 0 }); });
it('boardOrder walks branches in order', () => { expect(boardOrder(f, 'revenue')).toEqual(['revenue', 'users', 'visitors', 'ads', 'emails', 'partners']); });
it('boardLayout centres a class on its causes', () => {
  const at = Object.fromEntries(boardLayout(f, 'revenue').cells.map((c) => [c.id, [c.col, c.row]]));
  expect(at).toEqual({ ads: [0, 0], emails: [0, 1], visitors: [1, 0.5], users: [2, 0.5], partners: [2, 2], revenue: [3, 1.25] });
});
it('setLeadsTo refuses a loop', () => { expect(setLeadsTo(f, 'users', 'ads', 'revenue')).toBe('This would make a loop'); expect(setLeadsTo(f, 'users', 'users', 'revenue')).toBe('This would make a loop'); });
it('setLeadsTo refuses the critical class', () => { expect(setLeadsTo(f, 'revenue', 'users', 'revenue')).toBe('Holds the target metric'); });
it('setLeadsTo replaces the link and carries the branch', () => {
  const g = setLeadsTo(f, 'visitors', 'revenue', 'revenue') as FlowSettings;
  expect(g.links.filter((l) => l.from.classId === 'visitors').map((l) => l.to.classId)).toEqual(['revenue']);
  expect(depths(g, 'revenue').get('ads')).toBe(2);
  expect(causesOf(g, 'revenue').map((c) => c.id)).toEqual(['users', 'partners', 'visitors']);
});
it('setLeadsTo(null) sends a class and its branch to the tray, links kept', () => {
  const g = setLeadsTo(f, 'visitors', null, 'revenue') as FlowSettings;
  expect(unplaced(g, 'revenue').map((c) => c.id).sort()).toEqual(['ads', 'emails', 'tickets', 'visitors']);
  expect(leadsTo(g, 'ads')?.to.classId).toBe('visitors');
});
it('reorder moves a class among its siblings', () => { expect(causesOf(reorder(f, 'partners', 'users'), 'revenue').map((c) => c.id)).toEqual(['partners', 'users']); });
it('a stored loop terminates and is unplaced', () => {
  const loop = flowOf([['a', 'b'], ['b', 'a'], ['c', 'revenue']]);
  expect(unplaced(loop, 'revenue').map((c) => c.id).sort()).toEqual(['a', 'b']);
  expect(branchOf(loop, 'a')).toEqual(new Set(['a', 'b']));
});
it('the critical class ignores its own outgoing link', () => { expect(depths(flowOf([['revenue', 'users'], ['users', 'revenue']]), 'revenue').get('users')).toBe(1); });
it('defaultPath follows first causes and stops where canStep says no', () => {
  expect(defaultPath(f, 'revenue', () => true, 8)).toEqual(['revenue', 'users', 'visitors', 'ads']);
  expect(defaultPath(f, 'revenue', () => true, 2)).toEqual(['revenue', 'users']);
  expect(defaultPath(f, 'revenue', (c) => c.id !== 'visitors', 8)).toEqual(['revenue', 'users']);
  expect(defaultPath(f, 'revenue', (c) => c.id !== 'revenue', 8)).toEqual([]);
});
```

- [ ] **Step 2: Run them and see them fail.** `npx vitest run src/value-flow/tree.test.ts --maxWorkers=4`. Expected: fails on the missing module.
- [ ] **Step 3: Implement `tree.ts`** with the signatures above.
- [ ] **Step 4: Run the tests and `npm run typecheck`.** Expected: all pass.
- [ ] **Step 5: Commit** `feat(value-flow): tree helpers`.

---

### Task 2: Tree data shape, rules, write-back and the class panel

After this task Settings stores a tree and the admin can build it from the class panel. The board draws it without drag (Task 3 adds drag). The Flow view draws the default path.

**Files:**
- Modify: `src/value-flow/types.ts`, `store.ts`, `rules.ts`, `propose.ts`, `writeBack.ts`, `ClassPanel.tsx`, `MetricEditor.tsx`, `FlowBoard.tsx`, `ValueFlowTab.tsx`, `tree.ts` (drop the cast)
- Modify: `src/flow/steps.ts` (`stepOrder`), `src/App.tsx` (its `stepOrder` and `flowBlocker` calls), `src/setup/useSetup.ts` and `src/ui/SettingsPage.tsx` only where they name stages
- Modify: `src/styles.css` (`gy-vf-*` rules for columns)
- Tests: every `*.test.*` file that `grep -rl "stageId\|stages\|stepClassIds\|linkProblem\|moveProblem\|DEFAULT_STAGES" src` lists, plus `src/value-flow/store.test.ts`, `rules.test.ts`, `writeBack.test.ts`, `propose.test.ts`, `ClassPanel.test.tsx`

**Interfaces:**
- Consumes: everything Task 1 produces.
- Produces:

```ts
// types.ts (FlowStage, DEFAULT_STAGES and stageId are deleted)
interface FlowMetric { /* as today */ recommended: boolean }
interface FlowClass { id: string; name: string; entityMartId: string; order: number; metrics: FlowMetric[]; dimensions: string[] }
interface FlowLink { id: string; name: string; from: { classId: string; metricId: string | null }; to: { classId: string; metricId: string | null } }
interface FlowSettings { classes: FlowClass[]; links: FlowLink[] }

// rules.ts
/** The class that holds the target metric, or null. */
criticalClass(flow: FlowSettings, goal: ProjectSettingsV5['goal']): FlowClass | null      // targetRef(flow, goal)?.cls ?? null
/** The classes other than the critical one that the main canvas keeps, in the order they are written, and the ones it cuts. Class ids. */
coreCut(flow: FlowSettings, goal: ProjectSettingsV5['goal']): { kept: string[]; cut: string[] }
// stepClassIds, linkProblem and moveProblem are deleted. entityCandidates, factMarts, targetRef, flowWarnings, CORE_MAX stay.

// flow/steps.ts
/** Interim until Task 5: the default path's entity Data Marts that are classes on the canvas, left to right. */
stepOrder(model: Model, flow: FlowSettings | null, goal: ProjectSettingsV5['goal']): string[]
```

Decisions:

1. **`readFlow`** (spec, "Reading a flow saved in the Dec 17 shape"): returns null only when `raw` isn't an object. `stages` and `stageId` are ignored; a class no longer needs `stageId`. `dimensions` is the saved array's strings, else `[]`. `recommended` is `m.recommended === true`. A link end needs only `classId`; `metricId` is the saved string or null. Of several links with the same `from.classId`, the first in the array stays. A link from a class to itself drops.
2. **`coreCut`**: candidates are all classes but the critical one. Sort by placed before unplaced, then depth ascending, then `boardOrder` position (unplaced: array position). The first `CORE_MAX` are kept, the rest are `cut`. `kept` is then re-sorted for writing: placed by depth descending then `boardOrder` position, unplaced last.
3. **`applyFlow`**: `coreClasses` is `coreCut(...).kept` mapped to entity Data Marts. Before saving, drop any outgoing link of the critical class. `flowChanges` counts classes and links only.
4. **`flowWarnings`**: remove the "doesn't start with cost", "is in no column" and "belongs in the last column" warnings. The class-limit warning becomes `` `The main canvas shows the ${CORE_MAX} classes nearest ${critical.name}; not shown: ${names}` `` (when there is no critical class: `` `The main canvas shows ${CORE_MAX} classes; not shown: ${names}` ``). New warning per class for each entry of `dimensions` that isn't a path in `stackOptions(node.detail)` (import from `src/flow/steps`): `` `${path} isn't in ${node.title} any more` `` with `classId` set and no `metricId`.
5. **`proposeFlow`**: no stages. The goal's class first with `order: 0`, then each core class with `order` 0, 1, 2. No links, `dimensions: []`, `recommended: false`.
6. **`newClass(flow, graph, martId)`** loses its `stageId` parameter; `order` is one more than the largest among classes with no outgoing link; `dimensions: []`; its metric has `recommended: false`. "+ Add metric" in the panel also sets `recommended: false`.
7. **`stepOrder`**: `defaultPath(flow, criticalClass(flow, goal)?.id ?? null, () => true, FLOW_MAX)`, mapped to entity Data Marts, kept when the model has that class, reversed. `flowBlocker` takes `goal` and passes it on; its "needs 2 or more classes" check stays. `App.tsx` passes `setup.settings?.goal ?? null`.
8. **Class panel.**
   1. "Stage" goes. "Move up" and "Move down" stay and call `reorder` among `causesOf` of the class it leads to; both are hidden when the class leads to nothing.
   2. "Leads to" is one `Pick` labelled `Leads to`. Options: `{ value: '', label: 'Nothing (not in the tree)' }`, then every other class `c` for which `setLeadsTo(flow, classId, c.id, criticalId)` isn't a string. Picking calls `setLeadsTo` and commits. For the critical class it is the read-only text `Holds the target metric`.
   3. Under it, when the class has a link: the two metric `Pick`s as today, each with a first option `{ value: '', label: 'Pick the metrics' }` that stores null, and the name input. "+ Add link", the add form and "Remove" go.
   4. A ★ click on a metric of a class that has an outgoing link opens a `ConfirmDialog`: title `` `Make ${cls.name} the Company level critical class?` ``, text `` `It will stop leading to ${to.name}.` ``, confirm `Make critical`. On confirm, commit the flow with that link removed, then call `state.setTarget(m.id)`. With no outgoing link the ★ works as today.
   5. "Remove class" text becomes `'The class and its links will be removed. The classes that lead to it move to "Not in the tree yet".'` when `causesOf` isn't empty, else today's text.
   6. Removing a metric sets `metricId` to null on links that named it and keeps the links (today it removes them). `changeEntity`'s `dropMetrics` does the same.
   7. `MetricEditor`: under "On the card", a checkbox labelled `Recommended` with `aria-label={`Recommended: ${who}`}` that sets `recommended`.
   8. A new row after the metrics: heading `Recommended dimensions`, a `MultiSelect` (from `src/ui/MultiSelect`) over `stackOptions(node.detail)` of the entity Data Mart (`value` is the path, `label` the field's label), `value={cls.dimensions}`, `placeholder="All dimensions"`. Read-only: the labels as text, or `All dimensions`. Under the metrics heading and under this row, the hint `Shown first in the Flow view. Leave empty to show all.`
9. **Board, static for now.** `FlowBoard` drops stage columns, the column menus, `moveTo`, the link handle and `finishLink`. It takes a new prop `criticalId: string | null` (`ValueFlowTab` passes `criticalClass(flow, state.goal)?.id ?? null`). It places each placed class's card at its `boardLayout` cell (CSS grid: one grid column per `col`; the builder chooses how fractional rows become pixels) and lists `unplaced` classes as cards in a row under the board with the heading `` `Not in the tree yet (${n})` ``, shown only when `n > 0`. Arrows are measured as today, from a card's right edge to the left edge of the class it leads to; the pill shows `l.name` when set. Arrows are drawn only between placed classes. The toolbar's "+ Add class" adds an unplaced class. The hint in `ValueFlowTab` becomes `'Click a card to edit its metrics and what it leads to.'` for admins.

- [ ] **Step 1: Write the failing tests.** Rewrite the stage-based tests in the listed files for the new shape, and add:

```ts
// store.test.ts
it('reads a flow saved with stages as a tree', () => {
  const saved = { stages: [{ id: 's1', name: 'Reach' }, { id: 's2', name: 'Profit' }], classes: [cls('a', 's1'), cls('b', 's2'), cls('c', 's2')],
    links: [link('l1', 'a', 'b', 'm', 'm'), link('l2', 'a', 'c', 'm', 'm'), link('l3', 'b', 'b', 'm', 'm')] };
  const f = readFlow(saved)!;
  expect(f).not.toHaveProperty('stages');
  expect(f.classes.map((c) => c.id)).toEqual(['a', 'b', 'c']);
  expect(f.classes[0]).toMatchObject({ dimensions: [] });
  expect(f.classes[0]!.metrics[0]).toMatchObject({ recommended: false });
  expect(f.links.map((l) => l.id)).toEqual(['l1']);
});
it('keeps a link whose metric pair is not picked', () => { expect(readFlow({ classes: [cls('a'), cls('b')], links: [{ id: 'l', from: { classId: 'a' }, to: { classId: 'b' }, name: '' }] })!.links[0]).toMatchObject({ from: { classId: 'a', metricId: null }, to: { classId: 'b', metricId: null } }); });
it('is a flow with no stages, and null only for a non-object', () => { expect(readFlow({ classes: [], links: [] })).toEqual({ classes: [], links: [] }); expect(readFlow(undefined)).toBeNull(); });

// rules.test.ts: nine classes c1..c9 chained c9→c8→…→c1→critical
it('coreCut keeps the classes nearest the critical class and writes the farthest first', () => {
  expect(coreCut(chain, goal)).toEqual({ kept: ['c7', 'c6', 'c5', 'c4', 'c3', 'c2', 'c1'], cut: ['c8', 'c9'] });
});
it('warns about a recommended dimension that is gone', () => { expect(flowWarnings(withDimension('gone_field'), graph, goal)).toContainEqual({ classId: 'users', text: "gone_field isn't in Users any more" }); });

// writeBack.test.ts
it('never saves a link out of the critical class', () => { expect(applyFlow(settings, { flow: withCriticalLink }).flow!.links.some((l) => l.from.classId === criticalId)).toBe(false); });
it('saving the proposal unedited leaves the derived model unchanged', /* keep the existing test, adapted */);

// ClassPanel.test.tsx
it('Leads to lists only classes that make no loop and stages the pick');        // pick Users for Visitors, expect one link visitors→users in state.edit's argument
it('the critical class shows "Holds the target metric" and no Leads to select');
it('a star on a class that leads somewhere asks first, then removes its link and sets the target');
it('Recommended and Recommended dimensions stage on the class');                // expect metrics[i].recommended === true and dimensions === ['channel']
it('a member sees Leads to and the dimensions as text');
```

- [ ] **Step 2: Run the suite and see the new tests fail.** `npm test`.
- [ ] **Step 3: Change the types and `readFlow`**, then fix every compile error by applying decisions 2 to 9. `npm run typecheck` is the worklist.
- [ ] **Step 4: Run `npm test` and `npm run typecheck`.** Expected: all pass. `grep -rn "stageId\|DEFAULT_STAGES\|stepClassIds\|linkProblem\|moveProblem" src` prints nothing.
- [ ] **Step 5: Commit** `feat(value-flow): settings store a tree of classes`.

---

### Task 3: The tree board's drag, add and tray

**Files:**
- Modify: `src/value-flow/FlowBoard.tsx`, `src/value-flow/ValueFlowTab.tsx`, `src/styles.css`
- Test: `src/value-flow/FlowBoard.test.tsx` (create), `src/value-flow/ValueFlowTab.test.tsx`

**Interfaces:**
- Consumes: `setLeadsTo`, `reorder`, `branchOf`, `causesOf`, `boardLayout`, `unplaced`, `leadsTo` from `tree.ts`; `newClass`, `AddClass` in `FlowBoard.tsx`; the `criticalId` prop from Task 2.
- Produces: no new exports. `FlowBoard`'s props don't change.

Decisions (spec, "Settings: the tree board"):

1. **Direction bar** above the board: `Starts here` at the left, the critical class's name at the right, an arrow line between, `aria-hidden`. With no critical class the right end is empty.
2. **No critical class:** a slot in the rightmost position with the text `Star the target metric to set the Company level critical class`. It is not a drop target.
3. **Cards.** The critical class's card carries the label `Company level critical class`. A recommended metric on a card carries a small mark with `title="Recommended"` and `aria-label="Recommended"`. The card foot shows `` `${n} recommended ${n === 1 ? 'dimension' : 'dimensions'}` `` when `n > 0`.
4. **Drag a card onto a card** (HTML drag and drop, as the board uses today): on drop, `setLeadsTo(flow, draggedId, targetId, criticalId)`. A string result goes to `onProblem` and nothing changes. While a drag is in progress, every card in `branchOf(flow, draggedId)` and the dragged card get `data-dim`, and the card under the pointer gets `data-drop` and shows `` `Leads to ${name}` ``. The critical class's card isn't draggable.
5. **Drop on the tray:** `setLeadsTo(flow, draggedId, null, criticalId)`. The tray is always rendered for admins while a drag is in progress, so there is somewhere to drop, with the text `Drag a class onto the class it leads to` when it is empty.
6. **Reorder:** dropping a card on the upper or lower third of a sibling (a card that leads to the same class) calls `reorder(flow, draggedId, sibling.id)` or `reorder(flow, draggedId, nextSibling?.id ?? null)`. A drop on the middle third is "leads to" (decision 4).
7. **"+" on a card's left edge** (admins only), `aria-label={`Add a class that leads to ${c.name}`}`: opens the same Data Mart picker as `AddClass`; picking adds `newClass(...)` and then `setLeadsTo(next, newClass.id, c.id, criticalId)` in one `onChange`.
8. **Tray cards** are small: the class name and, when `branchOf(flow, c.id).size > 1`, `` `+${size - 1} ${size - 1 === 1 ? 'cause' : 'causes'}` ``. They are draggable and selectable. The tray draws no arrows. Only tray classes with no outgoing link are tray cards; the classes that lead to them ride along in the count.
9. **Arrows** into one class share their last segment: each arrow curves to a common point 16px left of the target's left edge at the target's vertical middle, and one arrowhead runs from there to the edge.
10. **Assistive technology:** the board has `role="tree"` and `aria-label="Value tree"`. Each placed card is a `treeitem` with `aria-level={depth + 1}` and `aria-selected`; cards keep Enter and Space to select. The tray is a `list` labelled `Not in the tree yet`.
11. **Hint** for admins in `ValueFlowTab`: `'Drag a class onto the class it leads to. Click a card to edit its metrics.'` With every class but the critical one in the tray: the one-line hint `Drag each class onto the class it leads to` above the board.
12. Members get none of 4 to 7: no `draggable`, no "+", no drop handlers.

- [ ] **Step 1: Write the failing tests** in `FlowBoard.test.tsx` with a fixture flow (the Task 1 example as real `FlowClass` objects) and a stub `Graph`. Drive drags with `fireEvent.dragStart` / `dragOver` / `drop` and a shared `dataTransfer` stub, as `ValueFlowTab.test.tsx` does today.

```ts
it('places cards by distance from the critical class', () => { /* each card's data-col: ads 0, visitors 1, users 2, revenue 3 */ });
it('dropping a card on another makes it lead there', () => { /* drag partners onto visitors: onChange called with a flow where leadsTo(partners) is visitors */ });
it('refuses a drop that would make a loop and says why', () => { /* drag users onto ads: onChange not called, onProblem('This would make a loop') */ });
it('dropping on the tray takes the class and its causes out of the tree', () => { /* drag visitors to tray: unplaced has visitors, ads, emails; links ads→visitors kept */ });
it('a tray card counts the classes that come with it', () => { /* text "+2 causes" on Visitors */ });
it('+ on a card adds a class that leads to it', () => { /* click "Add a class that leads to Users", pick a Data Mart: new class with a link to users */ });
it('shows the slot and no tree when there is no critical class', () => { /* criticalId null: text "Star the target metric to set the Company level critical class", all classes in the tray */ });
it('labels the critical class', () => { /* "Company level critical class" inside the Revenue card */ });
it('a member cannot drag or add', () => { /* readOnly: no draggable="true", no "Add a class that leads to" buttons */ });
it('is a tree for assistive technology', () => { /* role tree; Visitors is a treeitem with aria-level 3 */ });
```

- [ ] **Step 2: Run them and see them fail.** `npx vitest run src/value-flow/FlowBoard.test.tsx --maxWorkers=4`.
- [ ] **Step 3: Implement decisions 1 to 12.**
- [ ] **Step 4: Run `npm test` and `npm run typecheck`.** Expected: all pass.
- [ ] **Step 5: Look at it.** Run the app (`npm run dev`, see README for the fake OWOX data), open Settings, Value flow, take a screenshot into `tmp/` at `deviceScaleFactor: 2` with the pre-installed Playwright, and check the board against the spec's sketch: direction bar, tree, merged arrows, tray. Fix what differs.
- [ ] **Step 6: Commit** `feat(value-flow): tree board with drag, add and tray`.

---

### Task 4: The Flow chart draws a tree

The steps are still the default path, so the picture doesn't change yet. This task makes data, layout, queries and canvas work for any tree of steps.

**Files:**
- Modify: `src/flow/types.ts`, `fold.ts`, `layout.ts`, `FlowChart.tsx`, `FlowCanvas.tsx`, `menus.tsx`, `src/App.tsx` (where steps are built), `src/styles.css`
- Tests: `src/flow/fold.test.ts`, `layout.test.ts`, `FlowChart.test.tsx`, `FlowCanvas.test.tsx`, `fixtures.test-util.ts`

**Interfaces:**
- Consumes: nothing new.
- Produces:

```ts
// types.ts: FlowStep gains
parent: number | null;   // index in the steps array of the step its ribbons go to; null for the critical class
col: number;             // 0 is the leftmost column

// fold.ts
/** `links[i]` is the read for step i and its parent; null for the critical class and when neither is stacked. `FlowData.links[i]` are step i's ribbons to its parent. */
foldFlow(nodes: { read: NodeRead; rows: Row[] }[], links: ({ read: LinkRead; rows: Row[] } | null)[], parents: (number | null)[]): FlowData

// layout.ts
export const HEAD_H: number;   // room above each class block for its icon and metric button
export type FlowBlock = { step: number; x: number; y: number; h: number };            // y is the top of the block's nodes
export type FlowRibbon = { step: number; parent: number; /* source, target, from, to, path, tone, w0, w1 as today; `pair` is deleted */ };
export type FlowLayout = { nodes: FlowNodeBox[]; ribbons: FlowRibbon[]; bands: FlowBand[]; blocks: FlowBlock[]; height: number };
layoutFlow(a: { steps: FlowNode[][]; links: FlowLink[][]; parents: (number | null)[]; cols: number[]; collapsed: ReadonlySet<string>; xs: number[]; height?: number }): FlowLayout
// xs is per column: evenXs(max(cols) + 1, width)
```

Decisions:

1. Steps arrive sorted by `col`, then top to bottom. A column's blocks split its height evenly in that order, each with `HEAD_H` above it. Every block keeps its own scale (its nodes and gaps fill the block's height).
2. Chart height: `max(MIN_H, max over columns of sum over its blocks of (HEAD_H + max(160, nodes × PER_NODE)))`.
3. A ribbon's source end is as today. Its target end: the parent's shown children are numbered in step order; child `j` of `k` owns the band from `j / k` to `(j + 1) / k` of each target node's height. A ribbon's target width is `to × parentScale / k`, shrunk further (never stretched) when a band's ribbons add up to more than the band, with the same fit logic the code has today. A step whose parent has one child draws exactly as today.
4. A collapsed node's band is at most as wide as the room to its parent's column.
5. `nodeMenuItems` takes `root: boolean` in place of `last`: the critical class has no Collapse.
6. `FlowCanvas`: `joins[i]` and `plan.links[i]` belong to step `i` and its parent (`null` for the critical class); `linkRead(steps[i], steps[parent], …)` keeps its earlier-then-later argument order. `joinedAt(s)` looks at the step's own join and at every child's join. `collapsed` ids stay `nodeId(stepIndex, key)`.
7. Each step's icon, label and pinned card are positioned at its block: `left` from its column's x as today, `top = block.y - HEAD_H`. The head container overlays the plot. A label's max width is the column pitch less the icon and today's margins; labels in the last column face left, as today's `facesLeft` does. `FlowChart` receives the layout's blocks through a new `onLayout?: (blocks: FlowBlock[]) => void` or by `FlowCanvas` calling `layoutFlow` itself; the builder picks one and keeps a single layout call per render.
8. The screen-reader table's first column becomes the two class titles (`Visitors → Users`).
9. `App.tsx` gives each default-path step `parent: i + 1` (null for the last) and `col: i`.

- [ ] **Step 1: Write the failing tests.** Adapt the existing chain tests to pass `parents` and `cols` (a chain is `parents: [1, 2, null]`, `cols: [0, 1, 2]`) and assert their results are unchanged apart from the renamed ribbon fields and each node's `y` shifted by `HEAD_H`. Add:

```ts
// layout.test.ts: steps A (col 0), B (col 0), C (col 1); A and B both lead to C; no stacks, totals A 10, B 40, C 100; ribbons A→C to: 20, B→C to: 100
it('two classes in a column split its height', () => { const [a, b] = l.blocks; expect(a!.x).toBe(b!.x); expect(b!.y).toBeGreaterThan(a!.y + a!.h); expect(a!.h).toBeCloseTo(b!.h); });
it('each class that leads into one gets an even share of the target edge', () => {
  const c = l.nodes.find((n) => n.step === 2)!; const [ra, rb] = [l.ribbons.find((r) => r.step === 0)!, l.ribbons.find((r) => r.step === 1)!];
  expect(ra.parent).toBe(2); expect(rb.w1).toBeCloseTo(c.h / 2);          // 100 of 100, in half the edge
  expect(ra.w1).toBeCloseTo((c.h / 2) * 0.2);                             // 20 of 100: a fifth of its share, never stretched
});
it('a single cause draws as before', () => { /* parents [1, null]: w1 equals to × scale */ });

// fold.test.ts
it('folds each step against its parent', () => { /* parents [2, 2, null] with links[0], links[1] set and links[2] null: data.links[0] and [1] hold ribbons, data.links[2] is [] */ });

// FlowCanvas.test.tsx
it('reads one link per step and its parent', () => { /* steps with parents [2, 2, null], all stacked: owox was asked for 3 node reads and 2 link reads, none between step 0 and step 1 */ });
it('the critical class has no Collapse', () => { /* open a node menu on the last step: no "Collapse" */ });
```

- [ ] **Step 2: Run them and see them fail.** `npx vitest run src/flow --maxWorkers=4`.
- [ ] **Step 3: Implement** in the order `types.ts`, `fold.ts`, `layout.ts`, `FlowChart.tsx`, `menus.tsx`, `FlowCanvas.tsx`, `App.tsx`.
- [ ] **Step 4: Run `npm test` and `npm run typecheck`.** Expected: all pass.
- [ ] **Step 5: Commit** `feat(flow): the chart draws a tree of steps`.

---

### Task 5: Members choose the shown classes

**Files:**
- Create: `src/flow/shown.ts`, `src/flow/shown.test.ts`
- Modify: `src/flow/types.ts`, `prefs.ts`, `steps.ts`, `menus.tsx`, `FlowMenu.tsx`, `FlowCanvas.tsx`, `src/ui/Canvas.tsx`, `src/App.tsx`, `src/styles.css`
- Tests: `src/flow/prefs.test.ts`, `steps.test.ts`, `menus.test.tsx`, `FlowMenu.test.tsx`, `FlowCanvas.test.tsx`, `src/App.flow.test.tsx`

**Interfaces:**
- Consumes: `depths`, `boardOrder`, `leadsTo`, `defaultPath` from `tree.ts`; `criticalClass` from `rules.ts`; `joinOf` from `flow/join`; `defaultMetric` from `flow/steps`; `FlowStep.parent` and `.col` from Task 4.
- Produces:

```ts
// types.ts: FlowPrefs gains
shown: string[] | null;   // entity Data Mart ids; null: the member hasn't chosen. EMPTY_FLOW.shown is null.

// shown.ts. Every id in and out is an entity Data Mart id (the model's class id).
export interface ShownCtx {
  flow: FlowSettings; goal: ProjectSettingsV5['goal']; model: Model; visibleIds: ReadonlySet<string> | null;
  details: ReadonlyMap<string, MartDetail> | undefined; blendables: ReadonlyMap<string, Blendable> | undefined;
}
export interface Arranged { ids: string[]; parent: (number | null)[]; col: number[] }
/** The shown classes sorted by column (the count of shown classes on the way to the critical class, critical rightmost), then board order. */
arrange(shown: string[], ctx: ShownCtx): Arranged
/** The default path's Data Marts (see the spec, "Which classes are shown"); [] when there is no critical class or it can't be a step. */
defaultShown(ctx: ShownCtx): string[]
/** The member's list checked against the tree: the critical class is always in it; a class that fails a check is dropped and named. Fewer than 2 left: the default. */
resolveShown(saved: string[] | null, ctx: ShownCtx): { ids: string[]; dropped: string[] }
/** Why a class can't be added to `shown`, or null. */
addProblem(shown: string[], id: string, ctx: ShownCtx): string | null
/** Why a class can't be removed from `shown`, or null. */
removeProblem(shown: string[], id: string, ctx: ShownCtx): string | null
/** The tree's classes that aren't shown, in board order, for the Add menu. */
addOptions(shown: string[], ctx: ShownCtx): { id: string; name: string; depth: number; problem: string | null }[]
/** Why the Flow button is off, or null. Replaces steps.ts's flowBlocker (deleted, with stepOrder). */
flowBlocker(a: { range: boolean; ctx: ShownCtx | null }): string | null

// FlowMenu.tsx: the action item gains
{ kind: 'action'; label: string; icon: LucideIcon; hint?: string; disabled?: boolean; indent?: number; onSelect: () => void }

// FlowCanvas.tsx
export interface FlowTreeControls { options: ReturnType<typeof addOptions>; onAdd: (id: string) => void; removeProblem: (id: string) => string | null; onRemove: (id: string) => void; dropped: string[] }
// FlowCanvasProps gains `tree: FlowTreeControls`
export function AddClassButton(props: { tree: FlowTreeControls }): ReactNode   // the toolbar's "+ Add class"
```

Decisions (spec, "Flow view"):

1. A class "can be a step" when, in this order: it is placed in the tree; the model has it and `visibleIds` (when set) has it and `details` (when set) has it; `defaultMetric` (when `details` is set) isn't null. Hints, exact: `` `${name} isn't on the canvas` `` (not in the model), `` `You don't have access to ${name}` `` (not visible, or no detail), `` `${name} has no metric a flow can add up` ``.
2. The join check applies to a set of shown classes: for every shown class but the critical one, `joinOf(class, nearestShown, blendables)` isn't null (skipped while `blendables` is undefined). Nearest shown class: follow `leadsTo` until a shown class.
3. `addProblem` order: `` `A flow takes up to ${FLOW_MAX} classes` `` at 8 shown; then decision 1's hint; then the join check on `shown + id`. On a failing pair `(a, b)`: when some class strictly between them on the tree path, added too, would make the whole set pass, `` `${a} and ${b} have no relationship. Show ${between} to connect them` `` (the first such class walking from `a` toward `b`); else `` `${a} and ${b} have no relationship, so the flow can't join them` ``. `a` is the class farther from the critical class.
4. `removeProblem`: `` `A flow needs ${FLOW_MIN} or more classes` `` when 2 are shown; then the join check on `shown - id`, with decision 3's two texts.
5. `resolveShown`: start from the critical class; add each saved id in order when it can be a step and the cap allows; then, while some shown class fails the join check, drop it (the class farther from the critical class) and add its name to `dropped`. `dropped` also names saved classes that can't be steps. Ids the flow no longer has drop silently. `saved === null`: `{ ids: defaultShown(ctx), dropped: [] }`.
6. `defaultShown` uses `defaultPath` with `canStep = (cls, toward) => canBeStep(cls) && (toward === null || joins(cls, toward))` and `FLOW_MAX`.
7. `flowBlocker`, first failure wins: `'Pick a date range to see a flow'`; `ctx === null` or no saved flow: `"An admin hasn't set up the value flow yet"`; no critical class: `'The value flow has no Company level critical class yet'`; the critical class can't be a step: decision 1's hint for it; nothing leads to it: `` `Nothing leads to ${name} yet` ``; `resolveShown(null…)` has fewer than 2: the first cause's decision 1 hint, else `` `${cause} and ${name} have no relationship, so the flow can't join them` ``.
8. `readFlowPrefs`: `shown` is the saved array's strings without repeats, cut to `FLOW_MAX`; anything else is null. `cleanFlowPrefs` doesn't touch `shown`. Step metric, Stack by, collapsed nodes and rules of a class that isn't shown are kept.
9. `App.tsx`: build `ctx` from the saved flow, `setup.settings.goal`, the model, `visible`, `detailsNow`, `blendablesNow`. `const { ids, dropped } = resolveShown(flowPrefs.shown, ctx)`, `arrange(ids, ctx)`, then `resolveStep` per id with `parent` and `col` from `arrange`. `onAdd(id)` saves `shown: [...ids, id]`; `onRemove(id)` saves `shown: ids.filter((x) => x !== id)` (both write the resolved list, so a null `shown` becomes explicit on the first change).
10. **Toolbar:** `Canvas.tsx` renders `<AddClassButton>` after the rule chips when the flow is on. The button is `+ Add class`, `aria-haspopup="menu"`; its `FlowMenu` (label `Add a class`) has one action item per `addOptions` entry with `indent: depth`, `disabled` and `hint` from `problem`. With no options the button is disabled with the title `Every class of the value flow is shown`.
11. **Step menu:** `stepMenuItems` gets `remove?: { problem: string | null; onSelect: () => void }` and appends `{ kind: 'action', label: 'Remove from flow', icon: X, disabled: !!problem, hint: problem ?? undefined, onSelect }`. `FlowCanvas` omits `remove` for the critical class.
12. A disabled action item: `aria-disabled`, `data-dim`, a click does nothing and keeps the menu open, its hint shows as for radios.
13. **Dropped note:** when `tree.dropped` isn't empty, the flow notes show `` `Not shown any more: ${dropped.join(', ')}` ``.

- [ ] **Step 1: Write the failing tests.** `shown.test.ts` uses the Task 1 example tree over a fixture model where every class is on the canvas and `blendables` join `ads–visitors`, `emails–visitors`, `visitors–users`, `users–revenue`, `visitors–revenue`, `partners–revenue` (and not `ads–users`, `ads–revenue`, `emails–users`, `emails–revenue`).

```ts
it('the default is the first branch to a leaf', () => { expect(defaultShown(ctx)).toEqual(['revenue', 'users', 'visitors', 'ads']); });
it('arrange counts columns among the shown classes only', () => {
  expect(arrange(['revenue', 'visitors', 'partners', 'emails'], ctx)).toEqual({ ids: ['emails', 'visitors', 'partners', 'revenue'], parent: [1, 3, 3, null], col: [0, 1, 1, 2] });
});
it('a middle class may be absent', () => { expect(removeProblem(['revenue', 'users', 'visitors'], 'users', ctx)).toBeNull(); expect(arrange(['revenue', 'visitors'], ctx).parent).toEqual([1, null]); });
it('refuses a removal that leaves a pair with no relationship', () => { expect(removeProblem(['revenue', 'users', 'visitors', 'ads'], 'visitors', ctx)).toBe("Ad campaigns and Users have no relationship, so the flow can't join them"); });
it('names the class that would connect an added one', () => { expect(addProblem(['revenue', 'users'], 'ads', ctx)).toBe('Ad campaigns and Users have no relationship. Show Visitors to connect them'); });
it('refuses a ninth class', () => { /* a ctx with 9 chained classes, 8 shown */ expect(addProblem(eight, 'c9', wide)).toBe('A flow takes up to 8 classes'); });
it('refuses the last removal', () => { expect(removeProblem(['revenue', 'users'], 'users', ctx)).toBe('A flow needs 2 or more classes'); });
it('addOptions lists the tree in board order with depth, never unplaced classes', () => { expect(addOptions(['revenue', 'users'], ctx).map((o) => [o.name, o.depth])).toEqual([['Visitors', 2], ['Ad campaigns', 3], ['Emails', 3], ['Partners', 1]]); });
it('a saved list keeps what still holds and names what dropped', () => {
  expect(resolveShown(['visitors', 'gone', 'tickets', 'ads', 'users'], noAdsJoin)).toEqual({ ids: ['revenue', 'visitors', 'users'], dropped: ['Support tickets', 'Ad campaigns'] });
});
it('a saved list with one class left falls back to the default', () => { expect(resolveShown(['gone'], ctx).ids).toEqual(defaultShown(ctx)); });
it('flowBlocker names what is missing', () => {
  expect(flowBlocker({ range: false, ctx })).toBe('Pick a date range to see a flow');
  expect(flowBlocker({ range: true, ctx: null })).toBe("An admin hasn't set up the value flow yet");
  expect(flowBlocker({ range: true, ctx: { ...ctx, goal: null } })).toBe('The value flow has no Company level critical class yet');
  expect(flowBlocker({ range: true, ctx: onlyRevenue })).toBe('Nothing leads to Revenue yet');
  expect(flowBlocker({ range: true, ctx: hiddenRevenue })).toBe("You don't have access to Revenue");
  expect(flowBlocker({ range: true, ctx })).toBeNull();
});

// prefs.test.ts
it('reads shown, and null when it is absent or malformed', () => { expect(readFlowPrefs({ v: 1, shown: ['a', 'a', 3, 'b'] }).shown).toEqual(['a', 'b']); expect(readFlowPrefs({ v: 1 }).shown).toBeNull(); expect(readFlowPrefs({ v: 1, shown: 'a' }).shown).toBeNull(); });

// menus.test.tsx
it('the step menu ends with Remove from flow, dimmed with its reason');
it('the critical class has no Remove from flow');

// FlowMenu.test.tsx
it('a disabled action does nothing and keeps the menu open');
it('an indented action is indented');

// App.flow.test.tsx
it('+ Add class adds a class from the tree and saves the member choice');       // saved preferences doc has shown with the new id
it('Remove from flow removes the step');
it('a saved choice that no longer joins drops with a note');                     // text "Not shown any more: Ad campaigns"
it('the Flow button is off until a class leads to the critical class');
```

- [ ] **Step 2: Run them and see them fail.** `npx vitest run src/flow src/App.flow.test.tsx --maxWorkers=4`.
- [ ] **Step 3: Implement** `shown.ts`, then prefs, menus, `FlowMenu`, `FlowCanvas`, `Canvas`, `App`. Delete `stepOrder` and the old `flowBlocker` from `steps.ts` and move their tests' still-valid cases to `shown.test.ts`.
- [ ] **Step 4: Run `npm test` and `npm run typecheck`.** Expected: all pass.
- [ ] **Step 5: Look at it.** Run the app with a tree that has two branches, add a class from the second branch, skip a middle class, and take a screenshot into `tmp/` at `deviceScaleFactor: 2`. Check that two classes share a column with their own icons, that the ribbons share the target's edge, and that no gap marks the skipped class. Fix what differs.
- [ ] **Step 6: Commit** `feat(flow): members add and remove classes of the value tree`.

---

### Task 6: All metrics and dimensions, recommended first

**Files:**
- Modify: `src/flow/steps.ts`, `menus.tsx`, `FlowMenu.tsx`, `prefs.ts`, `FlowCanvas.tsx`, `src/App.tsx`
- Tests: `src/flow/steps.test.ts`, `menus.test.tsx`, `FlowMenu.test.tsx`, `prefs.test.ts`

**Interfaces:**
- Consumes: `FlowClass` with `metrics[].recommended` and `dimensions` from Task 2.
- Produces:

```ts
// steps.ts
export interface MetricOption { id: string; metric: FlowMetric; label: string; hint?: string; recommended: boolean }
export interface MetricOptions { offered: MetricOption[]; others: { id: string; label: string; hint: string }[] }
/** `cls` is the class's entry in the saved value flow; without it the card's metrics are listed, as before. */
metricOptions(classId: string, model: Model, detail: MartDetail | undefined, cls?: FlowClass, martTitle?: (id: string) => string): MetricOptions
defaultMetric(classId: string, model: Model, detail: MartDetail | undefined, cls?: FlowClass): FlowMetric | null
resolveStep(classId: string, prefs: FlowStepPrefs | undefined, model: Model, detail: MartDetail | undefined, cls?: FlowClass): FlowStep | null   // Task 5 adds parent and col after this call
/** The class's recommended dimensions that the Data Mart still has, in the admin's order. */
recommendedStacks(detail: MartDetail | undefined, cls: FlowClass | undefined): StackField[]

// FlowMenu.tsx: a new item kind
{ kind: 'expand'; label: string; items: FlowMenuItem[] }
```

Decisions (spec, "Metric and Stack by menus"):

1. With `cls`, `metricOptions` lists, in this order: the built-in count (the model's `isUniqueCount` metric of the class, `recommended: true`, as `{ kind: 'uniqueCount' }`), then `cls.metrics` in their order. A flow metric whose id is the built-in count's id is that count and isn't listed twice. A flow metric whose `fact.martId` is the entity Data Mart is offered when its `fact.measure.fn` is `SUM` or `COUNT_DISTINCT`, else it goes to `others` with the hint `No Sum or Count unique`. A metric read from another Data Mart goes to `others` with `` `Read from ${martTitle(id)}, not available in the flow yet` ``.
2. A metric's label and hint: when the model has the metric (it is on the card), exactly as today (`cardMetricName`); else `FlowMetric.name`, with the field's description as the hint.
3. `resolveStep` takes `measure` and `dateField` from the model's metric when it is on the card, else from the flow metric's `fact`. `unit` follows today's rule with the flow metric's name.
4. `defaultMetric` with `cls`: the first offered option that is `recommended` and isn't the built-in count; else today's default (the card's key metric when offered, else the first offered).
5. `cleanFlowPrefs(p, model, details, flow?: FlowSettings | null)` checks a step's metric against `metricOptions(…, cls)`.
6. **Metric menu.** "Has recommended" means some offered option other than the built-in count is `recommended`. Without: every offered option, then `others` dimmed under a separator, and no "Show all" (as today). With: the recommended options and the checked option when it isn't among them, then `{ kind: 'expand', label: 'Show all', items: [the other offered options, then others dimmed] }`. When nothing is left for "Show all", it is omitted.
7. **Stack by menu.** `No stacking` first. When `recommendedStacks` is empty: every `stackOptions` field, as today. Else the recommended fields, the checked field when it isn't among them, then `{ kind: 'expand', label: 'Show all', items: [the other fields] }`, omitted when empty.
8. **`expand` in `FlowMenu`:** a `menuitem` with `aria-expanded="false"`. A click, Enter or Space keeps the menu open, replaces the item with a separator and its `items` in the same list, and moves focus to the first of them. Arrow keys then run over the whole list.
9. The pinned card's `pickFor` is unchanged: `keyMetric` is set only when the step's metric is on the card.
10. `App.tsx` passes each step's `FlowClass` (found by `entityMartId`) to `resolveStep`, and the saved flow to `cleanFlowPrefs`. `stepMenuItems` gets `cls?: FlowClass` and `martTitle` and passes them on.

- [ ] **Step 1: Write the failing tests.**

```ts
// steps.test.ts: class Users with card metrics [count, Revenue(SUM, on card)], flow metrics [count, Revenue, Signups(SUM, not on card, recommended), Rate(AVG), Spend(SUM, read from Ad costs)], dimensions ['channel', 'gone']
it('lists the count, then every metric of the class from Settings', () => {
  const o = metricOptions('users', model, detail, cls, title);
  expect(o.offered.map((x) => [x.label, x.recommended])).toEqual([['Users', true], ['Revenue', false], ['Signups', true]]);
  expect(o.others).toEqual([{ id: rateId, label: 'Rate', hint: 'No Sum or Count unique' }, { id: spendId, label: 'Spend', hint: 'Read from Ad costs, not available in the flow yet' }]);
});
it('a step defaults to the first recommended metric', () => { expect(defaultMetric('users', model, detail, cls)).toEqual({ kind: 'metric', metricId: signupsId }); });
it('resolves a step on a metric that is not on the card', () => { expect(resolveStep('users', { metric: { kind: 'metric', metricId: signupsId } }, model, detail, cls)).toMatchObject({ measure: { field: 'signups', fn: 'SUM' }, dateField: 'created_at', metricLabel: 'Signups', unit: 'Signups' }); });
it('without a flow class it lists the card metrics as before', () => { expect(metricOptions('users', model, detail).offered.map((x) => x.label)).toEqual(['Users', 'Revenue']); });
it('recommendedStacks keeps the admin order and drops a field that is gone', () => { expect(recommendedStacks(detail, cls).map((f) => f.path)).toEqual(['channel']); });

// menus.test.tsx
it('Metric lists recommended first, then Show all with the rest', () => { /* items: Users, Signups, expand "Show all" [Revenue, Rate (disabled), Spend (disabled)] */ });
it('Metric keeps the current choice visible when it is not recommended', () => { /* prefs on Revenue: Users, Signups, Revenue (checked), Show all [Rate, Spend] */ });
it('Metric has no Show all when the class recommends nothing', () => { /* cls without recommended: flat list as today */ });
it('Stack by lists recommended dimensions first, then Show all', () => { /* No stacking, Channel, expand "Show all" [the other fields] */ });
it('Stack by has no Show all when every recommended dimension is gone', () => { /* dimensions ['gone']: flat list */ });

// FlowMenu.test.tsx
it('Show all opens in place and keeps the menu open', () => { /* click "Show all": the menu is still in the document, its items are listed, focus is on the first of them, "Show all" is gone */ });

// prefs.test.ts
it('keeps a step on a metric that is in Settings but not on the card', () => { expect(cleanFlowPrefs(p, model, details, flow)).toBe(p); });
```

- [ ] **Step 2: Run them and see them fail.** `npx vitest run src/flow --maxWorkers=4`.
- [ ] **Step 3: Implement** `steps.ts`, `FlowMenu.tsx`, `menus.tsx`, `prefs.ts`, then the call sites.
- [ ] **Step 4: Run `npm test`, `npm run typecheck` and `npm run build`.** Expected: all pass.
- [ ] **Step 5: Commit** `feat(flow): all class metrics and dimensions, recommended first`.

---

### Task 7: Documents

**Files:**
- Modify: `README.md` (only where it describes the Value flow tab or the Flow view), `docs/superpowers/specs/2026-12-17-value-flow-design.md` (one line under the title: `Revised 2026, Dec 21 by [Value tree](2026-12-21-value-tree-design.md): stage columns are gone and members choose the Flow view's classes.`)

- [ ] **Step 1:** `grep -n -i "stage\|column\|value flow\|Flow" README.md` and rewrite the lines the change made wrong. Add nothing new.
- [ ] **Step 2:** Add the line to the Dec 17 spec.
- [ ] **Step 3:** `npm test` and `npm run build` pass.
- [ ] **Step 4: Commit** `docs: value tree replaces stage columns`.
