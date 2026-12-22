# Value tree on a canvas, class sheet, standard Save

Revises the Settings part of [the value tree design](2026-12-21-value-tree-design.md). The Flow view, the data model and the store are untouched. Requested 2026, Dec 21.

## Why

The Value flow tab has three zones today: a toolbar with "+ Add class", the tree, and a grey "Not in the tree yet" tray. The class panel is docked on the right and squeezes the tree. The admin wants one canvas, the OWOX Sheet for editing a class, and a Save button of the standard size.

## Approaches

| # | Approach | Trade-off | Picked |
|---|---|---|---|
| 1 | One dotted canvas. Unplaced classes are free cards on its left, with a dashed "Add class" card among them. Class editing in the modal Sheet | One surface. The tree is dimmed while a class is edited | Yes, by the admin |
| 2 | Every eligible Data Mart shown on the canvas before it is a class | Floods the canvas in a large project | No |
| 3 | A docked panel with a show and hide toggle | Not the OWOX Sheet pattern, takes 420 px | No |

## Design

### 1. Canvas

1. The tree and the unplaced classes share one surface, `.gy-vf-canvas`: a bordered, rounded box with a dotted background (`radial-gradient` dots, 16 px step, from `var(--border)`), `overflow-x: auto`, and a minimum height of 20rem.
2. Inside, left to right: the free zone, then the tree.
3. The free zone is a column 14rem wide, a `section` with `aria-label="Not in the tree yet"`. It has no grey background and no heading. It holds the unplaced class cards (the same small cards as today, with their "+N causes" foot) as a `role="list"`, and under them the dashed Add class card.
4. The Add class card is the existing `AddClass` picker with a dashed card as its button: text "+ Add class", same width as a class card, 1.5px dashed border. It is absent when read only. The toolbar no longer has an Add class button. The hint and the legend stay in the toolbar.
5. In read only mode with no unplaced classes the free zone is not rendered.
6. A dragged card dropped on the canvas anywhere outside a placed card takes the class out of the tree (what a drop on the tray did). While such a drop is possible and the pointer is over the canvas but not over a card, the free zone shows a dashed primary outline.
7. The "Starts here" direction bar is removed (asked 2026, Dec 21). The tree reads left to right without it.
8. When no class holds the target metric, the dashed "Star the target metric to set the Company level critical class" slot stays at the right of the canvas.
9. The "+" on a placed card, which adds a cause, is unchanged.
10. The `allInTray` note in `ValueFlowTab` stays.

### 2. Class sheet

1. Clicking a card opens `Sheet` from `src/ui/Sheet.tsx` in place of the docked `aside`. The `.gy-vf-has-panel` two-column layout and `.gy-vf-panel` are deleted.
2. Title: the class name. Description: "Company level critical class" for the critical class, "Class of the value tree" otherwise.
3. The sheet body (`.gy-sheet-body`) holds what `ClassPanel` holds today, minus its own header row and Close button. Fields are grouped in white cards as in `ScheduleForm`: one for name, entity Data Mart and "Leads to" with its link fields, one for metrics, one for recommended dimensions. "Remove class" stays last in the body.
4. The footer (`.gy-sheet-footer`) has one full-width primary button "Done" that closes the sheet, and under it the muted line "Changes are kept as a draft until you save Settings". It is "Close" with no line when read only.
5. Edits still stage the draft at once. Closing never discards.
6. The X, Escape and a click on the dim area close the sheet. Focus returns to the card. Escape inside an open list or a confirm dialog closes only that.
7. Confirm dialogs (`ConfirmDialog`) and the `MultiSelect` list must work inside the sheet: reachable by keyboard and by pointer, not inert, not clipped.
8. After "Remove class" is confirmed the sheet closes.

### 3. Save button

The Save button in the Settings header (`SetupSaveControls` inside `.gy-settings-header`) gets the OWOX default size: height 2.25rem, padding 0 1rem, font-size 0.875rem. Other buttons keep their size.

