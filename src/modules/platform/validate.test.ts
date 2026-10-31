import { describe, expect, it } from "vitest";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { newAdminSchema, passwordChangeSchema } from "./admins";
import { announcementSchema } from "./settings";
import { subscriptionWord } from "./insights";
import { parseInput } from "./validate";

describe("parseInput", () => {
  const schema = z.object({
    name: z.string().min(2, "Enter a name."),
    days: z.coerce.number().int().min(1),
  });

  it("returns the parsed value", () => {
    expect(parseInput(schema, { name: "Asha", days: "7" })).toEqual({ name: "Asha", days: 7 });
  });

  it("turns a failure into the app's validation error with a message per field", () => {
    try {
      parseInput(schema, { name: "A", days: 0 });
      throw new Error("expected a failure");
    } catch (e) {
      expect(e).toBeInstanceOf(AppError);
      expect((e as AppError).code).toBe("validation_failed");
      expect((e as AppError).fields?.name).toEqual(["Enter a name."]);
      expect(Object.keys((e as AppError).fields ?? {})).toContain("days");
    }
  });

  it("files a problem with the whole value under form", () => {
    try {
      parseInput(z.uuid(), "nope", "That is not a Super Admin.");
      throw new Error("expected a failure");
    } catch (e) {
      expect((e as AppError).message).toBe("That is not a Super Admin.");
      expect(Object.keys((e as AppError).fields ?? {})).toEqual(["form"]);
    }
  });
});

describe("Super Admin input rules", () => {
  it("needs at least 12 characters for a password, new or changed", () => {
    expect(
      newAdminSchema.safeParse({ name: "Asha", email: "a@example.com", password: "elevenchars" })
        .success,
    ).toBe(false);
    expect(
      newAdminSchema.safeParse({ name: "Asha", email: "a@example.com", password: "twelve chars" })
        .success,
    ).toBe(true);
    expect(passwordChangeSchema.safeParse({ current: "x", next: "short" }).success).toBe(false);
  });

  it("lower-cases and checks the email", () => {
    const ok = newAdminSchema.parse({
      name: "Asha",
      email: "  Asha@Example.COM ",
      password: "twelve chars",
    });
    expect(ok.email).toBe("asha@example.com");
    expect(
      newAdminSchema.safeParse({ name: "Asha", email: "not an email", password: "twelve chars" })
        .success,
    ).toBe(false);
  });
});

describe("announcement rules", () => {
  it("keeps a message to 300 characters and one of two styles", () => {
    expect(
      announcementSchema.safeParse({ enabled: true, message: "x".repeat(300), tone: "info" })
        .success,
    ).toBe(true);
    expect(
      announcementSchema.safeParse({ enabled: true, message: "x".repeat(301), tone: "info" })
        .success,
    ).toBe(false);
    expect(
      announcementSchema.safeParse({ enabled: true, message: "Hi", tone: "danger" }).success,
    ).toBe(false);
  });
});

describe("subscriptionWord", () => {
  it("says each state in plain words and passes an unknown one through", () => {
    expect(subscriptionWord("active")).toBe("Paying");
    expect(subscriptionWord("past_due")).toBe("Payment overdue");
    expect(subscriptionWord("something_new")).toBe("something_new");
  });
});
