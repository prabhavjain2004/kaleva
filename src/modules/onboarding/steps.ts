/**
 * The onboarding steps and the answers behind them (onboarding-ux.md, Tech_2.1.1). Pure data and functions, so the
 * wizard, the checklist and the tests share one source. A step is listed only when its screen exists (decision A31):
 * the guided test order is not part of setup.
 */
export type StepId = "about" | "outlet" | "kitchen" | "tables" | "taxes" | "menu" | "team";
export type StepStatus = "done" | "skipped";

export type StepDefinition = {
  id: StepId;
  title: string;
  /** One line, in plain words, saying why we ask (UX_2.1.2). */
  why: string;
  /** About how many minutes the step takes, for "About 6 minutes left". */
  minutes: number;
  /** Needed before the restaurant can take orders. Required steps cannot be skipped. */
  requiredForGoLive: boolean;
  /** False until the screen exists. */
  shipped: boolean;
};

export const STEPS: readonly StepDefinition[] = [
  { id: "about", title: "About your restaurant", why: "This sets up your dashboard the right way. You can change any answer later.", minutes: 2, requiredForGoLive: true, shipped: true },
  { id: "outlet", title: "Outlet details", why: "Guests see your address and opening times on your page.", minutes: 2, requiredForGoLive: false, shipped: true },
  { id: "kitchen", title: "Kitchen", why: "If you have one kitchen, we keep things simple. If you have several counters, orders go to the right one.", minutes: 1, requiredForGoLive: false, shipped: true },
  { id: "tables", title: "Tables", why: "We create your tables and their QR codes now. Guests scan a code to order.", minutes: 2, requiredForGoLive: true, shipped: true },
  { id: "taxes", title: "Taxes", why: "We set up taxes on your bills. You need to choose before you can take orders.", minutes: 1, requiredForGoLive: true, shipped: true },
  { id: "menu", title: "Menu", why: "At least one item is needed before guests can order.", minutes: 5, requiredForGoLive: true, shipped: true },
  { id: "team", title: "Team", why: "We suggest the right access levels for the people who will use Kaleva.", minutes: 1, requiredForGoLive: false, shipped: true },
];

export function stepDefinition(id: string): StepDefinition | undefined {
  return STEPS.find((s) => s.id === id);
}

/** Answer options. Labels are the words the owner sees (UX_0.1.4). */
export const VENUE_TYPES = [
  { value: "restaurant", label: "Restaurant" },
  { value: "cafe", label: "Café" },
  { value: "bar", label: "Bar or pub" },
  { value: "quick_service", label: "Quick-service" },
  { value: "other", label: "Something else" },
] as const;

export const OUTLET_BANDS = [
  { value: "one", label: "One outlet" },
  { value: "two_to_five", label: "2 to 5 outlets" },
  { value: "six_plus", label: "6 or more outlets" },
] as const;

export const PREP_STYLES = [
  { value: "one_kitchen", label: "One kitchen" },
  { value: "several_counters", label: "Several counters" },
] as const;

/** How guests get their order (counter-service.md D1). "Served at a table" is what every restaurant had before this question. */
export const SERVICE_STYLES = [
  { value: "table", label: "Served at a table", description: "Guests sit down, scan the code on their table and we bring the food." },
  { value: "counter", label: "Collected at the counter", description: "Guests walk up, order and collect. No fixed tables." },
  { value: "both", label: "Both", description: "Some guests sit at tables, others order at the counter." },
] as const;

export const TEAM_SIZES = [
  { value: "just_me", label: "Just me" },
  { value: "small", label: "A small team (2 to 10)" },
  { value: "large", label: "A larger team" },
] as const;

export const MENU_STARTS = [
  { value: "add_myself", label: "Add items myself" },
  { value: "import", label: "Import a spreadsheet" },
  { value: "template", label: "Start from a template" },
] as const;