### 4. No class name field

Done in `bfa7cda`. A class carries its Data Mart name. The sheet has no "Class name" field, and picking another entity Data Mart renames the class.

### 5. Searchable dropdowns, Data Mart over field

Asked 2026, Dec 21, option 2.1 picked by the admin.

1. Every dropdown in the class sheet is the searchable `Select` from `src/ui/Select.tsx` (a text input filters the list). No native `<select>` is left in `ClassPanel` or `MetricEditor`. Read only mode still shows plain text.
2. `SelectOption` gains an optional `group` string. An option with a group is drawn on two lines: the group on top (small, muted), the label under it. Search matches the label, the group and the keywords. The closed control shows "group · label".
3. One dropdown replaces each "Data Mart" + "field" pair. The group is the Data Mart title, the label is the field.
   1. "Fact of <metric>": every numeric field of the entity Data Mart and of the Data Marts it joins. Picking a field of another Data Mart resets the date field to that mart's first date candidate. Picking a field of the same mart keeps the date field.
   2. "Plan of <metric>": "Not set" first, then every series field of every usable Data Mart. The plan's date field keeps its own dropdown, shown once a plan is set.
   3. "Forecast field of <metric>" (when the forecast is "A Data Mart field"): the same list without "Not set", with its own date field dropdown.
4. The link dropdowns "From metric to <class>" and "To metric of <class>" list the class's metrics with the metric's fact Data Mart title as the group.
5. "Recommended dimensions" (`MultiSelect`) gets a search input if it has none, and each item shows the entity Data Mart title over the dimension.
6. "Entity Data Mart", "Leads to", aggregation, date fields, plan shape, forecast kind and format are single-line searchable dropdowns.
7. A current value that is no longer in the list (a removed field or mart) stays visible and selected, as today.
8. Every dropdown opens above the sheet without clipping, and Escape in an open list closes only the list.
9. Search placeholders: "Search fields" for field lists, "Search Data Marts" for "Entity Data Mart", "Search classes" for "Leads to", "Search" elsewhere.

### 6. Arrow ends can be dragged

Asked 2026, Dec 21, option 2.3 picked by the admin.

1. Each arrow on the canvas has two handles for an editor: one at its beginning (the right edge of the class it comes from) and one near its end. Arrows into the same class meet before a shared arrowhead, so each arrow's end handle sits on its own curve, where the handles of sibling arrows do not overlap. Handles are small circles, blue, hidden until the pointer is on that arrow, with a grab cursor (changed 2026, Dec 21: the end handle sits on the arrowhead, not along the curve). Read only mode has none.
2. Dragging uses pointer events. While dragging, a dashed line runs from the fixed end to the pointer, the card under the pointer is highlighted the way a drop target is today, and cards that would be refused are dimmed. Escape or a pointer cancel ends the drag with no change.
3. End handle dropped on a placed card: the class the arrow comes from now leads to that card (`setLeadsTo`). The link keeps its name and its from metric; its to metric is cleared.
4. Beginning handle dropped on any other card, placed or free: that class takes over the arrow. It now leads to the arrow's target, any link it had before is replaced, and the class the arrow came from goes to the free cards with its causes still attached to it. The link keeps its name and its to metric; its from metric is cleared. This is one pure function in `src/value-flow/tree.ts`, `moveLinkStart(flow, linkId, newFromId, criticalId): FlowSettings | string`, with unit tests.
5. Either handle dropped on empty canvas: the link is removed and the class it came from goes to the free cards.
6. A drop on the card the handle already belongs to changes nothing.
7. Refusals use the existing texts in the status line ("This would make a loop", "Holds the target metric") and change nothing. The Company level critical class can never take over a beginning.
8. The handles are pointer only. The keyboard path stays the "Leads to" dropdown in the sheet.
9. Dragging whole cards works as before.
10. The toolbar hint for an editor reads "Drag a class onto the class it leads to, or drag either end of an arrow to another card. Click a card to edit it."

