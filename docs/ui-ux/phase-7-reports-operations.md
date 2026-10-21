# UX — Phase 7: Reports and daily operations

IDs: `UX_7.T.S`. Related: `PRD_7.*`, `HLD_7.*`, `Tech_7.*`. Index: [README.md](./README.md).

**What this phase delivers:** the reports area, the daily close wizard, exports and the activity view.
**Depends on:** Phase 6.

Charts follow plain data-visualisation rules: one chart type per question, labels instead of legends where possible, colour never the only signal, and a table available beside every chart.

---

## UX_7.1 — Definitions in the interface

### UX_7.1.1 — Plain names [Decided]
Use the same words as the glossary in every report: Gross sales, Discounts, Net sales, Tax, Service charge, Collected, Still to collect, Refunded. An "i" icon beside each opens the one-sentence meaning. The same number never appears under two names.

## UX_7.2 — Daily close

### UX_7.2.1 — Wizard [Decided]
Steps: **Review the day**, **Count the cash**, **Close the day**.
1. Review: sales, collected by method, tables still open, unsettled amounts, anything that needs attention (open tables, orders still waiting).
2. Count: enter counted cash, see expected cash and the difference at once.
3. Close: a summary and a **Close the day** button. After closing, a printable summary is available.
Reopening a closed day (Admins only) asks for a reason.

## UX_7.3 — Reports

### UX_7.3.1 — Reports home [Decided]
A header with outlet and date range pickers (presets: Today, Yesterday, This week, This month, Custom). Below, key numbers in a row (Net sales, Orders, Average order, Collected, Still to collect) and the report list as cards.

### UX_7.3.2 — Report page pattern [Decided]
Title, filters, a short summary sentence, one main chart, a table with sort and pagination, and an Export button for people with permission. A trend chart is a line, comparisons are bars, shares use a sorted bar list rather than a pie.

### UX_7.3.3 — Empty and partial data [Decided]
No data: "No orders in this period." with a hint to change the dates. Partial day: a note "Today is still in progress."

### UX_7.3.4 — Tables [Decided]
Right-aligned numbers with tabular figures, a total row, sticky header, horizontal scroll inside the table on phones, not on the page.

## UX_7.4 — Exports

### UX_7.4.1 — Flow [Decided]
"Export" opens a small dialog showing what will be included and the date range. Small exports download at once. Large ones say "We will email you a link when it is ready. It expires in 24 hours."

## UX_7.5 — Activity

### UX_7.5.1 — Staff activity view [Decided]
A timeline per person or for everyone: when, what they did, on which table or order. Filters for person and type. Sensitive details are masked unless the viewer has the permission.

## UX_7.6 — Email

### UX_7.6.1 — Email style [Decided]
Plain, one clear action button, restaurant name in the subject, sentence case, no images required. Security and billing emails state what happened and what to do next.
