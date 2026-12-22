# Gyroscope

Gyroscope is an OWOX Data Marts plugin that answers one question first: are we on track for the goal in the project description? It draws the project's ontology: one model of business classes, the same for every member of the project.

1. With no date range, the default, the canvas is the ontology view. The class that owns the goal sits in the center, with 3 to 7 core dictionary classes (Customers, Users, Products) around it. Cards show class names only.
2. With a date range, the canvas is the metrics view. Each card shows one key metric against plan, with a trend, and with a forecast when the range ends in the future. Classes connected to the core ones appear below them: those a calculated field references, and the Data Marts in a context that have a relationship with a core class. A line still means a calculated field.
3. Settings → Funnel holds the business's value flow: classes, each with one entity Data Mart, their metrics with a plan, and cause-and-effect links that run from the classes that start the value to the goal class. The classes form one tree that ends at the goal class, the Data Mart that owns the critical number. An admin edits it; members read it.
4. In the metrics view, a member can turn on Funnel on the canvas. Its steps are classes of the value tree that the member adds and removes, in tree order, up to 8. Each step has an adjustable metric and a field to split it by, and ribbons show how it carries into the class the step leads to. Click a step's metric to pin its card with the sparkline.

The [shared ontology spec](docs/superpowers/specs/2026-11-11-shared-ontology-design.md) describes both views.

## Requirements in OWOX

1. A Data Mart field that holds the project goal. An admin picks it in Setup (Business Critical Number). Setup also offers to add a Critical number row linking to it in the project description.
2. An AI Credential is optional. When one is mapped at install, Gyroscope uses it to recommend answers in Setup. It never saves one for you.
3. Calculated fields in your Data Marts reference other Data Marts. Gyroscope draws a connection for each reference.
4. An admin sets the goal in Setup once. Until then, a member sees the "Goal can't be tracked" screen: the Business Critical Number is not set, and they are told to ask a project admin to finish Setup.

General holds your own view settings. Setup replaces Checkup and Metrics: one list of questions in blocks (goal, contexts, ratios, data checks, housekeeping, which holds the On-Track Margin threshold, and Flow, which links to the Settings tab where classes, metrics, plans and formats are set). Each question has a (?) hint and a radio list of answers, with the recommended one first and tagged. An admin picks an option, and Gyroscope stores exactly that. Choices are staged and written together by Save. Discard drops them. Optional notices have a "Not needed" answer. Members see the values read-only. The AI only recommends one of the options the code built.

In Settings → Schedules, each member can schedule a cache refresh for up to five date ranges. A schedule uses the member's default date range when they leave the selection empty. Members who use the ontology view by default select a range before saving.

## Release notes

### 0.9.2

1. The class sheet's Metrics list starts with a "Unique count" row, "by <key>" in muted text, when the Data Mart can be counted. Checking it adds the unique count of the class's Data Mart, the same metric the class gets when it is created, with the class's date field and on the card while there is room. It has a plan picker like any checked row. A saved unique count of the class's key shows as this row, and the goal's own row takes its place when the goal is that count.
2. In the Metrics list the checkbox, the name and the muted text now sit on one line, centred on each other.

### 0.9.1

1. On a funnel card the round + that adds a class and a new round × that removes the class show while you hover the card, focus it with the keyboard, or have the picker open. Both are centred in their circle, and on a touch screen they always show. The × sits on the top right corner, asks before it removes the class, moves focus to the next card, and is not on the goal card, on suggested cards, or for members.
2. A card's badge row shows only the number of fields. The kind, trigger and relationship badges are gone.
3. The open icon on a card, and the data quality shield, open the Data Mart's overview in a new browser tab and leave Settings and its unsaved changes where they are. On a host served over plain http, which cannot open tabs for a plugin, they open in place and ask first about unsaved changes.
4. The + on a card now also lists the saved classes in the row below, marked "In the row below", and picking one links that class to the card. The row's own + Add class still lists only Data Marts that have no class anywhere.
5. The canvas has a plain background, without dots.

### 0.9.0

