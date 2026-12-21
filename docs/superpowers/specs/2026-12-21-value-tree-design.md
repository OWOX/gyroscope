# Value tree: design

Date: 2026, Dec 21. Status: approved 2026, Dec 21.

This revises the [value flow design](2026-12-17-value-flow-design.md) of 2026, Dec 17. Where the two disagree, this one wins. The value flow is on `feat/value-flow` (pull request 21, open), so no released version has saved flows in the old shape.

## Problem

Settings asks the admin for causation twice: a stage column for each class, and links between classes. The Flow view then draws every class as one straight chain. That is a funnel. A business isn't one: ad campaigns and emails both bring visitors, and partners bring revenue without visitors at all. A member also can't choose which classes to look at.

## Goal

1. Settings defines one tree of classes for the project. The tree says only what causes what: the revenue class is on the right, and the classes that start the value (visitors, campaigns) are on the left.
2. Each metric can have a plan. Each class can have recommended metrics and recommended dimensions.
3. In the Flow view a member shows any classes from the tree. The view places each one left to right by causation. A class between two shown classes may be absent: Visitors then connects straight to Revenue.

## Agreed with the admin (2026, Dec 21)

1. The tree is strict: each class leads to exactly one class, and every path ends at the revenue class (option 5.1 in the chat).
2. A class's horizontal position is computed from the tree. Stage columns leave Settings.
3. In the Flow view a middle class may be absent. Its neighbours connect directly, with no hidden class between them.
4. Build by extending what exists (option 3.1 in the chat): keep `links`, add the one-outgoing-link rule, join two shown classes directly, teach the hand-made chart merging branches. No new dependency.
5. Settings must be as clear and visual as possible.
6. This reverses item 1 of "The Sankey (Flow) follows the value flow" in the Dec 17 design ("A member can't add, remove or reorder them").

## Non-goals

1. A class that leads to two classes.
2. A shared Flow view. Each member's shown classes stay their own.
3. Typed plan numbers. A plan stays a field of a plan Data Mart (`PlanDef`).
4. Flow steps on a metric read from a joined Data Mart.
5. The executive view on the main canvas, live numbers in Settings, lagged conversions, AI recommendations. All as in the Dec 17 design.

## Anti-goals

1. A ribbon whose numbers depend on a class the member doesn't see.
2. A Settings board where the admin positions cards by hand and the position can disagree with the links.

## Concepts

| Concept | Meaning | Example |
|---|---|---|
| Tree | The project's classes joined by "leads to" links | Ad campaigns → Visitors → Users → Revenue |
| Company level critical class | The class every other class leads to, directly or through others. It leads to nothing and holds the target metric. "Critical class" for short in this document; the interface always writes the full name. The admin asked for this name over "root", because a root leads the others and here every flow ends at this class | Revenue |
| Leads to | A class's single link toward the critical class | Visitors leads to Users |
| Depth | Links between a class and the critical class. The critical class is 0 | Visitors is 2 |
| Unplaced class | A class with no path to the critical class. It is defined but not in the tree | Support tickets |
| Recommended metric | A metric the admin marks for the Flow view | New users |
| Recommended dimension | A text or boolean field of the entity Data Mart the admin marks for Stack by | `channel` |
| Shown class | A class a member has in their Flow view | |
| Nearest shown class | From a shown class, the first shown class on its path to the critical class | Visitors → Revenue when Users isn't shown |

## Data structure

```ts
interface FlowSettings {
  classes: FlowClass[];
  links: FlowLink[];          // at most one per `from.classId`
}
interface FlowClass {
  id: string; name: string; entityMartId: string;
  order: number;              // among the classes that lead to the same class, top to bottom
  metrics: FlowMetric[];
  dimensions: string[];       // recommended dimensions: field paths in the entity Data Mart, in the admin's order
}
interface FlowMetric {
  // id, name, fact, plan, forecast, format, currency, onCard: unchanged
  recommended: boolean;
}
interface FlowLink {
  id: string; name: string;
  from: { classId: string; metricId: string | null };   // null until the admin picks the pair
  to: { classId: string; metricId: string | null };
}
```

The critical class isn't stored. It is the class that holds the target metric (`targetRef` over Setup's `goal`), so `goal` stays the only stored target, as the Dec 18 revision decided.

A link's metric pair becomes optional (builder's call). A drag or the "+" creates the link at once with both ends null, and the store keeps such a link. The panel shows "Pick the metrics" on it. Nothing reads the pair in this round.

`stages` and `FlowClass.stageId` go. `onCard` stays and still means "on the main canvas card". `recommended` is separate, because a card holds 3 metrics and the Flow view has no such limit.

### Reading a flow saved in the Dec 17 shape (builder's call)

1. `stages` and `stageId` are ignored.
2. When a class has several outgoing links, the first in the saved array stays and the rest drop. A link out of the critical class drops.
3. `dimensions` defaults to empty and `recommended` to false.
4. A flow is no longer null when it has fewer than two stages. It is null only when the `flow` key is absent or not an object.
5. The result shows as unsaved changes when it differs from what is stored, as any other edit.

## Rules

