// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LiveRefresh, LIVE_REFRESH_MS } from "./live-refresh";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

describe("LiveRefresh", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    refresh.mockClear();
    render(<LiveRefresh />);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("re-reads the page on every interval while the tab is visible", async () => {
    await advance(LIVE_REFRESH_MS * 3);
    expect(refresh).toHaveBeenCalledTimes(3);
  });

  it("does nothing while the tab is hidden, and refreshes when it comes back", async () => {
    const state = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await advance(LIVE_REFRESH_MS * 2);
    expect(refresh).not.toHaveBeenCalled();

    state.mockReturnValue("visible");
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(refresh).toHaveBeenCalledTimes(1);
    state.mockRestore();
  });

  it("stops when it is removed", async () => {
    cleanup();
    await advance(LIVE_REFRESH_MS * 2);
    expect(refresh).not.toHaveBeenCalled();
  });
});
