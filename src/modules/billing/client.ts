// What client components may import from the billing module: pure data, rules and types only.
export {
  BILL_STATUSES,
  PAYMENT_METHODS,
  ADJUSTMENT_TYPES,
  type BillStatus,
  type PaymentMethod,
  type AdjustmentType,
  type TaxBreakupItem,
  type ModifierSnapshot,
} from "./schema";

export type {
  BillDetailView,
  SessionBillPreview,
  SessionBillScreen,
} from "./service";

export type {
  PaymentResult,
  RecordPaymentInput,
} from "./payments";

export type {
  ApplyDiscountInput,
} from "./adjustments";

export type {
  DailyReconciliationReport,
} from "./reconciliation";

export type {
  ReceiptViewData,
} from "./receipt";

export { taxDisplayLines, type TaxDisplayLine } from "./tax-split";

export type { BillPermissions } from "./bill-permissions";

export { waitingOrdersMessage } from "./waiting-orders-message";
