# UX — Phase 0: Foundation (brand and design system)

IDs: `UX_0.T.S`. Related: `Tech_0.*`, `HLD_0.*`, `PRD_0.*`. Index: [README.md](./README.md).

**What this phase delivers:** the shared design language and the component kit every later screen is built from.
**Depends on:** nothing. **Unlocks:** every screen.

---

## UX_0.1 — Brand and design principles

### UX_0.1.1 — Subject and audiences [Decided]
Kaleva is a restaurant operating system. Diners order from their phones, kitchens run on tablets, owners run the business from a laptop or phone. See the audience table in [README.md](./README.md).

### UX_0.1.2 — The ticket slip motif [Proposed]
- The visual signature is the paper order ticket from a kitchen pass: a narrow card with a notched top edge, a monospace order number and a timestamp.
- Used for: order cards in staff dashboards, the customer "order sent" screen, the landing-page hero demo, and receipts.
- Not used for: ordinary content cards, settings screens or forms. Restraint is what keeps it memorable.
- Build it once as a `TicketSlip` component (`UX_0.6.6`). The notch is a CSS mask, not an image.

### UX_0.1.3 — Voice and tone [Decided]
- Plain verbs, sentence case, active voice, no filler, no exclamation marks, no jokes in errors.
- A button says exactly what happens: "Confirm order", "Place order", "Record payment". Not "Submit" or "OK".
- An action keeps the same name through the whole flow: the "Confirm order" button leads to a "Order confirmed" notice.
- Errors state what went wrong and how to fix it. They never blame the person and never apologise.
- Empty screens invite an action ("No tables yet. Add your first table.").

### UX_0.1.4 — Vocabulary: words people see versus words in code [Decided]
| People see | Code and docs call it |
|---|---|
| Restaurant | organisation |
| Outlet | branch |
| Table | table |
| Kitchen counter (or station name) | station |
| Team, team member | staff |
| Access level, "what they can do" | permission set |
| Page address | handle |
| Waiting for the restaurant | `pending_confirmation` |
| In the kitchen | `in_preparation` |
| Ready to serve | `ready` |
| Served | `served` |
| Paid | session closed with reason `paid` |
| Your order | order |
Never show "session", "room", "ticket id", "tenant", "branch" or "KOT" to a restaurant owner or a diner. Staff on the kitchen board may see "ticket" because it matches their trade.

### UX_0.1.5 — Design dials [Proposed]
Values used with the design-system search tool to keep surfaces consistent.
| Surface | Variance | Motion | Density |
|---|---|---|---|
| Customer and restaurant pages | 3 | 3 | 3 (spacious) |
| Staff app | 2 | 2 | 8 (dense) |
| Landing page | 6 | 5 | 3 |

---

## UX_0.6 — Design system foundation

### UX_0.6.1 — Token layers [Decided]
Three layers, defined as CSS variables in `globals.css`:
1. **Primitive:** raw values (`--teal-600: #0F6E7D`).
2. **Semantic:** purpose names (`--color-primary: var(--teal-600)`).
3. **Component:** per-component names (`--button-bg: var(--color-primary)`).
Components use only semantic or component tokens. A raw hex value in a component is a defect.

### UX_0.6.2 — Colour [Proposed]
Primitives (verify every text pair reaches 4.5:1, large text 3:1, before shipping):
| Name | Value | Use |
|---|---|---|
| Ink 900 | `#12161C` | Text, dark surfaces |
| Slate 50 / 100 / 200 | `#F4F6F8` / `#E9ECF0` / `#D5DAE1` | Backgrounds, borders |
| Slate 400 / 500 / 600 / 700 | `#8C97A7` / `#667085` / `#4B5565` / `#353D4B` | Muted text, icons |
| Teal 50 / 500 / 600 / 700 | `#E7F4F6` / `#1B8A9B` / `#0F6E7D` / `#0B5866` | Brand and primary actions |
| Turmeric 400 / 500 | `#F2B33D` / `#E8A317` | Highlights, badges. Never as text on white. |
| Green 600 | `#1E8E4E` | Success, ready |
| Amber 600 | `#B46A00` | Warning, preparing |
| Red 600 | `#C62828` | Error, late, destructive |
| Blue 600 | `#2F6FDE` | Information, accepted |

Semantic tokens (light): `--color-bg` Slate 50, `--color-surface` white, `--color-text` Ink 900, `--color-text-muted` Slate 600, `--color-border` Slate 200, `--color-primary` Teal 600, `--color-on-primary` white, `--color-accent` Turmeric 500, `--color-focus` Teal 500.
Dark (staff app, kitchen default): `--color-bg #0E1217`, `--color-surface #171C23`, `--color-text #E8ECF1`, `--color-text-muted #A5AFBD`, `--color-border #2A323D`.
Order and ticket states: queued Slate 500, accepted Blue 600, preparing Amber 600, ready Green 600, late Red 600. Each state also has a label and an icon (`UX_0.6.7`).

