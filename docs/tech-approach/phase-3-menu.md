# Tech Approach — Phase 3: Menu

**What this phase delivers:** the menu system, outlet overrides, images and the pricing engine every order depends on. **Depends on:** Phase 2. Requirements: `PRD_3.*` in [../prd.md](../prd.md).

IDs: `Tech_3.T.S`. Related: `HLD_3.*`, `UX_3.*`. Index: [README.md](./README.md).

---

## Tech_3.1 — Menu data model

### Tech_3.1.1 — Tables
- `menu_categories` (organisation, `parent_id`, name, order, status), `menu_items` (category, name, description, dietary mark, tax rate, `station_key`, order, status), `item_variants`, `modifier_groups` (name, `min_select`, `max_select`), `modifiers` (group, name, price delta, order), `item_modifier_groups` (item, group, order).
- The catalogue belongs to the organisation. Branch differences are stored separately (see `Tech_3.2.1`).

### Tech_3.1.2 — Variants
- Every item has at least one variant. An item with no real choice has a single default variant. Price lives on the variant, as integer paise. This makes ordering and snapshots uniform.

### Tech_3.1.3 — Item attributes
- Vegetarian, non-vegetarian or egg mark (required, shown on every item), spice level, allergen text, estimated preparation minutes.

### Tech_3.1.4 — Ordering
- Items, categories and modifiers have an order column. Reordering writes new order values in one transaction.

---

## Tech_3.2 — Branch overrides, availability and schedules

### Tech_3.2.1 — Overrides [Decided]
- `branch_item_overrides` (branch, item or variant, `price_paise` nullable, `available` nullable, `hidden` nullable). A branch value wins when set, otherwise the organisation value applies.
- A single function `loadEffectiveMenu(branchId, at)` returns the resolved menu. Nothing else resolves overrides.

### Tech_3.2.2 — Availability
- Items and variants have an availability flag that staff with the right permission can flip quickly ("sold out"). An optional setting resets sold-out items at the start of the next business day.

### Tech_3.2.3 — Time-based menus
- `menu_schedules` attach days and time ranges to categories or items. They are evaluated in the branch timezone, both when the menu is shown and when an order is validated.

### Tech_3.2.4 — Cache invalidation
- Menu pages are cached with tags such as `menu:{branchId}`. Publishing and availability changes call `revalidateTag`. Availability is also served by a small uncached endpoint and a realtime signal so sold-out states appear without a reload.

---

## Tech_3.3 — Images and file storage

### Tech_3.3.1 — Uploads
- Menu and brand images are stored in a Vercel Blob store that allows public reads, because public pages show them. Writes go through a server route that issues a short-lived upload token after checking permission, file type (jpeg, png, webp), size (5 MB) and the path prefix `org/{organizationId}/`.
- `media_assets` records organisation, URL, width, height, bytes and content hash. EXIF data is stripped.

### Tech_3.3.2 — Serving
- `next/image` with allowed remote patterns, responsive sizes, modern formats and a blur placeholder.

### Tech_3.3.3 — Cleanup
- A scheduled job deletes assets that nothing references after seven days.

### Tech_3.3.4 — Private files
- Documents that must not be public (expense receipts, exports) use a private store when they arrive in later phases. Menu and brand images never go there.

---

## Tech_3.4 — Publishing, preview and history

### Tech_3.4.1 — Draft and published [Proposed]
- Items and categories have `draft` and `published` status. Only published and available items can be ordered. Publishing is a status change plus a cache revalidation, not a copy of the menu.

### Tech_3.4.2 — Preview
- A staff-only preview renders the customer menu for a branch with `?preview=1`. It requires a session and the menu permission, and is never indexed.

### Tech_3.4.3 — Change history
- `menu_change_log` (organisation, entity, action, before, after, actor, time). Order lines carry their own snapshots, so history is for people to read and not needed to rebuild orders.

---

## Tech_3.5 — Import and export

### Tech_3.5.1 — CSV format
- One row per variant with columns for category, item, description, dietary mark, variant, price, tax rate name, station key, modifier groups and image URL. A downloadable template is provided.

### Tech_3.5.2 — Import flow
- Parse, validate every row with Zod, show a dry-run report with errors by row, then apply in batches inside transactions. A failed import changes nothing.

### Tech_3.5.3 — Export
- Streams the same CSV format for backup or editing.

### Tech_3.5.4 — Menu from photos or a PDF
- The browser turns photos and PDF pages (up to ten) into JPEGs of at most 1600 px and sends them one at a time to `POST /api/menu/extract`. The service checks `menu.manage`, rate limits the person and the restaurant, re-encodes the picture with `sharp` and asks a vision model on OpenRouter (`OPENROUTER_API_KEY`, `OPENROUTER_MODEL`) to transcribe the page as JSON.
- The reply is untrusted. It is parsed leniently (one broken dish does not lose the page), cleaned, bounded and merged across pages. Nothing is stored.
- The owner reviews and edits the dishes in a table. The rows are written out as the CSV of `Tech_3.5.1` and checked and imported by the ordinary `checkImportAction` and `applyImportAction`, so the import stays all-or-nothing. New dishes are published as part of the import when the person may publish and every size has a price; otherwise they are drafts (braindump A82).

---

## Tech_3.6 — Pricing engine

### Tech_3.6.1 — Pure function [Decided]
- `priceCart(cart, menu, settings, now)` lives in `src/modules/pricing`. It has no database access. The caller loads the effective menu once with `loadEffectiveMenu`.
- The browser imports the same function to show an estimate. The server's result is the only one that counts.

### Tech_3.6.2 — Validation rules
- Item and variant exist and belong to the branch menu, are published, available and inside their schedule. Modifier groups respect required, minimum and maximum. Quantity is within limits. Notes are short plain text. The branch is open, ordering is enabled and the table is enabled. Unknown identifiers are rejected.
- Failures return a structured list of issues (for example item sold out) so the interface can fix the cart.

### Tech_3.6.3 — Output and snapshot
- Each line carries item id, item name, variant name, unit price, modifiers with names and prices, quantity, tax rate, tax amount, whether prices included tax, and station key. Totals: subtotal, tax, service charge, round-off, total (see `Tech_6.1.2`).

### Tech_3.6.4 — Testing
- Unit tests with golden examples plus property-based tests (totals equal the sum of lines, results never negative, the same input always gives the same output).

---

## Tech_3.7 — Featured dishes

### Tech_3.7.1 — Storage
- `featured_items` (organisation, item, optional branch, order). A small fixed maximum (about eight) keeps the public page focused.

### Tech_3.7.2 — Use
- The public restaurant page reads featured items through the public reader (see `Tech_4.3.1`). An item that becomes unpublished drops out automatically.
