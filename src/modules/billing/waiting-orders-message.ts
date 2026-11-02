import { plural } from "@/lib/plural";

/**
 * What staff are told when orders at a table are still waiting for confirmation and the table cannot be closed yet (issue #77).
 * One sentence for the bill screen and the same one from the server, so the two always agree and the grammar follows the count.
 */
export function waitingOrdersMessage(count: number): string {
  const one = count === 1;
  return `${plural(count, "order")} ${one ? "is" : "are"} still waiting for confirmation. Confirm or decline ${
    one ? "it" : "them"
  } before closing this table.`;
}
