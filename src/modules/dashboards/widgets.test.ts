import { describe, expect, it } from "vitest";
import {
  WIDGET_CATALOG,
  WIDGET_TYPES,
  hasDuplicateIds,
  newWidget,
  normalizeWidget,
  starterWidgets,
  widgetsSchema,
} from "./widgets";

describe("the widget catalogue", () => {
  it("describes every widget type and gives it a default size it allows", () => {
    for (const type of WIDGET_TYPES) {
      const entry = WIDGET_CATALOG[type];
      expect(entry.label.length).toBeGreaterThan(0);
      expect(entry.description.length).toBeGreaterThan(0);
      expect(entry.sizes).toContain(entry.defaultSize);
    }
  });

  it("makes new widgets with ids that are never reused", () => {
    const a = newWidget("kpi");
    const b = newWidget("trend", [a.id]);
    const c = newWidget("live", [a.id, b.id, "w3"]);
    expect(new Set([a.id, b.id, c.id, "w3"]).size).toBe(4);
    expect(newWidget("trend")).toMatchObject({ metric: "sales", shape: "area", split: "all" });
  });

  it("starts a new dashboard with widgets that are valid and distinct", () => {
    const widgets = starterWidgets();
    expect(widgetsSchema.safeParse(widgets).success).toBe(true);
    expect(hasDuplicateIds(widgets)).toBe(false);
    expect(widgets.map((w) => w.type)).toEqual(["kpi", "kpi", "kpi", "trend", "live"]);
  });

  it("lets the catalogue, not the stored value, decide how a widget looks", () => {
    expect(normalizeWidget({ id: "a", type: "outlet_table", size: "small" }).size).toBe("large");
    expect(normalizeWidget({ id: "a", type: "kpi", size: "large", metric: "profit" })).toMatchObject({ size: "small", metric: "sales" });
    expect(normalizeWidget({ id: "a", type: "trend", size: "medium", metric: "orders" })).toMatchObject({ metric: "orders", shape: "area", split: "all" });
    // Options that belong to another widget are dropped.
    expect(normalizeWidget({ id: "a", type: "live", size: "large", metric: "sales", shape: "bars" })).toEqual({ id: "a", type: "live", size: "large" });
  });

  it("refuses a widget type that is not in the catalogue, and too many widgets", () => {
    expect(widgetsSchema.safeParse([{ id: "a", type: "run_sql", size: "large" }]).success).toBe(false);
    expect(widgetsSchema.safeParse(Array.from({ length: 25 }, (_, i) => newWidget("kpi", [`x${i}`]))).success).toBe(false);
    expect(hasDuplicateIds([newWidget("kpi"), newWidget("kpi")])).toBe(true);
  });
});