## Left to the builder

Exact spacing, the dot colour mix, and how the free zone and the tree share width on narrow screens.

## Not in scope

Pan and zoom, free positioning of cards, any change to stored settings.

## Addendum: composite primary keys (asked 2026, Dec 21)

A Data Mart with several primary key fields has a composite primary key. It can define a class. The object of such a class is one distinct combination of its key fields (for "Revenue. Fact", one month of one customer).

1. The picker offers a Data Mart when OWOX can count its key (`mainUniqueCountKeyFields` is not empty), or when it has exactly one primary key path and that field is connected. A composite-key Data Mart that lost a key part (OWOX returns no key list) is not offered, and neither is a single-key one whose key is disconnected. The rule "exactly one primary key" is gone from the picker, from the proposal built from Setup, and from the Setup check on core classes; those two accept any primary key path. A Data Mart with no primary key cannot be a class.
2. The count of a class's objects is OWOX's own Unique Count, which counts distinct primary keys of any shape. Gyroscope already asks for it (`uniqueCount` in `src/metrics/query.ts` and `src/flow/queries.ts`), so no query changes are expected. Confirm this in the code before relying on it, and confirm in the OWOX backend (`/Users/flakss/Projects/owox-data-marts/apps/backend`, read only) that Unique Count covers every primary key field.
3. A card shows "ID month + customer_id" for a composite key OWOX can count, "ID users_id" for a single key, and "no primary key" when the Data Mart has no key or its composite key lost a part.
4. In the class sheet, the unique count metric of a class with a composite key shows its fact as read-only text "Unique count by month + customer_id" in place of the fact and aggregation dropdowns, because it is not a count of one field. A single key keeps today's controls.
5. Copy: the picker's empty state is "No Data Marts left with a primary key". The note for a Data Mart skipped by the proposal is "Not added: <title> has no primary key". The Setup check passes for any primary key and its failing text is "<title> has no primary key".
6. Stored settings keep their shape and version. Classes saved before this change behave as before.
7. Accepted asymmetry. On a composite key, COUNT_DISTINCT of the first key field is the Unique Count, while COUNT_DISTINCT of any other key field is a plain count of that field.

## Addendum: the goal is a Data Mart, suggestions below the canvas (asked 2026, Dec 21)

Terms in the app: the Settings tab and the view on the main canvas are named "Funnel".

### A. The goal is a Data Mart

1. The goal of the funnel is the Data Mart that owns the critical number, which is Setup's goal (`settings.goal.martId`; Setup reads it from the project description). It is no longer "the class that holds the starred target metric".
2. `criticalClass(flow, goal)` in `src/value-flow/rules.ts` returns the class whose `entityMartId` is `goal.martId`, or null when there is no goal or no such class. Everything that uses the critical class keeps working through it (tree layout, refusals, write-back, the Funnel view).
3. The goal class is always in the funnel. When a flow is loaded with the graph at hand and it has no class on the goal Data Mart, one is added, built like a new class. This happens where `titleClasses` runs today (`useSetup.reload`), for the saved baseline and for a staged draft alike, so it does not count as an unsaved change; it is stored on the next real save. With no goal in Setup nothing is added.
4. The goal class cannot be removed, cannot lead to another class, and its entity Data Mart cannot be changed on the Funnel tab. The refusal text is "This is the goal. Change the critical number in Setup."
5. The target star is gone from the Funnel tab: no "★ Target" button and no star marks in the class sheet, no "Make … the Company level critical class?" dialog, and `setTarget` is no longer called from this tab. The critical number, its date field and its plan are set in Setup, as today. The goal metric still shows in the goal class's sheet as read-only with the "Set in Setup, Goal" button, as today for the target metric.
6. The words "Company level critical class" appear nowhere in the app. Replacements: the sheet description of the goal class is "Goal of the funnel"; the dashed slot on an empty canvas reads "Set the critical number in Setup. Its Data Mart is the goal of the funnel."; the Funnel view blocker reads "The funnel has no goal yet. An admin sets the critical number in Setup."; the warning "The target metric … isn't in the funnel. Star a metric or add one for it." is removed, because the goal class is always present.
7. On the canvas the goal class is the rightmost card and carries no label or special border.
8. Stored settings keep their shape and version. A flow saved earlier, where the critical class was the class holding the target metric, resolves to the same class (the star was only allowed on a metric of the class's own Data Mart).

### B. Below the canvas

1. The canvas holds only the tree. The free zone on its left is gone.
2. Below the canvas is one row, a `section` with `aria-label="Not in the funnel"` and the visible heading "Mentioned in contexts and the project description". It holds, in this order:
   1. Saved classes that are not in the tree (they keep their metrics), as cards.
   2. Suggested Data Marts: every Data Mart that is mentioned in the project description or in a context's description, can define a class (the picker's rule), and has no class yet. A Data Mart is mentioned when the description contains a link to it (`/data-marts/<id>`) or its exact title. Order: project description first, then contexts in their order, each by first position in the text. Each Data Mart once.
   3. The dashed "+ Add class" card with its search picker, for any other Data Mart. Absent when read only.