type Values<T extends readonly { value: string }[]> = [T[number]["value"], ...T[number]["value"][]];
const values = <T extends readonly { value: string }[]>(list: T) => list.map((o) => o.value) as Values<T>;
export const VENUE_TYPE_VALUES = values(VENUE_TYPES);
export const OUTLET_BAND_VALUES = values(OUTLET_BANDS);
export const PREP_STYLE_VALUES = values(PREP_STYLES);
export const SERVICE_STYLE_VALUES = values(SERVICE_STYLES);

export type ServiceStyle = (typeof SERVICE_STYLES)[number]["value"];

/** Whether the Counter QR is wanted. A restaurant that never answered is a table restaurant. */
export function wantsCounter(style: string | null | undefined): boolean {
  return style === "counter" || style === "both";
}

/** Whether table QR codes are wanted. */
export function wantsTables(style: string | null | undefined): boolean {
  return style !== "counter";
}
export const TEAM_SIZE_VALUES = values(TEAM_SIZES);
export const MENU_START_VALUES = values(MENU_STARTS);

/**
 * The way guests get their order that most places of this kind use, offered as the starting answer to the service
 * question. The owner can pick anything else, and an answer already saved is never overwritten (issue 41).
 */
export function defaultServiceStyle(venueType: string | null | undefined): ServiceStyle {
  switch (venueType) {
    case "quick_service":
      return "counter";
    case "cafe":
      return "both";
    default:
      return "table";
  }
}

/** Counter names suggested from the kind of place (onboarding-ux.md, question 1). */
export function suggestedCounters(venueType: string | null | undefined): string[] {
  switch (venueType) {
    case "cafe":
      return ["Kitchen", "Coffee bar"];
    case "bar":
      return ["Kitchen", "Bar"];
    case "quick_service":
      return ["Kitchen", "Counter"];
    case "restaurant":
      return ["Kitchen", "Tandoor", "Desserts"];
    default:
      return ["Kitchen", "Bar"];
  }
}

export type OnboardingProfile = {
  venueType: string | null;
  outletBand: string | null;
  prepStyle: string | null;
  serviceStyle: string | null;
  teamSize: string | null;
};

/** The answers that decide which steps are shown and how they read. */
export type StepProfile = Pick<OnboardingProfile, "teamSize"> & Partial<Pick<OnboardingProfile, "serviceStyle">>;

/**
 * The steps this restaurant sees. "Just me" skips the team step (question 6). The tables step reads differently for a counter
 * restaurant, which has one QR code instead of a table for every seat (counter-service.md D1).
 */
export function visibleSteps(profile: StepProfile): StepDefinition[] {
  return STEPS.filter((s) => s.shipped && !(s.id === "team" && profile.teamSize === "just_me")).map((s) => {
    if (s.id !== "tables") return s;
    if (profile.serviceStyle === "counter") {
      return {
        ...s,
        title: "Counter QR code",
        why: "We make the one QR code your guests scan to order. Stick it up where people queue. You can add tables later.",
        minutes: 1,
      };
    }
    if (profile.serviceStyle === "both") {
      return {
        ...s,
        title: "Tables and counter QR code",
        why: "We create your tables and their QR codes, and the one QR code for ordering at the counter.",
      };
    }
    return s;
  });
}

export function isStepComplete(statuses: Partial<Record<string, StepStatus>>, id: string): boolean {
  return statuses[id] === "done" || statuses[id] === "skipped";
}

/** The first visible step that is not done or skipped, or null when all are. */
export function nextStep(statuses: Partial<Record<string, StepStatus>>, profile: StepProfile): StepId | null {
  return visibleSteps(profile).find((s) => !isStepComplete(statuses, s.id))?.id ?? null;
}

/** "About 6 minutes left": the sum of the steps still to do. */
export function minutesLeft(statuses: Partial<Record<string, StepStatus>>, profile: StepProfile): number {
  return visibleSteps(profile)
    .filter((s) => !isStepComplete(statuses, s.id))
    .reduce((sum, s) => sum + s.minutes, 0);
}

export function describeMinutesLeft(minutes: number): string {
  if (minutes <= 0) return "All done";
  if (minutes === 1) return "About 1 minute left";
  return `About ${minutes} minutes left`;
}
