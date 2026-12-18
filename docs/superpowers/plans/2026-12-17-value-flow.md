# Value flow implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Settings tab, Value flow, where an admin defines classes, their metrics (fact, plan, forecast) and cause-and-effect links from cost to profit; the Sankey (Flow) takes its steps from it.

**Architecture:** A new `flow` key in the project settings doc (still `v: 5`). Pure modules in `src/value-flow/` parse, check, propose and write it back into the legacy keys the canvas reads. `useSetup` stages flow edits next to Setup picks, so one Save, Discard and unsaved-changes guard cover both tabs. The editor is hand-drawn SVG plus HTML, no new dependency.

**Tech Stack:** React 19, TypeScript 5.9, Vitest 4 with happy-dom and Testing Library, lucide-react.

**Spec:** `docs/superpowers/specs/2026-12-17-value-flow-design.md`. Visual reference: `tmp/flow-draft/index.html` and `tmp/flow-draft/value-flow-draft.png` (local, gitignored).

## Global constraints

1. No new dependencies.
2. Tests: `npx vitest run --maxWorkers=4 <path>`; the full suite is `npm test`. Never run Vitest without `--maxWorkers=4`. Also `npm run typecheck`.
3. Copy is sentence case, plain words, no em dashes. Tab name: "Value flow". Default stages: Cost, Reach, Contacts and users, Opportunities and customers, Profit.
4. Only project admins edit; members see everything read-only.
5. Colors come from the existing CSS tokens in `src/styles.css` (light and dark). New CSS goes in `src/styles.css` with a `gy-vf-` prefix.
6. Keyboard: every action reachable without a pointer; visible focus.
7. Commit after each task; messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review focus

1. A saved flow whose entity Data Mart, fact field or plan field was later deleted or renamed: the tab still opens, the class shows a warning, Save still works (tests in Task 2 and Task 4).
2. Opening Value flow on a project with no `flow` key and pressing Save without edits leaves `deriveModel` output (goal, classes, edges, metrics) unchanged (test in Task 2).
3. A rolled-back reader: `readSetup` on a doc with `flow` keeps every other key, and `saveSetup` with settings lacking `flow` keeps the stored `flow` (test in Task 1).
4. Setup picks and flow edits staged together: Discard drops both, the change count sums both, a Setup goal pick after a ★ edit wins and the flow's ★ follows the goal (test in Task 3).
5. A member (not admin) can't stage a flow edit through any control, and the Sankey with fewer than 2 steps on the model is disabled with its tooltip (tests in Task 4 and Task 6).

---

### Task 1: Flow types and storage

**Files:**
- Create: `src/value-flow/types.ts`, `src/value-flow/store.ts`, `src/value-flow/store.test.ts`
- Modify: `src/types.ts` (`ProjectSettingsV5` gets `flow?: FlowSettings | null`), `src/store/settings.ts` (`readSetup` reads `flow`; `EMPTY_SETUP.flow = null`), `src/store/settings.test.ts`

**Interfaces:**
- Produces (`src/value-flow/types.ts`):
  ```ts
  export interface FlowStage { id: string; name: string }
  export type FlowForecast = { kind: 'trend' } | { kind: 'mart'; def: ForecastDef } | null;
  export interface FlowMetric { id: string; name: string; fact: MetricChoice; plan: PlanDef | null; forecast: FlowForecast; format: MetricFormat; currency: string | null; onCard: boolean }
  export interface FlowClass { id: string; name: string; entityMartId: string; stageId: string; order: number; metrics: FlowMetric[] }
  export interface FlowLink { id: string; from: { classId: string; metricId: string }; to: { classId: string; metricId: string }; name: string }
  export interface FlowSettings { stages: FlowStage[]; classes: FlowClass[]; links: FlowLink[] }
  export const DEFAULT_STAGES: readonly string[] = ['Cost', 'Reach', 'Contacts and users', 'Opportunities and customers', 'Profit'];
  export const ON_CARD_MAX = 3;
  ```
  `FlowMetric.id` is `metricId(fact.martId, fact.measure)` from `src/model/derive.ts`.
