import { expect } from "vitest";

/** The innermost message of an error chain. Drizzle wraps driver errors in "Failed query: ...". */
export function rootMessage(error: unknown): string {
  let current: unknown = error;
  let message = "";
  for (let i = 0; i < 6 && current; i++) {
    const e = current as { message?: string; cause?: unknown };
    if (e.message) message = e.message;
    current = e.cause;
  }
  return message;
}

/** Expects a promise to reject and checks the underlying database or application message. */
export async function expectRejection(promise: Promise<unknown>, pattern: RegExp): Promise<void> {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  expect(caught, "expected the call to be rejected").toBeDefined();
  expect(rootMessage(caught)).toMatch(pattern);
}
