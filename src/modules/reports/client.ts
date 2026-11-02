// Pure data, types, and definitions that client components may import
export {
  REPORT_GLOSSARY,
  type MetricDefinition,
} from "./definitions";

export {
  DAILY_CLOSE_STATUSES,
  type DailyCloseStatus,
  type TenderSummaryItem,
} from "./schema";

export type {
  ReportFilter,
  OverviewReport,
  ItemPerformanceItem,
  CategoryPerformanceItem,
  PaymentMethodSummaryItem,
  DiscountsVoidsReport,
  UnpaidClosureRow,
  UnpaidClosuresReport,
  DailyCloseView,
} from "./service";

export type {
  ExportType,
} from "./export";

export {
  DEFAULT_PERIOD,
  MAX_PERIOD_DAYS,
  PERIOD_LABELS,
  PERIOD_PRESETS,
  percentChange,
  type PeriodPreset,
  type ResolvedPeriod,
} from "./insights-period";

export type {
  BusinessInsights,
  InsightsDay,
  InsightsTotals,
  LiveOutlet,
  OutletInsight,
} from "./insights";

export type { BusinessException } from "./business";