These replace R4 to R7 of the Dec 17 design. R1, R2, R3 and R8 stay.

| # | Rule | When broken |
|---|---|---|
| T1 | A class leads to at most one class | Can't be produced: picking a new "leads to" replaces the old link |
| T2 | Links form no loop | Refused, with a tooltip: "This would make a loop" |
| T3 | The critical class leads to nothing | Can't be produced: the critical class's "Leads to" is read-only ("Holds the target metric"), and the critical class can't be dragged onto a card. Starring a metric on another class makes that class the critical class and removes its outgoing link, after a confirmation |
| T4 | Every other class has a path to the critical class | A class without one is unplaced and sits in the tray, with a count in the toolbar |
| T5 | A recommended dimension is a text or boolean field of the entity Data Mart | The picker lists only those. A saved one that is gone shows the R8 warning |

Warnings never block Save.

## Settings: the tree board

The board draws the tree and nothing else. The admin never positions a card. A card's column is its depth, with the critical class in the rightmost column. A card's row comes from its `order` among its siblings, and a class sits level with the middle of the classes that lead to it.

```
 Starts here ────────────────────────────────────────────────────────▶ Revenue

 ┌ Ad campaigns ──┐
 │ Cost        ●○ │──┐
 └────────────────┘  │    ┌ Visitors ──────┐
                     ├───▶│ Sessions    ●● │──┐
 ┌ Emails ────────┐  │    └────────────────┘  │    ┌ Users ─────────┐       ┌ Revenue ──────────┐
 │ Sent        ●○ │──┘                        └───▶│ New users   ●● │──────▶│ ★ Net revenue  ●● │
 └────────────────┘                                └────────────────┘  ┌───▶└───────────────────┘
                                                   ┌ Partners ──────┐  │
                                                   │ Referrals   ●○ │──┘
                                                   └────────────────┘

 Not in the tree yet (1)   [ Support tickets ]   Drag a class onto the class it leads to
```

1. A direction bar across the top replaces the column headers: "Starts here" at the left end, the critical class's name at the right end, an arrow between them.
2. A card shows what it shows today: name, entity Data Mart, metrics with their dots, the ★. The critical class's card carries a "Company level critical class" label. A recommended metric carries a small "Recommended" mark, and the card foot says "2 recommended dimensions" when the class has any.
3. An arrow runs from a card's right edge to the left edge of the class it leads to. Arrows into one class join into a single line before they reach it. The link's name stays in a pill on the arrow.
4. **Set what a class leads to.** Drag the card onto another card. While dragging, cards that would make a loop dim, and the card under the pointer shows "Leads to <name>". Dropping on the tray takes the class out of the tree. The classes that lead to the dragged card move with it and keep their links (builder's call), so one wrong drop loses nothing.
5. **Add a cause.** Each card has a "+" on its left edge. It opens the Data Mart picker and adds a class that leads to this card. "+ Add class" in the toolbar stays and adds to the tray.
6. **Reorder.** Drag a card up or down among its siblings.
7. **The tray** under the board holds unplaced classes as small cards. A tray card that other classes lead to shows "+2 causes" and carries them along when dragged back. The tray draws no arrows. With no critical class (no goal, or the goal's class isn't in the flow), the board shows a slot at the right that isn't a drop target: "Star the target metric to set the Company level critical class".
8. **Keyboard and screen readers.** The class panel's "Leads to" select does everything a drag does. The board is a `tree` for assistive technology, with each class a `treeitem` under the class it leads to.
9. Removing a class with causes asks first. Each cause goes to the tray with its own causes still attached.
10. Read-only for members, as today: no handles, no "+", no drag.
11. Drawing stays hand-made SVG.

### Class panel

1. "Stage" goes. "Leads to" becomes one select: every class that wouldn't make a loop, and "Nothing (not in the tree)". Under it, the link's name and its metric pair, as today.
2. Each metric row gets a "Recommended" switch. Fact, Plan and Forecast rows don't change, and Plan stays optional.
3. A new "Recommended dimensions" row is a multi-select of the entity Data Mart's text and boolean fields (the Flow view's Stack by list), reorderable.
4. A hint under both: "Shown first in the Flow view. Leave empty to show all."

### First open

The proposal keeps its Dec 17 rule of reproducing the current settings. The goal's class becomes the critical class. Every core class goes to the tray, because nothing saved says what it leads to and a guessed cause would look like a fact. The board opens with a one-line hint: "Drag each class onto the class it leads to".

### Write-back to the legacy keys

