import type { AccessState, ProductAccess } from "./access";

/**
 * The one-line answer an owner wants first: where do I stand, until when, and what happens next. Worked out from the same
 * dates the access rules use, so it never disagrees with what the restaurant can actually do. Pure: the caller passes the
 * time and a date formatter, so the words can be tested.
 */
export type PlanTone = "info" | "success" | "warning" | "danger" | "neutral";

export type PlanSummary = {
  /** The state that decides the screen: the worst outlet wins, then the one that ends soonest. */
  state: AccessState | "none";
  tone: PlanTone;
  /** A short label for a badge, for example "Free trial". */
  badge: string;
  title: string;
  detail: string;
  /** The soonest end of a trial or paid period. Null when nothing has been held. */
  endsAt: Date | null;
  /** The last moment to pay before new orders pause. Set only in the payment window. */
  deadline: Date | null;
  /** Whole days left of a trial or paid period. Null when not relevant. */
  daysLeft: number | null;
  /** How much of the trial is used, from 0 to 1. Null outside a trial. */
  trialProgress: number | null;
  /** What happens next, in order. */
  next: { title: string; body: string }[];
  /** The label on the main button. */
  cta: string;
};

export type PlanSummaryInput = {
  /** The core subscription of each outlet. */
  cores: Pick<ProductAccess, "state" | "endsAt" | "graceEndsAt">[];
  config: { trialDays: number; graceHours: number; reminderDays: number[] };
  now: Date;
  format: (d: Date) => string;
  /** Autopay that will charge again. Left out, or switched off by the owner, it changes nothing. */
  autopay?: { nextChargeAt: Date | null } | null;
};

const DAY_MS = 86_400_000;

const hoursWords = (hours: number) => (hours % 24 === 0 && hours >= 24 ? `${hours / 24} day${hours === 24 ? "" : "s"}` : `${hours} hours`);
const daysWords = (days: number) => `${days} day${days === 1 ? "" : "s"}`;

function summariseBase({ cores, config, now, format }: PlanSummaryInput): PlanSummary {
  const base = { endsAt: null, deadline: null, daysLeft: null, trialProgress: null } as const;
  const window = hoursWords(config.graceHours);

  const restricted = cores.find((c) => c.state === "expired");
  if (restricted) {
    return {
      ...base,
      state: "expired",
      tone: "danger",
      badge: "New orders paused",
      title: "New orders are paused",
      detail:
        "The payment time for an outlet has ended. Open tables can still be billed and closed, and your records are safe. Pay to start taking orders again.",
      endsAt: restricted.endsAt,
      next: [
        { title: "Pay now", body: "Choose your outlets and how long, then pay. Orders start again as soon as the payment is confirmed." },
        { title: "Your records stay safe", body: "You can still see and export everything while orders are paused." },
      ],
      cta: "Pay and start again",
    };
  }

  const grace = cores.filter((c) => c.state === "grace");
  if (grace.length > 0) {
    const deadline = new Date(Math.min(...grace.map((c) => (c.graceEndsAt ?? now).getTime())));
    return {
      ...base,
      state: "grace",
      tone: "warning",
      badge: "Payment due",
      title: "Your plan has ended. Please pay",
      detail: `Pay by ${format(deadline)} to avoid any interruption. Until then orders and the kitchen carry on as normal.`,
      endsAt: grace[0]?.endsAt ?? null,
      deadline,
      next: [
        { title: `Pay by ${format(deadline)}`, body: "Orders and the kitchen keep working until then. Add-ons such as Inventory are paused until you pay." },
        { title: "If the time passes", body: "New orders pause. Open tables can still be billed and closed, and nothing is deleted." },
      ],
      cta: "Pay now",
    };
  }

  const live = cores.filter((c) => (c.state === "trial" || c.state === "active") && c.endsAt);
  if (live.length === 0) {
    return {
      ...base,
      state: "none",
      tone: "neutral",
      badge: "No plan yet",
      title: "No plan is switched on",
      detail: "Choose how long you would like to use Kaleva, then pay to switch it on for your outlets.",
      next: [{ title: "Choose and pay", body: "Pick your outlets and how many days, and pay once. You can also choose to pay automatically every 30 days and stop any time." }],
      cta: "Choose a plan",
    };
  }

  const soonest = live.reduce((a, b) => (a.endsAt!.getTime() <= b.endsAt!.getTime() ? a : b));
  const endsAt = soonest.endsAt!;
  const daysLeft = Math.max(0, Math.ceil((endsAt.getTime() - now.getTime()) / DAY_MS));
  const reminder = config.reminderDays.length > 0 ? Math.max(...config.reminderDays) : null;

  if (soonest.state === "trial") {
    const total = Math.max(1, config.trialDays);
    const used = Math.min(1, Math.max(0, 1 - (endsAt.getTime() - now.getTime()) / (total * DAY_MS)));
    return {
      state: "trial",
      tone: daysLeft <= 3 ? "warning" : "info",
      badge: "Free trial",
      title: daysLeft === 0 ? "Your free trial ends today" : `${daysWords(daysLeft)} left in your free trial`,
      detail: `Everything is switched on for you until ${format(endsAt)}. Nothing is charged during the trial.`,
      endsAt,
      deadline: null,
      daysLeft,
      trialProgress: used,
      next: [
        { title: "Now", body: "Use everything freely. Set up your menu, tables and team." },
        { title: format(endsAt), body: `Your trial ends. You then have ${window} to pay, and orders keep working during that time.` },
        { title: "After that", body: "New orders pause until you pay. Open tables can still be billed, and your records stay safe." },
      ],
      cta: "Choose how to pay",
    };
  }

  return {
    state: "active",
    tone: daysLeft <= 7 ? "warning" : "success",
    badge: "Active",
    title: daysLeft <= 7 ? `Your plan ends in ${daysWords(daysLeft)}` : "Your plan is active",
    detail: `Paid until ${format(endsAt)}. ${daysWords(daysLeft)} left.`,
    endsAt,
    deadline: null,
    daysLeft,
    trialProgress: null,
    next: [
      { title: "Renew any time", body: "Paying early adds days after your current time ends. You lose nothing." },
      ...(reminder ? [{ title: `${daysWords(reminder)} before`, body: "We email you a reminder before your time runs out." }] : []),
      { title: format(endsAt), body: `Your time ends. You then have ${window} to pay before new orders pause.` },
    ],
    cta: "Renew",
  };
}

/**
 * The plan summary. With autopay on, a trial or paid plan says what the next charge is and that nothing needs doing, instead of
 * asking the owner to renew. A plan that is already late or paused is described as it is, because autopay has not saved it.
 */
export function summarisePlan(input: PlanSummaryInput): PlanSummary {
  const base = summariseBase(input);
  const auto = input.autopay;
  if (!auto || (base.state !== "trial" && base.state !== "active")) return base;
  const when = input.format(auto.nextChargeAt ?? base.endsAt ?? input.now);
  return {
    ...base,
    detail: `${base.detail} Autopay is on, so you do not need to renew.`,
    next: [
      ...(base.state === "trial" ? [base.next[0]!] : []),
      { title: when, body: "Autopay charges you for the next 30 days. You do not need to do anything." },
      { title: "Stop any time", body: "Switch autopay off on this page. You keep every day you have already paid for." },
    ],
    cta: "Pay for extra days",
  };
}