1. The Settings → Value flow tab is now named Funnel, and the Flow button on the canvas is named Funnel.
2. The value tree sits on a canvas. A class card looks like a Data Mart card in Data Flow: the Data Mart's icon and name with a link that opens it, its kind, field count, triggers and relationships, then data quality, freshness, contexts, sharing and owners. A card shows no metrics.
3. Below the canvas, one row lists the saved classes that are not in the tree, then the Data Marts that the project description and the contexts mention and that have no class yet (dashed cards), then a dashed Add class card with a search field. Drag a suggestion onto a card, or click it, to make it a class. Drag a card from the tree onto the row to take it out.
4. The goal of the funnel is the Data Mart that owns the critical number from Setup. Its class is always in the funnel and is the rightmost card, with no label. It can't be removed, re-pointed or made to lead anywhere on the Funnel tab, and there is no star to move it.
5. A class opens in a sheet on the right instead of a docked panel. The sheet has two blocks. Date field sets one date field for the class, from its own Data Mart. Metrics lists the fields of the Data Mart that OWOX can sum, each with a checkbox.
6. A checked metric gets a Plan picker with a search. It offers the fields OWOX can sum in the class's Data Mart and in the Data Marts it joins directly. A field used as a plan can't also be checked as a metric.
7. Metrics saved earlier that are not sums, such as a count of users, stay in the list as checked rows. Unchecking one removes it.
8. The sheet no longer edits a class's name, its Data Mart, the metrics on an arrow, an arrow's name, forecasts, formats or recommended dimensions. Values saved earlier are kept and still used. A class carries its Data Mart's name; custom class names saved earlier are replaced by it.
9. Drag either end of an arrow to another card to move it. Dropped on empty canvas, the link is removed.
10. Save in the Settings header has the standard button size.
11. A Data Mart with several primary key fields can be a class. Its key is the combination of those fields, and its count is the number of distinct combinations.
12. On a Data Mart with several primary key fields, a count of distinct values of its first key field is now the count of distinct key combinations. A goal, a context metric or a card metric built on it shows the new number, and its plan is compared with that number. To count one key field, pick another field or a different aggregation.

### 0.8.0

1. A new Settings → Value flow tab lets an admin draw how the business makes money. A class has one entity Data Mart, which gives its objects their unique IDs. A class has metrics, each with a fact, a plan and a forecast. Cause-and-effect links join classes, from the classes that start the value to the Company level critical class, and the metric pair on a link is optional. The classes form one tree that ends at the Company level critical class.
2. Setup no longer holds the core class or the per-class metric rows. They moved to Value flow. Setup keeps the goal and the checks.
3. Save and Discard are shared by Setup and Value flow. One Save writes both, and Discard drops both.
4. Flow's steps are classes of the value tree, which each member adds and removes. You no longer select cards. The limit is 8 steps.
5. Each step's metric can be changed from its menu. Click a step's metric above the line to pin its card with the number and the sparkline. Click it again, press Escape or click elsewhere to close it.
6. A forecast taken from a Data Mart is stored with the metric, but the main canvas still draws the trend.

### 0.7.4

1. Gyroscope follows the OWOX theme. When a member switches it in the user menu, or the OS switches with the System theme, the page changes at once and keeps its state. Needs `@owox/plugin-sdk` 0.47.0.
2. Dark-mode dividers, hovers and icon tiles come from shared color tokens instead of per-component overrides. Colors are unchanged.

### 0.7.3

1. Cards on the first screen can be picked by click or keyboard. With no date range set, picking a card opens the metrics view for the last 28 days with that card selected for Flow.
2. Settings → Setup: each section has a refresh icon next to its title. It re-reads the project and context descriptions and the Data Marts, and updates the suggestions. Saved settings stay as they are; an unsaved choice that no longer applies is dropped and named.

### 0.7.2

1. An OWOX join now links a Data Mart to the critical number, in the metrics view, the ontology view and the Setup check. A Data Mart reached through joins gets a card when it is a core class or belongs to a context that counts. Other Data Marts on the join path are walked through and not drawn.

### 0.7.1

1. The metrics view shows, below the core classes, every Data Mart in a context that has a direct OWOX relationship with a core class, even when no calculated field references it. The relationship draws no line.

