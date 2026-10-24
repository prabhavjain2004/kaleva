// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GlobalLoading } from "./global-loading";

vi.mock("next/navigation", () => ({ usePathname: () => "/app" }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Deferred = { promise: Promise<Response>; resolve: () => void };
function deferred(): Deferred {
  let resolve!: () => void;
  const promise = new Promise<Response>((r) => {
    resolve = () => r(new Response("ok"));
  });
  return { promise, resolve };
}

const screen = () => document.querySelector("[data-global-loading]");
const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

describe("GlobalLoading", () => {
  let pending: Deferred;
  const original = window.fetch;

  beforeEach(() => {
    vi.useFakeTimers();
    pending = deferred();
    window.fetch = vi.fn(() => pending.promise) as unknown as typeof window.fetch;
    render(<GlobalLoading />);
  });

  afterEach(() => {
    cleanup();
    window.fetch = original;
    vi.useRealTimers();
  });

  it("shows after a short wait for a request that follows a click, and hides when it ends", async () => {
    document.body.click();
    const request = window.fetch("/api/something", { method: "POST" });
    await advance(150);
    expect(screen()).toBeNull();
    await advance(100);
    expect(screen()).not.toBeNull();

    pending.resolve();
    await request;
    await advance(500);
    expect(screen()).toBeNull();
  });

  it("never flashes for a quick request", async () => {
    document.body.click();
    const request = window.fetch("/api/quick");
    await advance(100);
    pending.resolve();
    await request;
    await advance(1000);
    expect(screen()).toBeNull();
  });

  it("ignores requests the app makes by itself, with no click before them", async () => {
    void window.fetch("/api/something");
    await advance(500);
    expect(screen()).toBeNull();
  });

  it("ignores prefetches, other sites and background paths", async () => {
    document.body.click();
    void window.fetch("/dashboard", { headers: { "Next-Router-Prefetch": "1" } });
    void window.fetch("https://example.com/data");
    void window.fetch("/api/realtime/token");
    await advance(500);
    expect(screen()).toBeNull();
  });

  it("shows for a click on a link to another page, then lets go", async () => {
    const link = document.createElement("a");
    link.href = "/app/orders";
    link.textContent = "Orders";
    document.body.append(link);
    link.click();
    await advance(250);
    expect(screen()).not.toBeNull();
    await advance(1500);
    expect(screen()).toBeNull();
    link.remove();
  });

  it("does nothing for a link that opens elsewhere or stays on the same page", async () => {
    const same = document.createElement("a");
    same.href = window.location.pathname + window.location.search;
    const newTab = document.createElement("a");
    newTab.href = "/app/orders";
    newTab.target = "_blank";
    const other = document.createElement("a");
    other.href = "https://example.com/";
    document.body.append(same, newTab, other);
    for (const a of [same, newTab, other]) a.addEventListener("click", (e) => e.preventDefault());
    for (const a of [same, newTab, other]) a.click();
    await advance(500);
    expect(screen()).toBeNull();
    same.remove();
    newTab.remove();
    other.remove();
  });

  it("gives up after the safety limit even if a request never ends", async () => {
    document.body.click();
    void window.fetch("/api/stuck");
    await advance(500);
    expect(screen()).not.toBeNull();
    await advance(21_000);
    expect(screen()).toBeNull();
  });

  it("puts the original fetch back when it is removed", () => {
    cleanup();
    expect(window.fetch).toEqual(expect.any(Function));
    expect(vi.isMockFunction(window.fetch)).toBe(true);
  });
});
