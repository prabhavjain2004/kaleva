/** The 28 states and 8 union territories of India, as written in addresses. */
export const INDIAN_STATES = [
  "Andaman and Nicobar Islands",
  "Andhra Pradesh",
  "Arunachal Pradesh",
  "Assam",
  "Bihar",
  "Chandigarh",
  "Chhattisgarh",
  "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi",
  "Goa",
  "Gujarat",
  "Haryana",
  "Himachal Pradesh",
  "Jammu and Kashmir",
  "Jharkhand",
  "Karnataka",
  "Kerala",
  "Ladakh",
  "Lakshadweep",
  "Madhya Pradesh",
  "Maharashtra",
  "Manipur",
  "Meghalaya",
  "Mizoram",
  "Nagaland",
  "Odisha",
  "Puducherry",
  "Punjab",
  "Rajasthan",
  "Sikkim",
  "Tamil Nadu",
  "Telangana",
  "Tripura",
  "Uttar Pradesh",
  "Uttarakhand",
  "West Bengal",
] as const;

export type IndianState = (typeof INDIAN_STATES)[number];

function key(value: string): string {
  return value.trim().toLowerCase().replace(/&/g, "and").replace(/\s+/g, " ");
}

/** Options for a select: an empty choice first, so a new outlet does not start on Andaman and Nicobar Islands. */
export const INDIAN_STATE_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "", label: "Choose a state" },
  ...INDIAN_STATES.map((s) => ({ value: s, label: s })),
];

const BY_KEY = new Map<string, IndianState>(INDIAN_STATES.map((s) => [key(s), s]));

/** The listed spelling of a state, ignoring case and spacing, or null when it is not an Indian state. */
export function matchIndianState(value: string | null | undefined): IndianState | null {
  if (!value) return null;
  return BY_KEY.get(key(value)) ?? null;
}