### 0.7.0

1. Flow: select 2 to 6 cards in the metrics view and press Flow, left of the date range. The cards become the steps of one Sankey, with the top selected card on the right. When Flow can't turn on, the button's tooltip says why.
2. Each step shows its Data Mart icon, card name and metric. Hovering the icon shows the card, and a click keeps it open. A step's metric is always one of its card's metrics, under the same name.
3. A step's menu sets its metric and the field it splits by. A node's menu collapses it, or includes or excludes its value as a filter, shown as a chip in the toolbar.
4. Selection, Flow on or off, each step's settings, collapsed nodes and filters are saved per member.
5. The ontology view names saved core classes it can't draw, and what each needs, instead of saying there are none.

### 0.6.2

1. Only members who can edit a Data Mart save its numbers to the shared cache. Members who can only see it still read the cache.
2. A cached answer filed under another Data Mart is ignored.
3. A schedule whose owner can edit none of its Data Marts fails with `CACHE_ACCESS_DENIED`.

### 0.6.1

1. The host's unsaved-changes warning stays on when you switch Settings tabs with unsaved Setup changes, and names how many there are.
2. An OWOX link with unsaved Setup changes asks once, in the host's dialog.

### 0.6.0

1. Members can schedule Gyroscope to refresh its Data Mart cache.
2. Void serves Gyroscope and the scheduled action at `gyroscope.owox.app`.

### 0.5.10

1. Core Classes recommends the Data Marts linked in the project and context descriptions (by Data Mart link, not by title).

### 0.5.9

1. Core Classes offers only Data Marts with a direct or indirect relationship to the critical number's Data Mart.

### 0.5.8