3. Suggested cards look like class cards (same component, same badges) with a dashed border.
4. Dragging a card from the row onto a card in the tree puts it in the tree, leading to that card. A suggested Data Mart becomes a class at that moment. Dragging a tree card onto the row takes it out of the tree (it stays as a saved class in the row). A drop on empty canvas no longer unlinks.
5. Clicking a saved class card opens its sheet, as today. Clicking a suggested card (or Enter or Space on it) makes it a class, which stays in the row, and opens its sheet, where "Leads to" places it.
6. When the row would be empty for a member (read only, nothing unplaced, no suggestions), it is not rendered. Members see saved unplaced classes and suggestions read-only, and cannot drag or click to add.
7. The note "Drag each class onto the class it leads to" (`allInTray`) is removed.
8. Arrow handles: an end dropped on empty canvas still removes the link, and the class goes to the row.

## Addendum: cards look like the Data Mart card of the Data Flow plugin (asked 2026, Dec 21)

1. A class card shows nothing metric-like or key-like. The "ID …" and "no primary key" lines are gone.
2. Head: the Data Mart's icon, its title, and a link "Open this Data Mart" to `/ui/<projectId>/data-marts/<id>`, opened through the host's `onOpen` like the main canvas cards.
3. One badge row: the definition type with its icon, "N fields", triggers and relationships when above zero. A relationship is another Data Mart this one joins directly, counted once, never itself.
4. Foot, in order: data quality, freshness (once measured), contexts under their picked icons (folded into a count when they would spill), what it is shared for, whose it is.
5. Tree cards, saved cards in the row and suggested cards share the card, and members see the same icons. The card border keeps the funnel's own states.
6. Data comes from the Data Mart list entry and the graph already loaded. The only new call is the data quality summaries POST, made when the Funnel tab opens and again on Refresh and after a Save reload. Until the summaries are read, and when the call fails or the host can't make it, a card has no quality mark. Once they were read, a Data Mart they lack shows the shield "Unknown".
7. Every field of the list entry is read loosely: one of the wrong type leaves that part of the card out and never fails the card.
8. Only the open link and the quality link are tab stops. The freshness, contexts, sharing and people marks are for the pointer, and their words reach assistive technology through the card's description. A card that is a button holds no link: its links sit beside it. A drag that starts on a link or a mark does not drag the card.

## Addendum: the class sheet is a metrics checklist (asked 2026, Dec 21)

The owner: "in panel on the right show metrics block only with list of supported metrics (sum aggregation is required). once metric is checked, show option to set plan metric. It must be searchable from this and joinable data marts. If metrics from this data mart is selected as plan, it must be disabled in a list below." Where the words leave a choice, the coordinator made these calls.