- Produces (`src/value-flow/store.ts`): `readFlow(raw: unknown): FlowSettings | null` (drops malformed items, keeps valid ones; returns null when `stages` has fewer than 2 valid entries); `newId(prefix: string): string` (stable random id, e.g. `cls_` + 8 base36 chars).
- Note: `MetricChoice`, `PlanDef`, `ForecastDef` parsing already exists privately in `src/store/settings.ts`; export `choiceOf` and `planOf` from there and reuse them, don't duplicate.

- [ ] Step 1: Tests in `store.test.ts`: `readFlow` round-trips a full valid flow; drops a class without `entityMartId`, a metric with a bad `fact`, a link whose `from.classId` isn't a class; returns null for `undefined` and for one stage. In `settings.test.ts`: `readSetup({v:5, flow: valid})` has `flow` equal to it; `saveSetup` with `next` lacking `flow` keeps the stored `flow` in the written doc (assert on the fake collection's put).
- [ ] Step 2: Run `npx vitest run --maxWorkers=4 src/value-flow src/store`; expect failures.
- [ ] Step 3: Implement. In `saveSetup`, when `next.flow === undefined`, keep `raw.flow`.
- [ ] Step 4: Re-run; expect pass. `npm run typecheck` passes.
- [ ] Step 5: Commit `feat(value-flow): flow settings types and storage`.

### Task 2: Rules, proposal and write-back

**Files:**
- Create: `src/value-flow/rules.ts`, `src/value-flow/propose.ts`, `src/value-flow/writeBack.ts`, and a `.test.ts` for each
- Uses fixtures from `src/test/fixtures.ts` (extend there if a helper for a `Graph` is missing)

**Interfaces:**
- Consumes: Task 1 types; `Graph`, `MartNode` (`src/model/graph-load.ts`, `src/model/graph.ts`); `singleKey` (`src/model/core.ts`); `primaryKeyPaths`; `aliasOf` (`src/flow/join.ts`) or `availableSources` directly.
- Produces (`rules.ts`):
  ```ts
  export function entityCandidates(graph: Graph, flow: FlowSettings, exceptClassId?: string): MartNode[]   // R1 + R2: single key, not used by another class
  export function factMarts(entityMartId: string, graph: Graph): string[]          // R3: entity first, then every Data Mart reachable through availableSources, transitively, accessible only
  export function linkProblem(flow: FlowSettings, fromClassId: string, toClassId: string): string | null // R4/R5; null when allowed. Copy: "Links go to the right, or down inside a column" / "This link would make a loop" / "These classes are already linked"
  export type FlowWarning = { classId: string | null; metricId?: string; text: string };
  export function flowWarnings(flow: FlowSettings, graph: Graph, goal: ProjectSettingsV5['goal']): FlowWarning[] // R3, R6, R7, R8, plus "The main canvas shows the first 7 classes; not shown: <names>"
  export function stepClassIds(flow: FlowSettings): string[]  // classes sorted by stage index, then order
  ```
- Produces (`propose.ts`): `proposeFlow(s: ProjectSettingsV5, graph: Graph): { flow: FlowSettings; skipped: string[] }` (spec "Defaults on first open" and write-back rule 6; `skipped` are Data Mart titles).
- Produces (`writeBack.ts`):
  ```ts
  export interface FlowDraft { flow: FlowSettings; target: string | null }   // target: a FlowMetric id or null
  export function targetOf(flow: FlowSettings, goal: ProjectSettingsV5['goal']): string | null // the flow metric whose fact equals goal (martId, measure)
  export function applyFlow(s: ProjectSettingsV5, d: FlowDraft): ProjectSettingsV5
  ```
  `applyFlow` follows spec "Write-back to the legacy keys" 1 to 4: sets `flow`; merges `classes[entityMartId]` (`shown` = onCard metrics whose `fact.martId === entityMartId`, at most 3; `keyMetricId` = first onCard metric id or the existing one when still present); sets `plans[id]` and `formats[id]` for every flow metric; `coreClasses` = entity Data Marts of non-target classes in `stepClassIds` order, cut to 7, keeping saved core ids that belong to no flow class only if they aren't classes removed by this draft (a removed class's mart is dropped from `coreClasses`). When `target` is a metric whose `fact.martId` is its class's entity Data Mart and `fact.dateField` is set, `goal` becomes `{ ...metric.fact, alias: metric.name, plan: metric.plan }`.