1. Core Classes suggests the Data Marts named in the project and context descriptions and those reachable from the goal through relationships, direct or indirect. You can tick any Data Mart with exactly one primary key (since 0.5.9, only those related to the critical number's Data Mart).
2. A wrapped value keeps its Data Mart icon on the first line.

### 0.5.7

1. Back, Cancel and General Save are disabled while a Setup save runs, so a failed save never leaves its picks behind. Host exits (sidebar, browser Back) get the host's own warning.
2. The "Leave without saving?" dialog closes by itself, and the exit goes on, if the picks are gone. It says so when saving General settings drops them.
3. Focus stays in the dialog and the page behind it is inert.

### 0.5.6

1. Setup notices are grey, not green. Errors stay red and warnings orange.
2. Leaving Settings or opening an OWOX link with unsaved Setup changes asks "Leave without saving?". Switching between General and Setup keeps them.
3. Context and Data Mart cells are wider (at least 24rem), so long field names fit.

### 0.5.5

1. Every (?) opens a dark tooltip on click and renders its Markdown: headings, tables, lists and links. Long context and Data Mart descriptions are cut at a whole line, and "Show more" opens their page; other long text scrolls.
2. The (?) and the OWOX link icons show on hover only, and take no room until shown, so the Recommended tag stays beside its label.
3. "Contexts That Move the Needle" and "Core Classes" are checkbox lists. Contexts you leave unchecked no longer count anywhere.
4. A context card folds whole, down to its header.
5. Metrics cards show a (?) and a link on the class name.

### 0.5.4

1. Options sit under the setting's title instead of in a right column. A saved value starts with its Data Mart icon.
2. "Search N more…" opens a list that floats over the rows below it, so the block doesn't grow.
3. "Core Business Entities" is merged into the "Goal & Core Classes" block, as "Core Classes". "Teams" are now "Contexts".
4. Contexts are a grid of bordered cards of equal height. Each card's label shows the context's description (rendered Markdown) and a link to its OWOX page on hover.
5. "Numbers on the Card" uses checkboxes, up to 3.
6. Every field with a schema description has a (?) that shows it.

### 0.5.3

1. Options sit under the question's title, each with its Data Mart icon, link and Recommended tag.
2. A long option list (12 or more options) gets a search field instead of "Show N more". Type to filter by Data Mart or field, pick with the arrow keys and Enter or a click. The pick shows as a checked radio.
3. The progress bar is the bottom edge of the sticky header. The "N recommended · N notices left" line scrolls with the blocks.
4. Section titles no longer show a count beside them.

### 0.5.2

1. A new plugin description: it says what Gyroscope shows, in plain terms.
2. Save sits in the Settings header, next to the change count and Discard.
3. The header, tabs and progress bar stay in view while the blocks scroll. A save error or notice stays in view with them.
4. The plan named in the description's Metrics table is offered first, with the date field it names, and the line Setup writes names the plan's date too.
5. Data Marts with a plan in their title and no primary key (such as "Plan Data_Revenue") are read as plans: their numbers are offered as plans, and come last as critical numbers. A keyed one ("Subscription Plans") stays an ordinary fact table.
6. A set row shows its value, with an edit pencil on hover instead of a Change link.
7. A hint is only as wide as its text, and the row separator starts at the title.

### 0.5.1

1. "Not needed" can be changed back, also on a skipped ratio.
2. The On-Track Margin keeps its Recommended tag after it is saved.
3. Fixes to the Change list of a set row.

### 0.5.0

1. Setup replaces Checkup and Metrics. Settings are stored as chosen, not computed.
2. The AI only recommends. Every question has a recommended option with or without an AI credential, and the AI can only pick from the options Gyroscope built.
3. Existing projects start from empty settings with recommendations for every question. The 0.4 threshold is kept, and the old core classes come back as recommendations.
4. Ratio metrics: divide one metric by another.
5. A member who can't access the project goal Data Mart sees the canvas centered on the nearest context critical number they can access, or is told to ask for access.
6. Removed: the AI model build, rebuild proposals and the industry setting.
7. Setup choices are radio lists with a (?) hint on each question and block. They are staged and written together by Save. Optional notices can be marked "Not needed".

## Develop

Use Node.js 24.22+ or 26.12+.

```bash
npm ci
npm test
npm run typecheck
npm run build
```

Use `npm run dev` to verify the page and `/owox` route locally. Test authenticated actions and schedules with an installed plugin in an OWOX test project.

## Release

1. Before the first deployment, provision a public Void project named `gyroscope` on `owox.app`. Save its project-scoped deploy token as the repository's `VOID_TOKEN` Actions secret. [Void CI credentials](https://void.cloud/reference/cli/project#void-project-token)
2. Deploy through [GitHub Actions](.github/workflows/deploy.yml). Pushes to `main` deploy the page at `https://gyroscope.owox.app/` and the action at `/owox`. Rerun the job in GitHub Actions to retry a failed deployment.
3. After deployment, check the plugin with `owox-ctl plugins check OWOX/gyroscope --ref main --version 0.6.0`. Adding a backend requires a new compatibility line. [OWOX plugin compatibility](https://docs.owox.com/docs/plugins/authoring-guide/#declare-actions)
4. Create a release with `gh release create v0.6.0 --target <full commit SHA> --generate-notes`.
5. In OWOX, open Plugins, then Publish Plugin, and choose "Only me" for testing. Create a schedule and verify its run under Plugins → Schedules.

## How it works

The [design spec](docs/superpowers/specs/2026-10-24-gyroscope-design.md) has the details. Each step below maps to a section.

1. Derive the ontology model: Gyroscope turns the saved Setup answers, Data Marts, references and contexts into classes, connections and metrics (spec section 5).
2. Date ranges: presets, the fact window, the forecast window and the comparison window, all in UTC (section 6).
3. Metrics: one query per metric, a forecast, plan values and statuses (section 7).
4. Canvas and card: layout by reference distance, context filters, and the metric card (section 8).
5. States: blocked, failed and loading screens, each with a fix or a retry (section 9).
6. Cache: the canvas reads cached results, and a refresh runs when the data is stale (section 10).
7. Schedules: the `warm-cache` action derives the canvas from project Setup using the schedule owner's Data Mart access. It stores query results for each Data Mart and date range in `mart-cache`, where the canvas can reuse them.

The [Setup spec](docs/superpowers/specs/2026-11-14-setup-tab-design.md) covers the Setup tab. The [shared ontology spec](docs/superpowers/specs/2026-11-11-shared-ontology-design.md) covers the shared model, core classes, the two views.
