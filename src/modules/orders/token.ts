/**
 * Counter tokens (counter-service.md D4, D5). The small number a guest is called by: 1, 2, 3 each business day, never more than
 * three digits. After 999 it starts again at 1 and skips any token still being made or waiting to be collected. The long order id
 * and the unbounded `orderNumber` stay as they are; the token is only for the person at the counter.
 */
export const MAX_TOKEN = 999;

/** The statuses in which an order still holds its token. Matches the partial unique index `orders_token_active_uq`. */
export const TOKEN_HOLDING_STATUSES = ["pending_confirmation", "confirmed", "in_preparation", "ready"] as const;

/** The token after `last`: one more, or 1 again after the highest. */
export function nextTokenAfter(last: number): number {
  return last >= MAX_TOKEN ? 1 : last + 1;
}

/** The first token after `last` that `inUse` does not hold, or null when all of them are held. */
export function pickFreeToken(last: number, inUse: ReadonlySet<number>): number | null {
  let candidate = last;
  for (let tried = 0; tried < MAX_TOKEN; tried += 1) {
    candidate = nextTokenAfter(candidate);
    if (!inUse.has(candidate)) return candidate;
  }
  return null;
}

/** How a token reads on a screen or when called out: "42", never padded. */
export function tokenText(token: number): string {
  return String(token);
}
