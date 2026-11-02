import { describe, expect, it } from "vitest";
import { plural, pluralWord } from "./plural";

describe("plural (issue #77)", () => {
  it("uses the singular for exactly one", () => {
    expect(plural(1, "order")).toBe("1 order");
    expect(pluralWord(1, "order")).toBe("order");
  });

  it("uses the plural for two or more, and for zero", () => {
    expect(plural(2, "order")).toBe("2 orders");
    expect(plural(12, "table")).toBe("12 tables");
    expect(plural(0, "order")).toBe("0 orders");
  });

  it("takes an irregular plural", () => {
    expect(plural(1, "dish", "dishes")).toBe("1 dish");
    expect(plural(3, "dish", "dishes")).toBe("3 dishes");
    expect(plural(2, "person", "people")).toBe("2 people");
  });
});