### UX_0.6.3 — Typography [Proposed]
| Role | Family | Notes |
|---|---|---|
| Interface and body | IBM Plex Sans 400, 500, 600 | Has an Indic-script sibling for later (`UX_9.7.1`) |
| Numbers, order numbers, money | IBM Plex Mono, with tabular figures | Keeps columns aligned and gives the ticket its feel |
| Landing page headings | Bricolage Grotesque 600, 700 | Landing only |
Scale (px): 12, 14, 16, 18, 20, 24, 30, 36, 48, 64. Body 16 with line height 1.5. Headings line height 1.15 to 1.25. Staff dense tables 14. Nothing below 12. Inputs are at least 16 on phones to stop browsers zooming in. Line length under 75 characters. Money always uses tabular figures. No all-caps labels and no tracked-out eyebrow text.
Evaluation note: the design-system search suggested Playfair Display SC with Karla for restaurants. That pairing is kept as the "Classic" restaurant theme (`UX_0.6.5`), not as the product identity, because the product must not look like one restaurant's menu.

### UX_0.6.4 — Space, shape, elevation, motion [Proposed]
- Spacing on a 4 px base: 4, 8, 12, 16, 24, 32, 48, 64, 96.
- Radius: 6 for inputs and buttons, 10 for cards, 16 for sheets and dialogs, full for chips. Hierarchy matters: not everything has the same radius.
- Elevation: borders do most of the work. Two shadow levels exist, for floating layers only (menus, dialogs, sheets).
- Motion: 120 ms for small feedback, 200 ms for state changes, 320 ms for sheets. Enter eases out, exit is about 30% faster. Only transform and opacity are animated. With reduced motion, replace movement with a quick fade.
- Unprompted motion is limited to one moment: the landing hero (`UX_4.2.2`). Motion that answers a tap is welcome.

### UX_0.6.5 — Restaurant theme presets [Proposed]
Public restaurant pages and the table menu apply one preset plus one accent colour.
| Preset | Heading font | Body font | Feel |
|---|---|---|---|
| Classic | Playfair Display SC | Karla | Elegant, traditional |
| Modern | Bricolage Grotesque | IBM Plex Sans | Contemporary |
| Street | Archivo (heavy weights) | IBM Plex Sans | Bold, casual |
| Minimal | IBM Plex Sans | IBM Plex Sans | Quiet, neutral |
Accent choices (owners pick from this list, not free colour): Chilli `#B3261E`, Saffron `#C2610C`, Basil `#2E7D32`, Teal `#0F6E7D`, Plum `#7B2D6E`, Indigo `#3949AB`, Charcoal `#262B33`, Rose `#C2185B`. White text on each must meet 4.5:1, checked in a test. A custom colour is allowed only if the server confirms contrast and computes the readable text colour.

### UX_0.6.6 — Component kit [Decided]
Base: shadcn/ui components copied into the project, styled with the tokens. Custom components built for Kaleva:
| Component | Purpose |
|---|---|
| `TicketSlip` | Notched ticket card for orders and receipts |
| `StatusChip` | State word + icon + colour |
| `MoneyText` | Rupee amounts, tabular figures, negative styling |
| `DietaryMark` | Veg, non-veg and egg marks |
| `QtyStepper` | Plus and minus with 48 px targets |
| `MenuItemRow` / `MenuItemCard` | Item with image, price, mark, add button |
| `ModifierPicker` | Required and optional groups with limits |
| `PhoneFrame` | Live preview of the customer view inside staff screens |
| `ConnectionBanner` | Shows reconnecting and offline states |
| `SetupChecklist` | Onboarding progress on the dashboard |
| `PermissionMatrix` | Grouped permission editor with view and manage pairs |
| `QrCard` | QR code with table name for printing |
| `ScanViewfinder` | Camera scanner with guide frame |
| `TimerChip` | Elapsed time with warning thresholds |
| `OtpInput` | Six-box code entry [Future scope] |

### UX_0.6.7 — Status presentation [Decided]
Every state shows icon, word and colour together.
| State | Word | Icon idea |
|---|---|---|
| `pending_confirmation` | Waiting | hourglass |
| `confirmed` | Confirmed | check |
| `in_preparation` | In the kitchen | flame or pot |
| `ready` | Ready | bell |
| `served` | Served | plate |
| `cancelled` / `rejected` | Cancelled / Declined | x |
| Late | Late | clock with alert |

### UX_0.6.8 — States every screen needs [Decided]
- **Loading:** skeletons that match the final layout. No spinner-only screens. Reserve space so nothing jumps.
- **Empty:** one sentence of explanation and one clear action.
- **Error:** what happened, what to do, a retry action. Field errors sit next to the field.
- **Success:** a short confirmation using the same verb as the action.
- **Offline or reconnecting:** `ConnectionBanner` at the top of every live screen.

### UX_0.6.9 — Accessibility baseline [Decided]
WCAG 2.2 AA. Visible labels on every field (no placeholder-only labels). Keyboard reachable and visible focus ring on everything interactive. Touch targets at least 44 px, 48 px on customer ordering and kitchen screens, with at least 8 px between them. Status changes are announced to screen readers. Colour is never the only signal. Respect reduced motion. Never disable zoom.

### UX_0.6.10 — Responsive rules [Decided]
Mobile first. Design at 375 px, then check 640, 768, 1024 and 1280 px. Kitchen screens are designed for tablet landscape (1024 by 768). No horizontal page scroll. Safe areas respected on phones with notches.

### UX_0.6.11 — Icons and imagery [Decided]
Lucide icons at 20 or 24 px, one stroke weight. No emoji used as icons. Menu photos are 4:3, at least 800 px wide, shown with a blur placeholder and reserved space.

### UX_0.6.12 — Dark mode [Decided]
Staff app supports light and dark, with kitchen screens defaulting to dark. Customer and public pages follow the phone's setting but keep the restaurant's accent readable in both.