- [ ] Step 1: Tests, with these names and assertions:
  - `entityCandidates excludes marts without exactly one key and marts used by another class`
  - `factMarts lists the entity mart first and follows joins transitively, skipping inaccessible ones`
  - `linkProblem refuses right-to-left, upward in the same column, duplicates and loops; allows same-column downward`
  - `flowWarnings names a missing fact field, a target outside the last stage, an empty first stage, and an 8th class`
  - `proposeFlow puts the goal mart in Profit and core classes in the middle stage with their shown metrics, plans and formats; skips a core mart without a single key and names it`
  - `applyFlow(s, proposeFlow(s)) leaves deriveModel goal, classes, edges and metrics unchanged` (compare everything but `inputHash`, using a fixture graph with a goal, 3 core classes, shown metrics, plans and formats)
  - `applyFlow drops a removed class's mart from coreClasses and keeps unrelated classes entries`
  - `applyFlow sets goal from target, plan included; a joined-mart metric never becomes goal`
- [ ] Step 2: Run `npx vitest run --maxWorkers=4 src/value-flow`; expect failures.
- [ ] Step 3: Implement the three modules.
- [ ] Step 4: Re-run; expect pass. Typecheck passes.
- [ ] Step 5: Commit `feat(value-flow): rules, proposal and write-back`.

### Task 3: Stage flow edits in useSetup

**Files:**
- Modify: `src/setup/useSetup.ts`, `src/setup/useSetup.test.tsx`

**Interfaces:**
- Consumes: Task 1 and Task 2.
- Produces: `useSetup` returns, besides `props`, `settings`, `reload`, a `valueFlow: ValueFlowState | null` (null until loaded):
  ```ts
  export interface ValueFlowState {
    draft: FlowDraft;                 // staged or saved; on first open with no saved flow, the proposal
    saved: FlowSettings | null;
    graph: Graph;
    model: Model | null;              // derived from the current draft settings
    skipped: string[];                // from proposeFlow, shown as a notice
    readOnly: boolean;
    edit: (next: FlowDraft) => void;  // admin only; ignored while saving
  }
  ```
- Behaviour: a `flowDraft` state next to `picks`. The effective draft settings are `applyFlow(replay(...).settings, flowDraft)` when `flowDraft` is set. When the Setup goal is changed by a pick, the next `ValueFlowState.draft.target` is `targetOf(flow, newGoal)`. `props.dirty` = valid picks + `flowChanges(saved, flowDraft)` where `flowChanges` counts added, removed or changed classes, links and stages (export it from `writeBack.ts`, test it there). The proposal on first open counts as changes. Save writes the combined settings in one `runAction({kind:'set'})`; Discard clears picks and `flowDraft`. Conflicts behave as today.

- [ ] Step 1: Tests: `a flow edit counts in dirty and Discard drops it`; `Save writes flow and its write-back with Setup picks in one put`; `a Setup goal pick moves the flow target`; `a member's edit is ignored`; `a project without flow proposes one and dirty counts it`.
- [ ] Step 2: Run `npx vitest run --maxWorkers=4 src/setup/useSetup.test.tsx`; expect failures.
- [ ] Step 3: Implement.
- [ ] Step 4: Re-run the file and `src/App.leave.test.tsx`; expect pass. Typecheck passes.
- [ ] Step 5: Commit `feat(value-flow): stage flow edits with Setup`.

### Task 4: The Value flow canvas

**Files:**
- Create: `src/value-flow/ValueFlowTab.tsx`, `src/value-flow/FlowBoard.tsx` (columns, cards, arrows), `src/value-flow/ValueFlowTab.test.tsx`
- Modify: `src/styles.css`

