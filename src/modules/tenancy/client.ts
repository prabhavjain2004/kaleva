/**
 * The parts of tenancy that are pure and safe to bundle into browser code: no database, no server-only imports.
 * Client components import from here instead of the module index, which pulls in the data layer.
 */
export { describeInterval, type HoursInterval, type SpecialDay } from "./hours";
