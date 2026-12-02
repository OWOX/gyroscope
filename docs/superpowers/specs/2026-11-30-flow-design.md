# Flow in Gyroscope

## Problem

A member looking at Gyroscope's cards sees each class's key metric on its own. They cannot see how records move from one class to the next: which sources bring the sessions that become orders, and which products those orders hold. data-explorer got a Flow view for this (a Sankey whose steps are data marts, branch `feat/flow-view`). The member wants it in Gyroscope instead, built on the cards.

## Goal

A member selects two or more cards and turns on Flow. The selected cards line up as the steps of one Sankey, the top selected card on the right, and ribbons show how each step's metric splits into the next.

## Agreed with the member (2026-11-30)

1. Flow is a button to the left of the date range control.
2. A click on a card selects it. Two or more selected cards make the button active. Otherwise the button is disabled and its tooltip names the blocker.
3. With Flow on, the selected cards become the steps: they line up left to right, the top selected card moves to the far right, and ribbons run between them. Unselected cards are hidden.
4. Each step starts on its card's key metric, with no stacking. Metric and Stack by stay in the step's menu.
5. "Flow" now means this Sankey. The date-range canvas, called "the flow view" today, is renamed "the metrics view" in code and docs.
6. The data-explorer code is ported into Gyroscope, rebuilt on Gyroscope's UI kit. No shared package.
7. A node's Include and Exclude add flow filters (Filter, or Slice on a joined step), shown as removable chips above the flow.
8. Selection, Flow on or off, each card's Metric and Stack by, collapsed nodes and flow filters are saved per member.
9. data-explorer keeps its label changes ("Count unique", "Sum of Amount", the Sankey icon, "Step" in its Sankey chart) and drops its Flow view.
10. (Changed 2026-11-30.) Each step shows its Data Mart's icon above its nodes, in place of the card. Hovering the icon shows the card. A click on the icon keeps the card shown. Icons never move when a card is shown or kept. The shown card's own icon sits exactly on the step icon. The step's title and metric show beside its icon at all times (2026-12-01).
11. (2026-12-01) No selection count or Clear in the toolbar. A step's metric is always one of its card's metrics, named the same; the card shown from a step shows it.

## Behaviour

### Selecting cards

1. In the metrics view, a click on a card's body toggles its selection. Links, the (?) and the buttons inside the card keep their own clicks.
2. A selected card has an accent outline and `aria-pressed="true"`. Enter or Space on a focused card toggles it too.
3. There is no selection count or Clear in the toolbar (removed 2026-12-01); a click on a selected card unselects it.
4. Selection is kept when the context chips change. A selected card that a chip hides stays selected and counts.
5. In the ontology view (no date range) cards cannot be selected.

### The Flow button

1. It sits left of the date range control, with the Sankey icon from data-explorer (two nodes on each side, crossing ribbons) and the label "Flow".
2. It is a toggle (`aria-pressed`). It is enabled when every check below passes. When one fails it is disabled, and its tooltip gives the first failing reason:
   1. No date range: "Pick a date range to see a flow".
   2. Fewer than 2 selected cards: "Select 2 or more cards to see a flow".
   3. More than 6 selected: "A flow takes up to 6 cards".
   4. A selected card the member cannot read: "You don't have access to <card>".
   5. Two neighbouring steps whose Data Marts have no relationship either way: "<card A> and <card B> have no relationship, so the flow can't join them".
3. If Flow is on and a check starts failing (a card is unselected, the range is cleared), Flow turns off and the canvas shows the metrics view.

### The flow

1. Step order: the top selected card is the last step, on the right. "Top" is the first in the canvas's reading order: the goal band, then core, then drivers, each left to right, top to bottom. The other selected cards follow the same reading order, left to right.
2. Each step has its Data Mart's icon above its column of nodes, centred on it. Beside the icon, always shown, are the card's title and the step's metric (on the left of the icon when the step's card opens mirrored). The steps share the width evenly, so the flow fits its area at any step count. Hovering the icon (or focusing it) shows the step's card, unchanged, placed so its own Data Mart icon covers the step icon exactly (mirrored, icon at its right end, when it would run past the right edge); it hides when the pointer leaves both. A click on the icon keeps the card shown (`aria-pressed="true"`); another click, or Escape, lets it go. One card is kept at a time: keeping another lets the first go. Showing or keeping a card never moves the icons or the flow. The context chips are hidden while Flow is on; the toolbar shows the flow filter chips instead.
3. The Sankey is the one ported from data-explorer: each step on its own scale, tapered ribbons, the largest 8 values then Other, with (blank) first. Colours follow the first step.
4. Hover a node: "<card> · <metric> by <field>: <value>, <value text> (<share>%)". Hover a ribbon: "Google → Shoes: 600 Sessions · $4,000 Revenue".
5. Click a node: Collapse (a hatched square beside the node, its ribbons onward hidden; Expand on a collapsed node), Include <value>, Exclude <value>. On a step whose Data Mart is joined in a link read, Include and Exclude open Filter and Slice, with the hints from data-explorer. Include and Exclude are not shown on Other or on a step with no stacking.
6. The fan-out note from data-explorer shows under the flow, and the negative and capped notes when they apply.

### A step's menu

The card shown from a step's icon has a menu button in its header. It opens:

1. **Metric.** The card's metrics a flow can add up (its Count, and those whose function is Sum or Count unique), in card order, named as the card names them. The card's other metrics follow a separator, dimmed, with the hint "No Sum or Count unique".
2. **Stack by.** No stacking, then the Data Mart's text and boolean fields, each with its description in a (?).