**Interfaces:**
- Consumes: `ValueFlowState` (Task 3), `linkProblem`, `flowWarnings`, `stepClassIds` (Task 2), `MartIcon`.
- Produces: `export function ValueFlowTab(props: { state: ValueFlowState; martIcons: Record<string, string | null>; panel: (classId: string, close: () => void) => ReactNode }): JSX.Element`. The `panel` render prop is filled by Task 5; until then tests pass a stub.
- What it draws matches the draft image: toolbar ("+ Add class", hint line, legend), stage columns with name and number and a column menu (Rename, Add column after, Remove when empty), class cards (name, entity Data Mart icon, title, "ID <field>", metric lines with three dots: fact, plan, forecast; hollow when unset; ★ on the target), SVG arrows with name pills (curved across columns, straight down inside a column), the warnings (orange dashed border on a class with a warning, text in the card; flow-level warnings above the columns), the `skipped` notice.
- Interactions: click or Enter on a card selects it and shows `panel(classId)` on the right; Escape closes. Drag from a card's right-edge handle to another card creates a link with the from/to class's first metrics and name `"<from metric> → <to metric>"`, refused with `linkProblem` text as a tooltip/live region. Drag a card to another column or position moves it (updates `stageId` and `order`). "+ Add class" in a column opens a picker of `entityCandidates` and adds a class named after the Data Mart, with its unique-count metric as the first metric (fact: `COUNT_DISTINCT` of the key, date field as `uniqueCountMetric` picks it).
- Read-only: no handles, no add buttons, no column menus; cards still open the panel.

- [ ] Step 1: Tests: `draws a column per stage and a card per class in order`; `draws one arrow per link with its name`; `a card with a missing fact field shows its warning`; `adding a class lists only entity candidates`; `a refused link announces why and changes nothing`; `moving a card to another column calls edit with new stageId and order`; `members see no add buttons or handles`.
- [ ] Step 2: Run `npx vitest run --maxWorkers=4 src/value-flow/ValueFlowTab.test.tsx`; expect failures.
- [ ] Step 3: Implement. Pointer drag via pointer events on the handle; the keyboard path for links is in the panel (Task 5); the keyboard path for moving is the panel's Stage field and "Move up/down".
- [ ] Step 4: Re-run; expect pass. Typecheck passes.
- [ ] Step 5: Commit `feat(value-flow): editor canvas`.

### Task 5: The class panel

**Files:**
- Create: `src/value-flow/ClassPanel.tsx`, `src/value-flow/ClassPanel.test.tsx`
- Modify: `src/styles.css`

**Interfaces:**
- Consumes: `ValueFlowState`, `factMarts`, `entityCandidates`, `linkProblem`, `targetOf`; field helpers in `src/setup/recommend/fields.ts` (`numericFields`, `dateCandidates`, `kindFor`, `formatFor`); `OptionSearch` for long lists; `flattenFields`.
- Produces: `export function ClassPanel(props: { state: ValueFlowState; classId: string; onClose: () => void }): JSX.Element`.
- Content, top to bottom, as in the draft: class name (text input), entity Data Mart (picker of `entityCandidates(..., classId)`; changing it drops metrics whose fact Data Mart is not in the new `factMarts`, after a confirm), Stage (select) with "Move up" and "Move down", "Leads to" (each link: target class, metric pair, rename, remove; "+ Add link": target class select limited to those `linkProblem` allows, then from-metric and to-metric selects), Metrics (each: name, Fact = Data Mart from `factMarts` + field + aggregation + date field; Plan = plan Data Mart + field + date field + shape, or Not set; Forecast = Trend of the fact, a Data Mart field, or Not set; Format and currency; On the card checkbox, at most 3; ★ Target button, enabled only when the fact Data Mart is the entity Data Mart and it has a date field; Remove), "+ Add metric", and "Remove class" (also removes its links).
- A metric read from a joined Data Mart shows the note "Shows on the main canvas once the flow view ships".
- Every change calls `state.edit` with the whole next `FlowDraft`.

- [ ] Step 1: Tests: `renaming the class edits the draft`; `fact Data Mart options are the entity mart and its joined marts only`; `the star is disabled for a joined-mart metric and sets target otherwise`; `a fourth On the card is disabled`; `Add link offers only allowed targets and stores the metric pair`; `Remove class removes its links`; `read-only shows values as text`.
- [ ] Step 2: Run `npx vitest run --maxWorkers=4 src/value-flow/ClassPanel.test.tsx`; expect failures.
- [ ] Step 3: Implement.
- [ ] Step 4: Re-run; expect pass. Typecheck passes.
- [ ] Step 5: Commit `feat(value-flow): class panel`.

### Task 6: Settings tab and Setup trim

