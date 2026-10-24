// What client components may import from the menu module: pure data, helpers and types only.
export {
  describeDays,
  describeMinute,
  describeSelection,
  describeWindows,
  priceRange,
  type ScheduleWindowView,
  type SelectionRule,
} from "./summary";
export { DIETARY_MARK_VALUES, MAX_PRICE_PAISE, MAX_VARIANTS } from "./input";
export { MAX_FEATURED } from "./featured-limit";
export type { HistoryEntry } from "./history";
export type { ImportPlan, ImportSummary } from "./import";
export type { ImportProblem } from "./menu-csv";
export type { CategoryView, GroupView, ItemView, ModifierView, VariantView } from "./views";
export type { ScheduleView, MenuLookups } from "./read";
export type { OutletDifference } from "./overrides";
export { NO_TAX_RATE } from "./tax-names";
export { guardCell, toCsv } from "./csv";
export { CSV_COLUMNS } from "./menu-csv";
