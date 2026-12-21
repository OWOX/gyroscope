# Value flow: design

Revised 2026, Dec 21 by [Value tree](2026-12-21-value-tree-design.md): stage columns are gone and members choose the Flow view's classes.

Date: 2026, Dec 17. Status: approved 2026, Dec 17.

## Problem

Gyroscope draws one card per Data Mart and links cards by calculated-field references and OWOX joins. Those links say how data joins. They don't say how the business makes money. A founder or executive can't see, on one picture, where the money goes in (cost) and where it comes out (profit), which classes sit in between, and whether each step is on plan.

## Goal

A project admin defines the business as a flow of classes, from cost on the left to profit on the right. Each class has metrics. Each metric has a fact, a plan and a forecast. Links between classes are cause and effect, not joins. The admin does this visually, on a new Settings tab. Executives later read the same flow on the main canvas. That view comes in a later round.

## Agreed with the admin (2026, Dec 17)

1. A class is a business entity, not a Data Mart.
2. Each class has exactly one entity Data Mart. Its primary key is the unique ID of every object in the class: one row is one user, one deal, one customer.
3. A Data Mart without a primary key can't define a class. This covers cost Data Marts too, so cost enters the flow as a metric of a class that has an ID (for example a Campaigns class with a Cost metric read from Ad Costs).
4. Data about a class's objects can sit in other Data Marts (LTV, emails, PII). A metric can read its fact from any Data Mart that an OWOX relationship joins to the entity Data Mart.
5. A link between two classes is cause and effect. It is separate from OWOX relationships and calculated-field references.
6. The business has one target metric, owned by one class.
7. The editor is stage columns (option 7.1 in the chat): fixed left-to-right columns, cards inside, arrows between them, a side panel for the selected class. The static draft is in `tmp/flow-draft/`.
8. A link can join two classes in the same column (Opportunities to Customers, "Win rate"), drawn as a vertical arrow inside the column.
9. Only project admins edit. Members see the tab read-only.

## Concepts

| Concept | Meaning | Example |
|---|---|---|
| Class | A business entity with one entity Data Mart | Users |
| Entity Data Mart | The Data Mart whose primary key identifies each object of the class | Users, ID `user_id` |
| Stage | A column of the flow. Columns run from cost to profit | Contacts and users |
| Metric | A number about a class's objects, with fact, plan and forecast | New users |
| Fact | A field of the entity Data Mart, or of a Data Mart joined to it, with its aggregation and date field | Users · Count distinct `user_id` · `created_at` |
| Plan | A plan Data Mart field, its date field and how it spreads over days (the existing `PlanDef`) | Plan Data_Users · Sum `new_users` · monthly, spread daily |
| Forecast | Trend of the fact (the default), or a forecast field from a Data Mart (the existing `ForecastDef`) | Trend of the fact |
| Link | "Class A leads to class B", with one metric on each side. The conversion is the "to" metric divided by the "from" metric over the same dates | New users → New customers ("User → customer") |
| Target metric | The single business core metric. It sits on a class in the last stage | Net revenue on Revenue |

## Data structure

The settings document (`settings` collection, project scope, doc `project`) gets a new key, `flow`. The rest of the document stays as it is.

```ts
interface FlowSettings {
  stages: { id: string; name: string }[];            // left to right; at least 2
  classes: FlowClass[];
  links: FlowLink[];
}
interface FlowClass {
  id: string;                 // generated, stable; not the Data Mart id
  name: string;
  entityMartId: string;       // unique across classes; exactly one primary key path
  stageId: string;
  order: number;              // position inside its column, top to bottom
  metrics: FlowMetric[];
}
interface FlowMetric {
  id: string;                 // metricId(fact.martId, fact.measure), as today
  name: string;
  fact: MetricChoice;         // existing type: martId, measure, dateField, kind, alias
  plan: PlanDef | null;
  forecast: { kind: 'trend' } | { kind: 'mart'; def: ForecastDef } | null;
  format: MetricFormat; currency: string | null;
  onCard: boolean;            // shown on the class card; at most 3 per class, as today
}
interface FlowLink {
  id: string;
  from: { classId: string; metricId: string };
  to: { classId: string; metricId: string };
  name: string;               // the conversion's label, "User → customer"
}
```