A. Sheet content. Header: the class name, subtitle "Class of the funnel" ("Goal of the funnel" for the goal class). Body: one block, "Metrics". Footer: "Remove class" (refused for the goal with the existing text) and "Done" with the draft note. Gone from the sheet: Entity Data Mart, Leads to, Move up and Move down, the arrow's metrics and link name, Aggregation, Fact date field, Forecast, Format, "On the card", "Recommended", "+ Add metric" and the recommended dimensions. Their saved values stay as stored: opening the sheet, checking or unchecking another metric, or saving never clears or rewrites them. Arrows and order stay on the canvas.
B. The list. One row per field of the class's Data Mart that OWOX can sum (`allowsAggregation(field, 'SUM')`), connected leaves only, calculated metrics left out, in the order and with the labels the Fact picker had. A row has a checkbox, the label, and the field path muted when it differs. A "Search metrics" input shows above a list of more than 8 rows. Empty: "This Data Mart has no field OWOX can sum."
C. Checking adds a metric: fact on this Data Mart with SUM, the field label as its name, the first date field of the Data Mart, the format from the field label, `onCard` while the class has fewer than three on-card metrics, the other flags off. Unchecking removes it and clears the metric of any arrow end that named it. A saved metric that sums a field of this Data Mart shows as that row, checked.
D. A saved metric the list cannot express (another aggregation, a calculated metric, a fact on another Data Mart, a field that is gone) shows as an extra checked row at the top with its saved name and, muted, its aggregation in words ("Count distinct of users_id"). Unchecking removes it for good in the sheet; Discard on the page restores it. It keeps its plan picker. The count of the class's key is not one of them: it is the Unique count row (see the addendum on the Unique count row).
E. The goal class: the critical number's metric is the first row, checked and disabled, with the note "Critical number, set in Setup". Its plan is shown read only from Setup.
F. Plan. Under each checked row a searchable dropdown "Plan of <metric name>", "Not set" first, options grouped by Data Mart: the summable fields of this Data Mart and of the Data Marts it joins directly. It stores the same plan as before (Data Mart, SUM measure, date field, shape): a field of the Data Mart the plan already reads keeps its date field and shape, another starts at its first date field. A saved plan outside the offered fields shows as the current value.
G. No field is both. A field of this Data Mart that is the plan of a metric of the class is disabled and unchecked in the list, with the note "Plan of <metric name>". A field checked as a metric is a disabled option "Checked as a metric" in the plan dropdown, and a metric's own field is not offered. The goal's plan from Setup counts as a plan.
H. Warnings that ask for a setting the sheet no longer sets stay warnings (they never block Save); see the builder's report for the list.
I. Members see the same list with everything disabled and plans as text.
J. Each checkbox is named by its metric, the plan dropdown by "Plan of <name>", and a disabled row names its reason through `aria-describedby`.

### K. Date field block (the coordinator's reading of "Before metrics block add data field section in right panel", and "From the same data mart only")

1. A block "Date field" sits above "Metrics": one searchable dropdown "Date field of <class name>" over the date fields of the class's own Data Mart (`dateCandidates`), never a joined one, with no "Not set". A Data Mart with no date field says "This Data Mart has no date field." and has no picker.
2. It stands for the fact date field of the class's metrics whose fact is on this Data Mart. It shows the field they share, "Several date fields" while they differ (nothing is written until a pick), and with no such metric the default a new metric would get. A saved value that is no longer offered (gone, or a joined field) shows as the current value until replaced.
3. A pick is written in one change as the fact date field of every metric of the class whose fact is on this Data Mart and as the plan date field of every plan of the class that reads it and was following its metric's fact date field; a plan with a date field of its own keeps it. Facts and plans on other Data Marts and the goal's critical-number metric (its date comes from Setup) are never written. Metrics checked afterwards take it.
4. With no metric to carry it, the pick lives in the sheet's state until the next check; no new key is saved.
5. Members see the value, disabled.

### L. Review changes to the checklist

