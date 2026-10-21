import { describe, expect, it } from "vitest";
import { AppError, toErrorResponse } from "./errors";

describe("AppError mapping", () => {
  it("maps a typed error to its status and safe message", () => {
    const { status, body } = toErrorResponse(AppError.forbidden());
    expect(status).toBe(403);
    expect(body.error.code).toBe("forbidden");
  });
  it("includes field errors for validation", () => {
    const { status, body } = toErrorResponse(
      AppError.validation("Check the fields.", { name: ["Required"] }),
    );
    expect(status).toBe(400);
    expect(body.error.fields).toEqual({ name: ["Required"] });
  });
  it("hides details of unknown errors", () => {
    const { status, body } = toErrorResponse(new Error("connection string leaked"));
    expect(status).toBe(500);
    expect(JSON.stringify(body)).not.toContain("leaked");
  });
});
