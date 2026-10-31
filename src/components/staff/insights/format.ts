/** Small formatting helpers for the stakeholder overview charts. Money is integer paise; nothing here does money arithmetic. */

/** A short rupee amount for chart axes and tiles, in the Indian way: 12k, 1.2L, 2.5Cr. */
export function compactInr(paise: number): string {
  const sign = paise < 0 ? "-" : "";
  const rupees = Math.abs(paise) / 100;
  const trim = (n: number) => String(Math.round(n * 10) / 10).replace(/\.0$/, "");
  if (rupees >= 10_000_000) return `${sign}₹${trim(rupees / 10_000_000)}Cr`;
  if (rupees >= 100_000) return `${sign}₹${trim(rupees / 100_000)}L`;
  if (rupees >= 1_000) return `${sign}₹${trim(rupees / 1_000)}k`;
  return `${sign}₹${Math.round(rupees)}`;
}

/** "31 Oct" from a YYYY-MM-DD business date. */
export function shortDate(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return date;
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
}

/** "Mon 31 Oct" for tooltips. */
export function longDate(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return date;
  return d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

/** "6 am", "12 pm" for an hour of the day, 0 to 23. */
export function hourLabel(hour: number): string {
  const h = ((hour + 11) % 12) + 1;
  return `${h} ${hour < 12 ? "am" : "pm"}`;
}

/** "cash" becomes "Cash", "upi" becomes "UPI". */
export function methodLabel(method: string): string {
  if (method.toLowerCase() === "upi") return "UPI";
  const spaced = method.replace(/_/g, " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** "+12%", "-5%", "0%". */
export function percentLabel(change: number): string {
  if (change > 0) return `+${change}%`;
  return `${change}%`;
}
