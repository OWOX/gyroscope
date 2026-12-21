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

## Left to the builder

Exact spacing, the dot colour mix, and how the free zone and the tree share width on narrow screens.

## Not in scope

Pan and zoom, free positioning of cards, any change to stored settings.
