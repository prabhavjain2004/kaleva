/**
 * Order statuses and the simple words customers see (Tech_4.8.3, UX_4.8.1). Pure data, safe for the browser.
 */
export const ORDER_STATUS_VALUES = [
  "pending_confirmation",
  "confirmed",
  "in_preparation",
  "ready",
  "served",
  "settled",
  "rejected",
  "cancelled",
] as const;
export type OrderStatusValue = (typeof ORDER_STATUS_VALUES)[number];

export const CUSTOMER_STATUS_WORDS: Record<OrderStatusValue, string> = {
  pending_confirmation: "Waiting for the restaurant",
  confirmed: "Confirmed",
  in_preparation: "In the kitchen",
  ready: "Ready",
  served: "Served",
  // Once the table has paid, the dishes were served.
  settled: "Served",
  rejected: "Declined",
  cancelled: "Cancelled",
};

/** Which look a status chip uses: the colour is never the only signal, the word and icon always come with it. */
export const CUSTOMER_STATUS_TONE: Record<
  OrderStatusValue,
  "queued" | "accepted" | "preparing" | "ready" | "late" | "neutral"
> = {
  pending_confirmation: "queued",
  confirmed: "accepted",
  in_preparation: "preparing",
  ready: "ready",
  served: "ready",
  settled: "ready",
  rejected: "late",
  cancelled: "neutral",
};

export function customerStatusWord(status: string): string {
  return (CUSTOMER_STATUS_WORDS as Record<string, string>)[status] ?? "In progress";
}

/**
 * What a counter guest sees (counter-service.md D6): two steps, "Being made" and "Ready", then "Collected". The kitchen's
 * in-between steps are not shown to them.
 */
export function counterStatusWord(status: string): string {
  switch (status) {
    case "ready":
      return "Ready";
    case "served":
    case "settled":
      return "Collected";
    case "rejected":
      return "Declined";
    case "cancelled":
      return "Cancelled";
    default:
      return "Being made";
  }
}

/** Heading and sentence on the "order sent" screen, from the confirmation setting in force (UX_4.7.6). */
export function orderSentCopy(confirmationRequired: boolean): { heading: string; body: string } {
  return confirmationRequired
    ? {
        heading: "Sent to the restaurant",
        body: "Waiting for the restaurant to confirm your order.",
      }
    : { heading: "Order received", body: "Your order is going to the kitchen." };
}
