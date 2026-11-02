/**
 * Who a call or bill request is shown to first (issue #75). The safe default never hides a request from anyone who can answer it:
 * - a table with no waiter assigned behaves as it always has (`normal`);
 * - a request from an assigned table is `yours` for that waiter;
 * - for everyone else it is `dimmed` for the first two minutes, so they can see it is covered;
 * - after two minutes with nobody on the way it is `everyone`, highlighted for all, so nothing is missed;
 * - once someone is on the way, it is `normal` again.
 */
export const ESCALATE_AFTER_MINUTES = 2;

export const REQUEST_EMPHASES = ["normal", "yours", "dimmed", "everyone"] as const;
export type RequestEmphasis = (typeof REQUEST_EMPHASES)[number];

export function requestEmphasis(args: {
  assignedUserId: string | null;
  viewerUserId: string;
  status: "open" | "acknowledged";
  createdAt: Date;
  now: Date;
}): RequestEmphasis {
  if (!args.assignedUserId) return "normal";
  if (args.status === "acknowledged") return args.assignedUserId === args.viewerUserId ? "yours" : "normal";
  if (args.assignedUserId === args.viewerUserId) return "yours";
  const waitedMs = args.now.getTime() - args.createdAt.getTime();
  return waitedMs >= ESCALATE_AFTER_MINUTES * 60_000 ? "everyone" : "dimmed";
}

/** Yours first, then the ones everyone should now look at, then the rest, each group oldest first. */
const ORDER: Record<RequestEmphasis, number> = { yours: 0, everyone: 1, normal: 2, dimmed: 3 };

export function sortByEmphasis<T extends { emphasis: RequestEmphasis; createdAt: string }>(requests: T[]): T[] {
  return [...requests].sort((a, b) => ORDER[a.emphasis] - ORDER[b.emphasis] || a.createdAt.localeCompare(b.createdAt));
}
