import { PgDialect, pgTable, uuid } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { excludeTestRows, isTestColumn } from "./test-flag";

describe("test data flag (Tech_2.7.2)", () => {
  const orders = pgTable("orders_probe", { id: uuid("id"), isTest: isTestColumn() });
  it("declares a required boolean that defaults to false", () => {
    expect(orders.isTest.notNull).toBe(true);
    expect(orders.isTest.default).toBe(false);
    expect(orders.isTest.name).toBe("is_test");
  });
  it("builds a condition that keeps real rows only", () => {
    const { sql, params } = new PgDialect().sqlToQuery(excludeTestRows(orders.isTest));
    expect(sql).toBe('"orders_probe"."is_test" = $1');
    expect(params).toEqual([false]);
  });
});