Default metric: the card's key metric when a flow can add it up, else the card's first metric that it can. The card shown from a step always shows the step's metric; picking another addable metric on that card changes the step's metric. A card with none of these cannot be a step: the button's tooltip says "<card> has no metric a flow can add up".

### Flow filters

1. Include and Exclude add a rule on the step's Data Mart and field: `eq` or `neq` for text, `is_true` or `is_false` for a boolean, `is_blank` or `is_not_blank` on the (blank) node (the rules of data-explorer's `dimensionFilter` and `excludeFilter`).
2. Each rule is a chip above the flow: "Orders · status is paid", with × to remove it. A Slice chip says "slice".
3. A rule applies to every read whose Data Mart list contains its Data Mart: as a filter, or as a pre-join slice when it was added as Slice and that Data Mart is joined.
4. A rule whose card leaves the flow is kept but not applied, and its chip is dimmed.

### Saving

Per member, in the `preferences` collection, under `flow`:

```ts
type FlowPrefs = {
  on: boolean;
  selected: string[];                      // class ids, in selection order
  steps: Record<string, { metric: FlowMetric; stack?: string }>;   // by class id
  collapsed: { classId: string; key: string }[];
  rules: { classId: string; field: string; operator: string; value?: unknown; slice: boolean }[];
};
type FlowMetric = { kind: 'uniqueCount' } | { kind: 'metric'; metricId: string };
```

A saved class, metric or field that no longer exists is dropped when read. Each change saves after a short debounce, as other preferences do.

### Loading and errors

1. While reads run, the flow area shows the loading bar Gyroscope uses for cards.
2. A failed read shows an error with Retry under the flow. Retry reruns the failed reads only.
3. Changing one step reruns only its node read and its links to its neighbours.

## Reads

A flow of N steps makes 2N-1 `traverseData` reads, run 4 at a time (`runPool`).

1. **Node read, one per step**, on the step's own Data Mart: grouped by its Stack by field (none without one), aggregated by its metric (`aggregation`, or `uniqueCount: ['']`), sorted by the metric descending, `limit` 500 (data-explorer's `SANKEY_COLUMN_LIMIT`). Filter: the step metric's date field within the range (the same `dateFilter` the cards use; none when the metric has no date field), plus the flow rules on this Data Mart.
2. **Link read, one per neighbouring pair.** The root is the later step's Data Mart when the earlier one is blendable from it (`blendable` in the graph), else the earlier step's. The other Data Mart's fields are read by their blended names. Grouped by both Stack by fields, aggregated by both metrics (`uniqueCount: ['', <aliasPath>]` for a joined Count unique), sorted by the later step's metric, `limit` 5000 (`SANKEY_FLOW_LIMIT`). Filters: both steps' date filters and the flow rules on both Data Marts; Slice rules go to `slices` for the joined Data Mart.
3. Reads go through Gyroscope's `readRows`. They are not written to the shared cache: a flow is per member and changes often.
4. A step's values need not add up across steps: a joined read can count a record under several nodes. The fan-out note says so.

## Code

Ported from data-explorer's `feat/flow-view` (commit 6e62a04), adapted to Gyroscope:

| data-explorer | Gyroscope | Change |
|---|---|---|
| `src/flow/fold.ts`, `src/charts/sankeyFold.ts` (`foldColumn`, `nodeOf`), `src/charts/blank.ts` keys | `src/flow/fold.ts` | Copied; imports made local. |
| `src/flow/layout.ts`, `src/charts/sankeyLayout.ts` constants, `src/charts/labelColor.ts` `columnColors` | `src/flow/layout.ts` | Copied. Step x positions come from the measured card columns, not an even split. |
| `src/flow/settings.ts` | `src/flow/prefs.ts` | Rewritten for `FlowPrefs`. |
| `src/flow/queries.ts`, `src/charts/clickFilters.ts` | `src/flow/queries.ts`, `src/flow/rules.ts` | Rewritten on Gyroscope's measures, blendable names and `dateFilter`. |
| `src/flow/useFlowData.ts` | `src/flow/useFlowData.ts` | Rewritten on `readRows` and `runPool`, with its own small cache keyed by read options. |
| `src/flow/FlowChart.tsx`, `src/flow/menus.ts`, `src/charts/svg/SankeyIcon.ts` | `src/flow/FlowChart.tsx`, `src/flow/menus.tsx`, `src/ui/SankeyIcon.ts` | Rebuilt on Gyroscope's `RowMenu`, tooltips and styles. |
| — | `src/flow/FlowCanvas.tsx`, `src/ui/Card.tsx` (selection), `src/ui/Header.tsx` (button) | New. |

The rename of "the flow view" to "the metrics view" covers code identifiers (`mode === 'flow'`, `layoutFor` comments, `flow` variables in `Canvas.tsx` and `App.tsx`), README and the shared ontology spec. Saved values that hold the word (if any) keep it.

## Not in scope

1. The same Data Mart in two steps.
2. Flow in the ontology view.
3. Writing flow reads to the shared cache, or scheduling them.
4. A project-wide flow.

## Tests

1. **Unit.** Step order from a selection. Default metric per card. The button's blockers in order. Node and link read options: Count unique, a joined metric, Stack by on both sides, date filters, Filter and Slice rules. Fold and layout (ported tests). Prefs cleaning of gone classes, metrics and fields.
2. **Component.** Selecting cards by click, Enter and Space, with links inside still working. The button's tooltip per blocker. Flow on: unselected cards hidden, top card last. Node menu: Collapse, Include as Filter and as Slice, the chip and its removal. Step menu: Metric and Stack by. Flow turns off when a card is unselected below 2.
3. **Visual check.** Screenshots of: no selection; 2 selected with Flow on; a collapsed node; a filter chip; each blocker tooltip.
