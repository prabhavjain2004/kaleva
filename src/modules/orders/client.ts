// What client components may import from the orders module: pure data, rules and types only.
export {
  NAME_ERROR,
  PHONE_ERROR,
  counterCustomerSchema,
  customerSchema,
  maskPhoneNumber,
  normalizeIndianPhone,
  phoneOnlySchema,
} from "./phone";
export {
  CUSTOMER_STATUS_TONE,
  CUSTOMER_STATUS_WORDS,
  counterStatusWord,
  customerStatusWord,
  orderSentCopy,
  type OrderStatusValue,
} from "./status";
export { CANCELLATION_REASONS } from "./cancellation-reasons";
export { TABLE_CLOSE_REASONS, isTableCloseReason, splitCloseNote, type TableCloseReason } from "./close-reasons";
export {
  TICKET_STATUSES,
  SERVICE_REQUEST_TYPES,
  SERVICE_REQUEST_STATUSES,
  type TicketStatus,
  type ServiceRequestType,
  type ServiceRequestStatus,
  type OrderStatus,
  type SessionStatus,
} from "./schema";
export type { OrderLineView, OrderView } from "./views";
export type { SessionTracking } from "./tracking";
export type {
  PendingOrderView,
  PendingOrderItemView,
  EditOrderInput,
} from "./inbox";
export type { BoardOrderLineView, BoardOrderView, OrderBoardView } from "./order-board";
export type { PreparationTicketView } from "./tickets";
export type { ServiceRequestView } from "./service-requests";
export type { TableBoardItemView } from "./table-board";
export type { OrderableTableView, StaffOrderResult } from "./staff-order";
export type { ServiceType } from "./staff-order-input";
export type { CounterBoardView, CounterCardView } from "./counter";
export { STAFF_ORDER_NAME } from "./service-point";
export { isTicketLate, orderEstimateMinutes, readyHint, type ReadyHint } from "./prep-estimate";
export type { KitchenFlagView } from "./kitchen-flags";
export {
  CANNOT_MAKE_REASONS,
  DELAY_REASONS,
  RECALL_REASONS,
} from "./kitchen-reasons";