The target metric stays in `goal`, as it is today. Both tabs edit the same value (see "Settings tabs").

### Why a new key and not a new version

`readSetup` returns empty settings for any document whose `v` isn't 5, and `saveSetup` keeps keys it doesn't own. A new `flow` key under `v: 5` lets an older Gyroscope (after a rollback) keep reading the rest of the document, and its saves keep `flow` intact. Bumping to `v: 6` would make a rolled-back admin see empty Setup and overwrite the document on Save.

### Defaults on first open

When `flow` is absent, the tab proposes one built from the saved settings. The admin sees it as unsaved changes and keeps it with Save. No AI call.

1. Stages: Cost, Reach, Contacts and users, Opportunities and customers, Profit.
2. The goal's Data Mart becomes a class in Profit with the goal as its metric.
3. Each core class becomes a class in the middle stage, with its shown metrics, plans and formats from `classes`, `plans` and `formats`.
4. No links. The admin draws them.

## Rules (the tab's checks)

| # | Rule | When broken |
|---|---|---|
| R1 | The entity Data Mart has exactly one primary key path | The class can't be saved with it; the picker lists only such Data Marts |
| R2 | One Data Mart defines at most one class | Already-used Data Marts are greyed out in the picker |
| R3 | A metric's fact Data Mart is the entity Data Mart or one that an OWOX relationship joins to it (directly or through other joins) | Picker lists only those; a saved one that stops qualifying shows a warning on the metric |
| R4 | A link goes to a later column or to a lower card in the same column | Drawing against the flow is refused, with a tooltip saying why |
| R5 | Links form no loop | Refused, with a tooltip |
| R6 | The target metric's class sits in the last column | Warning on the class |
| R7 | The first column has at least one class | Warning in the toolbar: "The flow doesn't start with cost" |
| R8 | A field the flow names is gone from its Data Mart | Warning on the metric, as Setup shows today |

Warnings never block Save; R1, R2, R4 and R5 can't be produced through the editor.

## Settings tabs

1. Tabs become General, Setup, Value flow, Schedules.
2. Value flow and Setup share one staged draft (`useSetup`). The header's change count, Save and Discard cover both tabs, and the unsaved-changes guard counts both.
3. Value flow owns classes, metrics, plans, forecasts, formats and links. Setup drops its "Core Classes" row and its per-class metric, plan and format rows. In their place it shows one row linking to Value flow with a summary ("5 classes, 7 links, 2 metrics without a plan").
4. Setup keeps the goal, contexts, ratios, data checks and housekeeping. The goal row and the ★ on Value flow edit the same `goal` value.
5. On Save, the flow also writes the legacy keys the main canvas reads, so the main canvas keeps working unchanged in this round. See "Write-back to the legacy keys".

## Write-back to the legacy keys (builder's calls, marked for review)

1. Merge, don't replace. Save touches only the entries for the flow's entity Data Marts: `classes[entityMartId]`, and `plans` and `formats` for the flow's metric ids. Other entries stay. A class removed from the flow is removed from `coreClasses`; its `classes` entry stays.
2. `coreClasses` gets the entity Data Marts of the classes other than the target's, ordered by column and then position, cut to 7. When more than 7 qualify, the toolbar says "The main canvas shows the first 7 classes" and names the rest.
3. Only metrics read from the entity Data Mart go to `classes[...].shown`. A metric read from a joined Data Mart stays off the main canvas this round, with a note on the metric: "Shows on the main canvas once the flow view ships". `derive` doesn't change.
4. (Revised 2026, Dec 18.) Setup's `goal` is the only stored target. The ★ is derived: it marks the flow metric whose fact matches `goal` (Data Mart and measure) on its entity class. A ★ click on another metric stages a Setup pick on the goal row, so Cancel, Discard and "last pick wins" behave as for any Setup pick. `applyFlow` never writes `goal`; it overlays the ★ metric from `goal` (date field, plan, name) before the write-back. In the class panel, the ★ metric's fact, aggregation, date and plan are read-only, with a link to Setup's goal rows. The ★ can sit only on a metric read from its class's entity Data Mart.
5. The first-open proposal reproduces the current settings exactly. A test checks that saving the proposal without edits leaves `deriveModel` output unchanged.
6. The proposal skips Data Marts that break R1 and lists them in a notice: "Not added: <title> has no single primary key". If the goal's Data Mart is one of them, the proposal has no Profit class, and R6 shows.

