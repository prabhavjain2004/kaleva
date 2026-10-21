# UX — Phase 3: Menu

IDs: `UX_3.T.S`. Related: `PRD_3.*`, `HLD_3.*`, `Tech_3.*`. Index: [README.md](./README.md).

**What this phase delivers:** the menu builder, modifier editor, outlet overrides, preview, import wizard and featured-dishes picker.
**Depends on:** Phase 2 setup, Phase 0 components.

---

## UX_3.1 — Menu builder

### UX_3.1.1 — Layout [Decided]
```
+------------------+-------------------------------------------+
| Categories       | Paneer Tikka                    [Published]|
|  Starters  (12)  |-------------------------------------------|
|  Mains     (18)  | Photo [ drop an image here ]               |
|  Breads     (6)  | Name         [ Paneer Tikka        ]       |
|  Desserts   (5)  | Description  [ ...                 ]       |
|  + Add category  | Veg / Non-veg  (o) Veg  ( ) Non-veg ( ) Egg|
|                  | Kitchen counter [ Tandoor        v ]       |
|                  | Prices   Half  Rs 180   Full  Rs 320       |
|                  | Extras   [ Add a group of extras ]         |
+------------------+-------------------------------------------+
```
- Two panes on desktop: categories (and items) on the left, the editor on the right. On a phone the editor opens as a full screen after tapping an item.
- Items are listed under their category. Drag handles reorder items and categories. A keyboard alternative (move up, move down) is provided.
- Each item row shows photo, name, price range, dietary mark and an availability switch.

### UX_3.1.2 — Item editor fields [Decided]
Photo, name, description, dietary mark (required), kitchen counter (only when the outlet has several), prices (one row per size, with "Add a size" for more), tax rate, extras groups, "Sold out today" switch, published switch.

### UX_3.1.3 — Dietary marks [Decided]
The `DietaryMark` component draws a square outline with a circle for veg (green), a triangle for non-veg (red) and an egg symbol for egg. Verify the exact marks against current Indian food-labelling convention when building. The mark always sits beside the item name in lists and on customer screens.

### UX_3.1.4 — Quick actions [Decided]
From the list: toggle sold out, publish or hide, duplicate item. Multi-select for bulk "Mark sold out", "Hide", "Move to category".

### UX_3.1.5 — Money input [Decided]
Price fields accept rupees with up to two decimals, show a rupee prefix, use the numeric keypad on phones and store paise. A blank price on a published item is an error shown next to the field.

## UX_3.2 — Extras, availability and outlets

### UX_3.2.1 — Extras groups editor [Decided]
A group has a name, "Customers must choose" (required or optional), "Choose at least" and "Choose at most" numbers, and a list of choices each with an optional extra price. A one-line summary appears under the group in plain words: "Required. Choose 1." or "Optional. Choose up to 3."

### UX_3.2.2 — Outlet differences [Proposed]
In multi-outlet mode an "Outlets" tab on each item shows a table: outlet, price, available, visible. A cell that differs from the restaurant default is highlighted with a "Different here" tag and a "Reset to default" link.

### UX_3.2.3 — Time-based menus [Proposed]
A "Only available at certain times" option on a category or item opens day and time pickers and shows "Breakfast: Mon to Sat, 7:00 am to 11:00 am".

## UX_3.3 — Images

### UX_3.3.1 — Guidance [Decided]
Photos are 4:3. The uploader says "Use a photo at least 800 pixels wide." It crops with a preview, compresses, shows progress and fails clearly ("This file is too large. Maximum 5 MB.").

## UX_3.4 — Preview and publishing

### UX_3.4.1 — Preview [Decided]
A "Preview" button opens a `PhoneFrame` showing the menu exactly as customers see it, for the chosen outlet and time. A banner reads "Preview. Customers cannot see unpublished items."

### UX_3.4.2 — Publish feedback [Decided]
Publishing shows a notice "Published. Customers can see this now." Changes to a published item save immediately, with a small "Saved" marker. A "History" drawer lists changes: who, when, what changed.

## UX_3.5 — Import

### UX_3.5.1 — Wizard [Decided]
Steps: Download the template, Upload your file, Check results, Import. The check step lists problems by row ("Row 14: price is missing") with a link to fix and re-upload. The button reads "Import 86 items" and is disabled while errors remain.

## UX_3.7 — Featured dishes

### UX_3.7.1 — Picker [Proposed]
In the public page editor, a search box and a list of published items. Selected dishes appear as a reorderable strip with a count "5 of 8 chosen". Copy: "These dishes appear first on your public page."
