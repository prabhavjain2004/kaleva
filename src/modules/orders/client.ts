// What client components may import from the orders module: pure data, rules and types only.
export {
  NAME_ERROR,
  PHONE_ERROR,
  customerSchema,
  maskPhoneNumber,
  normalizeIndianPhone,
} from "./phone";
export {
  CUSTOMER_STATUS_TONE,
  CUSTOMER_STATUS_WORDS,
  customerStatusWord,
  orderSentCopy,
  type OrderStatusValue,
} from "./status";
export type { OrderLineView, OrderView } from "./views";
export type { SessionTracking } from "./tracking";