## The editor

What the draft shows, as the agreed baseline:

1. A toolbar: "+ Add class", a one-line hint, a legend (three dots per metric for Fact, Plan, Forecast; hollow means not set; ★ is the target metric).
2. Columns with their name and number. A column's menu renames it, adds a column after it, or removes it when empty.
3. A class card shows its name, its entity Data Mart's icon, title and ID field, and its metrics with the three dots.
4. Arrows run from a card's right edge to the next card's left edge, or down inside a column. Each carries its name in a pill.
5. Clicking a card opens the side panel: name, entity Data Mart, stage, "Leads to" with each link's metric pair, and the metrics with Fact, Plan and Forecast rows. "+ Add metric" and "+ Add link" are in the panel.
6. Drawing a link: drag from the card's right-edge handle to a target card. Keyboard and screen-reader path: "+ Add link" in the panel, pick the target class and the two metrics.
7. Moving a class: drag the card to another column or position, or change Stage in the panel.
8. Read-only for members: no handles, no add buttons, the panel's fields are text.
9. Drawing is hand-made SVG, as in the current canvas. No new dependency.

## The Sankey (Flow) follows the value flow (agreed 2026, Dec 17)

1. The Sankey's steps are the Value flow's classes, fixed by the admin. A member can't add, remove or reorder them. Card selection for Flow goes away: a click on a card in the metrics view no longer selects it, and picking a card on the ontology view opens the metrics view without a selection.
2. Step order: by column, left to right, then by position inside the column, top to bottom. Only classes that are on the model (their entity Data Mart is a class of the derived model) are steps. Builder's call: the step limit rises from 6 to 8, the most classes the main canvas holds (the goal and 7 core).
3. A member still adjusts each step's metric (from the class's card metrics, as today), its Stack by field, collapsed nodes and filters. These stay saved per member. The saved `selected` list is ignored.
4. The Flow button is disabled when the project has no saved value flow ("An admin hasn't set up the value flow yet"), when fewer than 2 classes are steps, or when two neighbouring steps don't join, with today's tooltip naming the pair.
5. The step's metric name above its line is a button. A click opens that class's card, pinned, showing the step's metric with its number and sparkline, exactly as a click on the step icon does today. A second click, Escape or a click outside closes it. Changing the metric stays in the step's menu.

## Out of scope for this round

1. The executive view of the flow on the main canvas, and the funnel from bot-scanned pages to customers on it.
2. Live numbers or conversions on the Settings tab.
3. Lagged conversions (a contact this month, a deal next quarter).
4. AI recommendations for classes, metrics or links.

## Approaches considered

| # | Approach | Outcome |
|---|---|---|
| 1 | Stage columns with hand-drawn SVG | Chosen: always reads left to right, no new dependency, simple keyboard path |
| 2 | Free graph editor on `@xyflow/react` | Dropped: a new dependency, allows backward arrows and loops, and the executive view would need its own layout anyway |
| 3 | A table of steps with a read-only diagram | Dropped: classes aren't defined visually, which the admin asked for |

## Left to the builder

1. Component split, file layout, and the IDs' generator.
2. How the side panel's Data Mart and field pickers reuse `OptionSearch` and the Setup row widgets.
3. Arrow routing when several arrows enter one card.
4. The query path for a fact read from a joined Data Mart: query that Data Mart directly with its own date field, as `queryTotal` does today, unless the builder finds a reason to go through the entity Data Mart.
5. Release number (0.8.0 is suggested, since Setup's structure changes).