Unchanged, except `coreClasses` (builder's call). The 7-class cut keeps the classes nearest the critical class, then by `order`, with unplaced classes cut first. The kept classes are then written deepest first, so the main canvas still reads left to right. The toolbar note names the classes that were cut. Cutting from the far end keeps the Flow view's default path to the critical class whole.

## Flow view

### Which classes are shown

1. A member's preferences get `shown: string[] | null` (entity Data Mart ids, as the other step preferences use). `null` means the member hasn't chosen, and the default applies. The old `selected` list stays ignored.
2. **Default.** The critical class, then the first class that leads to it, then the first that leads to that one, and so on to a leaf or to 8 classes. A class that can't be a step (see "When a class can't be added") ends the walk.
3. **The critical class is always shown** and has no Remove (builder's call: every ribbon needs a class to end at, and the tree's point is the path to revenue).
4. **Add.** "+ Add class" in the Flow toolbar opens a menu of the tree's classes that aren't shown, indented by depth and in board order. Unplaced classes aren't listed.
5. **Remove.** "Remove from flow" in the step's menu.
6. The limit stays 8 shown classes (`FLOW_MAX`).
7. Step metric, Stack by, collapsed nodes and filters stay per member and per class. Removing a class keeps them, so adding it back restores them.

### When a class can't be added or removed

The menu item is dimmed and its hint says why. Checks run in this order.

| # | Case | Hint |
|---|---|---|
| 1 | 8 classes are shown | "A flow takes up to 8 classes" |
| 2 | The class isn't on the main canvas, or the member can't read its Data Mart | "You don't have access to <name>" or "<name> isn't on the canvas" |
| 3 | No metric a flow can add up | "<name> has no metric a flow can add up" |
| 4 | After the change, some shown class and its nearest shown class would have no OWOX relationship path | "<a> and <b> have no relationship. Show <class between them> to connect them" when a class between them would fix it, else "<a> and <b> have no relationship, so the flow can't join them" |

Check 4 covers adding (the new class to its nearest shown class, and each shown class whose nearest shown class becomes the new one) and removing (each class that led to the removed one, to its new nearest shown class).

The Flow button is off, with a tooltip, when there is no saved tree, no critical class, or the default can't reach 2 classes. If a saved `shown` list no longer passes the checks (the tree or the relationships changed), the classes that fail drop from the view and a toolbar note names them.

### Layout

1. Columns are counted among the shown classes only: a shown class's column is the number of shown classes on its path to the critical class. The critical class is rightmost. A skipped class leaves no gap.
2. Several classes can share a column. They split the column's height evenly, top to bottom in board order, so a class sits near the classes that lead to it. Each class keeps its own scale, as each step does today.
3. Each class has its icon and its metric button above its own block, not above the column.
4. Each class's ribbons go to its nearest shown class. When several classes lead into one, the left edge of each target node is split evenly between them, and each class's ribbons are drawn inside its share (builder's call, marked for review: the same revenue can come through a campaign and an email, so the shares can't be added up; a ribbon's tooltip gives the real numbers). A ribbon's width is measured on the target's own scale and then shrunk to the share. It is never stretched, so a class that brings 10% of revenue draws a tenth as wide as one that brings all of it, and the rest of its share stays empty.
5. Collapse works as today. The critical class has no Collapse.

### Queries

1. One node read per shown class, as today.
2. One link read per shown class other than the critical class: the class and its nearest shown class, joined by `joinOf` over the OWOX relationship path. No read touches a class that isn't shown.
3. The read cache, the pool of 4 and the row limits don't change.

### Metric and Stack by menus

1. **Metric** lists the class's built-in count first ("Count unique", as today, always in the first list; builder's call), then the class's metrics from Settings whose fact is in the entity Data Mart, not only the card's metrics. Sum and Count unique are offered. The others stay dimmed with "No Sum or Count unique". A metric read from a joined Data Mart is dimmed with "Read from <Data Mart>, not available in the flow yet".
2. When the class has recommended metrics, the menu lists them first, then a "Show all" item. "Show all" keeps the menu open and lists the rest under a separator. The current choice is always listed, recommended or not.
3. When the class has no recommended metrics, the menu lists all of them and has no "Show all".
4. **Stack by** follows the same two rules with the recommended dimensions. "No stacking" is always first.
5. A step's default metric is the first recommended metric a flow can add up, else today's default.

## Approaches considered

| # | Approach | Outcome |
|---|---|---|
| 1 | Keep `links` with one outgoing link per class, drop stage columns, join two shown classes directly, extend the hand-made chart | Chosen: causation is stored once, saved flows stay readable, a skipped class costs one direct join |
| 2 | Query a skipped class anyway and pass its ribbon through unseen | Dropped: a ribbon's numbers would depend on a class the member can't see, and a three-way join per skipped class is slower |
| 3 | Replace the chart with `d3-sankey` | Dropped: a new dependency, and collapse, stacking and per-step scales would be rewritten around its layout |
| 4 | Links as a graph (a class may lead to several) | Dropped by the admin: the chart would draw splits, and a split shows the same objects twice |
| 5 | Keep stage columns and change only the Flow view | Dropped by the admin: Settings wouldn't become a tree |

## Left to the builder

1. Component split and file layout. Whether the board's tree layout shares code with the Flow view's column layout.
2. Arrow routing and the drag affordances' exact look, within what "Settings: the tree board" fixes.
3. How a step resolves a metric that isn't on the main canvas card (the Flow view reads it from the tree; the pinned card shows its usual key metric when the step's metric isn't on it).
4. The least height of a class block when a column holds many classes, and when the chart grows taller instead.
5. Release number (0.8.0 isn't released, so this can ship inside it).
