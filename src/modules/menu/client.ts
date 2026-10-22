// What client components may import from the menu module: pure data and helpers only.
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
