# Join links: draw Data Marts joined to the critical number

## Goal

Today a Data Mart gets a card only when a calculated-field formula references it (`buildEdges` in `src/model/graph.ts`). OWOX joins alone count for nothing, so core classes joined to the goal through other Data Marts (Customer → Organization → Contact → User / Visitor, Contact → Session → Page → Problem Topic) are never drawn.

After this change, an OWOX join also counts as a link, in both views (flow and ontology) and in the Setup check `check.core.toGoal`.

## Decisions (made by the user)

1. A Data Mart reached through joins gets a card only when it is a saved core class, or it belongs to at least one context that counts (`countsContext(s, id, g.inputs.contexts)` in `src/model/derive.ts`). The goal Data Mart is always in.
2. Data Marts on the path that don't qualify are walked through but not drawn.
3. No depth limit; cycles are skipped (a Data Mart is visited once).
4. Same rule in both views and in the Setup check.

## Data

`MartNode.blendable.availableSources` (`src/owox/sources.ts`) lists every Data Mart reachable through joins from that node, nested, as `{ aliasPath, dataMartId, title, isAccessibleForReporting }`. `aliasPath` is dot-separated: `customer_entity.organization_entity.contact`. The parent of a source is the source whose aliasPath is the prefix without the last segment, or the root node itself for a single-segment path.

## Tasks

### Task 1: `joinEdges` in `src/model/graph.ts`

`export function joinEdges(rootId: string, b: Blendable): Edge[]`: one edge parent → child per source, deduplicated by (from, to), self-loops dropped. Skip a source with `isAccessibleForReporting === false` and everything under it (same rule as `resolveTarget`). The root's blendable alone gives the whole tree; don't require other nodes' blendables.

### Task 2: `joinDepths` in `src/model/graph.ts`

`export function joinDepths(rootId: string, edges: Edge[], drawn: (id: string) => boolean): { depths: Map<string, number>; links: Edge[] }`.

BFS from `rootId` over the join edges, each Data Mart visited once (cycles skipped). Track for each visited Data Mart its nearest drawn ancestor (the root counts as drawn). When a visited Data Mart is drawn: its depth = depth of its nearest drawn ancestor + 1, and it adds a link `{ from: ancestor, to: id }`. A non-drawn one passes its ancestor through. Root depth is 0.

### Task 3: use it in `deriveModel` (`src/model/derive.ts`)

1. After `classDepths`, compute join edges from the goal node's blendable (if the goal node exists in `byId`).
2. `drawn(id)` = `classable.has(id)` and (`core.has(id)` or the node's `contexts` include one for which `countsContext(s, ctxId, g.inputs.contexts)` is true). A node not in `byId` (no access) is not drawn.
3. Merge: for each id in the join depths, `depths.set(id, Math.min(existing ?? Infinity, joinDepth))`.
4. Add the join links to the model edges when both ends are in `depths`, with `fields: []`, unless a formula edge with the same (from, to) exists already (formula edges win: they carry fields).
5. The existing `touchesGoal` fallback stays.
6. `inboundCounts` keeps counting formula edges only.

Check `src/ui/layout.ts` (both `model.edges` loops) and `lineTone` in `src/ui/Canvas.tsx` handle `fields: []` (lineTone already returns 'none').

### Task 4: Setup check (`src/setup/rows/checks.ts`)

`check.core.toGoal` passes when there is a formula edge (as today) OR the core class is reachable from the goal through join edges (any depth, through any Data Mart). Put a small helper in `src/model/graph.ts` (`joinReachable(rootId, b): Set<string>`), reuse it. When it fails, keep the existing option text but also mention a join: `Join ${node.title} to ${goal title} in OWOX, or add a calculated field ...`.

### Task 5: note text (`src/ui/Canvas.tsx`, `missingCoreNote`)

Change "each needs a primary key and a link to X" to "each needs a primary key and a join or a calculated field that connects it to X". Update `src/ui/Canvas.test.tsx` expectations.

### Task 6: tests

Vitest, with fixtures in `src/test/fixtures.ts` style. Cover:
1. `joinEdges`: nested paths, inaccessible subtree skipped, dedupe.
2. `joinDepths`: drawn through undrawn intermediates (Revenue → Customer (undrawn) → Organization (undrawn) → Contact (drawn) → User (drawn)) gives Contact depth 1 with link Revenue→Contact, User depth 2 with link Contact→User; a cycle terminates.
3. `deriveModel`: a core class reachable only by join appears in `model.classes` with `core: true`; a non-core Data Mart in a counted context appears; one in no counted context doesn't; formula-only behavior unchanged (existing tests pass).
4. Setup check passes for a join-only core class.

Run `npm test` (already capped at 4 workers) and `npm run typecheck`.