**Files:**
- Modify: `src/ui/SettingsPage.tsx` (+ test), `src/App.tsx`, `src/App.leave.test.tsx`, `src/setup/rows.ts`, `src/setup/rows/core.ts`, `src/setup/rows/metrics.ts`, `src/setup/catalog.ts`, `src/setup/rows.test.ts`, `src/ui/SetupTab.tsx` (+ test)

**Interfaces:**
- Consumes: `ValueFlowTab`, `ClassPanel`, `ValueFlowState`, `stepClassIds`.
- Settings: `SettingsTab` = `'general' | 'setup' | 'value-flow' | 'schedules'`, label "Value flow", order General, Setup, Value flow, Schedules. Save and Discard in the header show on both Setup and Value flow (`SetupSaveControls`).
- Setup: drop the `core.classes` row and the per-class `class.key`, shown and per-metric plan and format rows from `metricRows` (keep `ratioRows`). Add one row at the top of the metrics block, `valueflow.summary`, title "Classes and metrics", current value "<n> classes, <m> links, <k> metrics without a plan", with one option "Open Value flow" that switches the tab (a new `Action` kind `{ kind: 'tab'; tab: 'value-flow' }` handled in `SetupTab` via an `onTab` prop; it never stages a pick).

- [ ] Step 1: Tests: `SettingsPage shows Value flow between Setup and Schedules with Save and Discard`; `Setup has no core class or class metric rows and shows the Classes and metrics summary that opens Value flow`; `the unsaved guard counts flow edits` (App.leave).
- [ ] Step 2: Run `npx vitest run --maxWorkers=4 src/ui src/setup src/App.leave.test.tsx`; expect failures.
- [ ] Step 3: Implement, wiring `useSetup().valueFlow` into `SettingsPage` in `App.tsx`.
- [ ] Step 4: Re-run; `npm run typecheck` passes.
- [ ] Step 5: Commit `feat(value-flow): Settings tab and Setup trim`.

### Task 7: Sankey steps from the value flow, and release 0.8.0

**Files:**
- Modify: `src/flow/steps.ts` (+ test), `src/flow/types.ts`, `src/flow/prefs.ts` (+ test), `src/flow/FlowCanvas.tsx` (+ test), `src/ui/Canvas.tsx`, `src/ui/OntologyCard.tsx`, `src/App.tsx` (+ `App.flow.test.tsx`, `App.test.tsx`), `README.md`, `package.json`, `package-lock.json` (version only)

**Interfaces:**
- Consumes: `stepClassIds` (Task 2), the saved `settings.flow` from `useSetup().settings`.
- Sankey: `stepOrder(model: Model, flow: FlowSettings | null): string[]` returns `stepClassIds(flow)` mapped to entity Data Mart ids that are classes of `model`. `FLOW_MAX` = 8. `flowBlocker` takes `flow: FlowSettings | null` instead of `selected`; new first checks after the range: no flow → "An admin hasn't set up the value flow yet"; fewer than 2 steps → "The value flow needs 2 or more classes on the canvas". Card selection is removed from `Canvas`, `OntologyCard` and `App` (`toggleSelected` deleted; `FlowPrefs.selected` stays in the type and in stored docs, unused). Picking a card on the ontology view opens the metrics view for the last 28 days without a selection.
- Metric click: in `FlowCanvas`, the step's metric name above the line is its own button (`aria-label="<title>: <metric>, show card"`); a click pins that class's card (same state as the icon's `kept`), showing the step's metric with its number and sparkline; a second click, Escape or an outside click closes it.
- Release: version 0.8.0 in `package.json` and `package-lock.json`; README release notes 0.8.0 (numbered list, plain words) and the intro paragraph updated for Value flow and the Sankey steps.

- [ ] Step 1: Tests: `stepOrder follows stage then order and skips classes not on the model`; `flowBlocker without a flow names the admin`; `cards are not selectable in the metrics view`; `picking an ontology card opens the last 28 days with no selection`; `clicking a step metric pins the card with its sparkline, and Escape closes it`.
- [ ] Step 2: Run `npx vitest run --maxWorkers=4 src/flow src/ui src/App.flow.test.tsx src/App.test.tsx`; expect failures.
- [ ] Step 3: Implement.
- [ ] Step 4: `npm test`, `npm run typecheck` and `npm run build` pass.
- [ ] Step 5: Commit `feat(flow): Sankey steps follow the value flow (0.8.0)`.
