/**
 * Short lists of reasons the kitchen picks from (issue #79), so recalls, delays and dishes that cannot be made can be counted and
 * explained to a table. The server checks every reason against its list.
 */
export const RECALL_REASONS = ["Marked ready by mistake", "Needs re-making", "Other"] as const;
export type RecallReason = (typeof RECALL_REASONS)[number];

export const DELAY_REASONS = ["Waiting for ingredients", "Oven or stove is full", "Short of hands", "Other"] as const;
export type DelayReason = (typeof DELAY_REASONS)[number];

export const CANNOT_MAKE_REASONS = ["Ran out of an ingredient", "Equipment problem", "Other"] as const;
export type CannotMakeReason = (typeof CANNOT_MAKE_REASONS)[number];

export const isRecallReason = (v: string): v is RecallReason => (RECALL_REASONS as readonly string[]).includes(v);
export const isDelayReason = (v: string): v is DelayReason => (DELAY_REASONS as readonly string[]).includes(v);
export const isCannotMakeReason = (v: string): v is CannotMakeReason =>
  (CANNOT_MAKE_REASONS as readonly string[]).includes(v);