1. A goal that sums a listed field shows as the locked first row only; the field has no second row.
2. Checking a metric starts from the metric as saved in the loaded flow, then the stored legacy plan and format of its id, then the defaults.
3. A Data Mart that cannot be read says "This Data Mart couldn't be read."; saved metrics show as plain checked rows and the date field shows disabled. A count of the class's key reads "Unique count by <key fields>". A metric read through a joined Data Mart has no plan picker; a saved plan stays stored.
4. Rows are identified by their place in the class, so two stored metrics with the same fact are two rows and unchecking removes only the one.
5. The missing recommended dimension warning is no longer raised; the missing date field warning stays, and the Date field block clears it.

## Addendum: card controls (asked 2026, Dec 21)

1. The + that adds a class and the × that removes one show while the card's wrapper is hovered, a control in it has keyboard focus (`:focus-visible`), or the picker is open; a mouse click on the card does not leave them showing. Hidden, they take no pointer. A screen without hover (`hover: none`) always shows them. Both stay in the DOM and the tab order, with the funnel's focus ring. Their glyphs are drawn icons, centred by flex.
2. The × sits half over the card's top right corner, named "Remove <name>". It asks with the same dialog as "Remove class" in the sheet, and removes the class and its links; both work out the removal from the flow as it is when confirmed (`removalOf`). A class that is in the row gets "<name> and its metrics will be removed.", plus " Classes that led to it stay in the row." when some did lead to it. After the removal focus goes to the next card in board order, the row's after the tree's, else the row's "+ Add class". Tree cards and saved cards in the row have it; suggested cards, the goal card and members do not. It is a sibling of the card, so it never selects, drags or opens the sheet, and it stays clear of the open link.
3. The badge row is "N fields" only; the kind, triggers and relationships are not read.
4. The open link and the quality link go to the same pages the main canvas card opens (the Data Mart's overview and quality pages), through one helper. Both are real anchors with the page's address, for copying. The sandbox blocks `target="_blank"` and the host's `openExternal` drops anything but https, so every primary click, whatever the modifier keys, and a middle click are taken over: an https page opens in a new tab through `openExternal`; on an http host the page opens in place through the app's own `navigate`, which asks about unsaved changes and refuses during a save. The address takes the host's origin from `ui.link`, then `ctx.appOrigin`, then the Data Flow plugin's `https://app.owox.com`. Nothing else navigates the Settings page.
5. From a card's +, the Add class picker also offers a saved class in the row, marked "In the row below", when its Data Mart has exactly one class, none in the tree, and is not the goal's. Picking it links that class to the card with its id and metrics as saved; its own link to another class in the row is replaced, since a class leads to one class. The row's "+ Add class" offers only Data Marts with no class anywhere.
6. The canvas has no dot pattern.

## Addendum: the Unique count row (asked 2026, Dec 21)

1. The Metrics list starts with a "Unique count" row, after the locked goal row. Its muted text is "by <key>" (a composite key reads "by a + b"). It is offered when the Data Mart can be a class (`canDefineClass`), and not otherwise.
2. Checking it writes the metric the class got when it was created, built by `uniqueCountFlowMetric`: id `<mart>:<first key>:COUNT_DISTINCT`, fact `COUNT_DISTINCT` of the first key field with kind `flow`, name and alias the Data Mart's title, number format, no plan, no forecast. The date field is the class's own, and it is on the card while there is room. It seeds from the saved or the stored value like any other row. Unchecking removes it.
3. A saved count distinct of the class's key shows as this row, checked. A count distinct of another field, or of a key that is not the class's, stays an extra row. When the goal's critical number is the unique count, the locked goal row is the only one.
4. A checked row has the Plan picker, and rule G applies as for the other rows. The checkbox is named "Unique count" and described by "by <key>".
5. In every row of the list the checkbox, the name and the muted text are centred on each other (`align-items: center`, no margin on the native checkbox), and a row with nothing under its first line has equal space above and below.
