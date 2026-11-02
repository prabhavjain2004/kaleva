import "./waiting-counter";
import "./confirm-waiting";

export {
  PARTICIPANT_COOKIE,
  PARTICIPANT_TTL_SECONDS,
  decryptPhone,
  encryptPhone,
  participantTokenFor,
  phoneLookupHash,
} from "./participants";
export { displayNameFrom, maskPhoneNumber, normalizeIndianPhone, phoneOnlySchema } from "./phone";
export {
  CUSTOMER_PHONE_VERIFICATION_SETTING,
  DEV_VERIFICATION_CODE,
  getPhoneVerifier,
  type PhoneVerifier,
  type VerificationChallenge,
} from "./phone-verifier";
export {
  placeOrder,
  placeOrderSchema,
  type PlaceOrderInput,
  type PlaceOrderResult,
} from "./place-order";
export { getOrCreateOpenSession } from "./sessions";
export { alertStaleSessions } from "./stale";
export { declineExpiredOrders, ORDER_TIMEOUT_MESSAGE, ORDER_TIMEOUT_FACTOR } from "./timeout";
export {
  TABLE_COOKIE,
  TABLE_CONTEXT_TTL_MS,
  issueTableContext,
  readTableContext,
  type TableContext,
} from "./table-context";
export { getSessionTracking, type SessionTracking } from "./tracking";
export type { OrderLineView, OrderView } from "./views";

// Phase 5 exports
export {
  ALLOWED_TRANSITIONS,
  transitionOrder,
  type TransitionActor,
} from "./transition";
export {
  ALLOWED_TICKET_TRANSITIONS,
  createTicketsForOrder,
  listTickets,
  reassignTicket,
  transitionTicket,
  type OrderLineInput,
  type PreparationTicketView,
} from "./tickets";
export {
  confirmAllOrders,
  confirmOrder,
  declineOrder,
  editAndConfirmOrder,
  editOrderInputSchema,
  editOrderLineSchema,
  listPendingOrders,
  markOrderServed,
  type EditOrderInput,
  type PendingOrderItemView,
  type PendingOrderView,
} from "./inbox";
export {
  listBranchOrders,
  type BoardOrderLineView,
  type BoardOrderView,
  type OrderBoardView,
} from "./order-board";
export {
  acknowledgeServiceRequest,
  callWaiter,
  listServiceRequests,
  requestBill,
  resolveServiceRequest,
  unlockTableOrdering,
  type ServiceRequestView,
} from "./service-requests";
export {
  cancelOrder,
  CANCELLATION_REASONS,
} from "./cancellation";
export {
  getTableBoard,
  manualCloseTableSession,
  transferTableSession,
  type TableBoardItemView,
} from "./table-board";
export { countWaitingOrders } from "./waiting-counter";
export {
  listOrderableTables,
  loadStaffOrderMenu,
  placeStaffOrder,
  type OrderableTableView,
  type StaffOrderResult,
} from "./staff-order";
export {
  SERVICE_TYPES,
  staffOrderSchema,
  type ServiceType,
  type StaffOrderInput,
} from "./staff-order-input";
export { SERVICE_POINT_AREA } from "./service-point";
export {
  getCounterBoard,
  markCounterOrderCollected,
  markCounterOrderReady,
  type CollectedView,
  type CounterBoardView,
  type CounterCardView,
} from "./counter";
export { MAX_TOKEN, nextTokenAfter, pickFreeToken } from "./token";
export {
  ORDER_STATUSES,
  SESSION_STATUSES,
  TICKET_STATUSES,
  SERVICE_REQUEST_TYPES,
  SERVICE_REQUEST_STATUSES,
  type OrderStatus,
  type SessionStatus,
  type TicketStatus,
  type ServiceRequestType,
  type ServiceRequestStatus,
} from "./schema";
export { TABLE_CLOSE_REASONS, isTableCloseReason, splitCloseNote, type TableCloseReason } from "./close-reasons";
export { registerUnpaidCloseConsumer } from "./unpaid-close-consumer";
export {
  flagCannotMake,
  flagTicketDelay,
  listOpenKitchenFlags,
  recallTicket,
  resolveTicketFlag,
  type KitchenFlagView,
} from "./kitchen-flags";
export { registerKitchenFlagConsumer } from "./kitchen-flag-consumer";
export {
  CANNOT_MAKE_REASONS,
  DELAY_REASONS,
  RECALL_REASONS,
  isCannotMakeReason,
  isDelayReason,
  isRecallReason,
} from "./kitchen-reasons";
