// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LiveRefresh } from "./live-refresh";
import { CONNECTED_REFRESH_MS, EVENT_DEBOUNCE_MS, FALLBACK_REFRESH_MS } from "./use-live-refresh";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const BRANCH = "0190aaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee";

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  onopen: (() => void) | null = null;
  onmessage: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  constructor(public url: string) {
    FakeEventSource.instances.push(this);
  }
  close() {
    this.closed = true;
  }
}

function firstStream(): FakeEventSource {
  const stream = FakeEventSource.instances[0];
  if (!stream) throw new Error("no stream was opened");
  return stream;
}

function tokenReply(body: unknown, ok = true) {
  return vi.fn().mockResolvedValue({ ok, json: async () => body });
}

describe("LiveRefresh", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    refresh.mockClear();
    FakeEventSource.instances = [];
    vi.stubGlobal("EventSource", FakeEventSource);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("falls back to a slow refresh when no live connection can be made", async () => {
    vi.stubGlobal("fetch", tokenReply({ live: false, channels: [] }));
    render(<LiveRefresh branchId={BRANCH} />);
    await advance(FALLBACK_REFRESH_MS * 3);
    expect(refresh).toHaveBeenCalledTimes(3);
    expect(FakeEventSource.instances).toHaveLength(0);
  });

  it("falls back when the token is refused", async () => {
    vi.stubGlobal("fetch", tokenReply({}, false));
    render(<LiveRefresh branchId={BRANCH} />);
    await advance(FALLBACK_REFRESH_MS);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("asks for the channels of the outlet on screen", async () => {
    const fetchMock = tokenReply({ live: true, token: "t", channels: ["org:o:branch:b:orders"] });
    vi.stubGlobal("fetch", fetchMock);
    render(<LiveRefresh branchId={BRANCH} />);
    await advance(0);
    expect(JSON.parse((fetchMock.mock.calls[0] as [string, { body: string }])[1].body)).toEqual({ branchId: BRANCH });
    expect(FakeEventSource.instances).toHaveLength(1);
    expect(decodeURIComponent(firstStream().url)).toContain("channels=org:o:branch:b:orders");
  });

  it("re-reads once, shortly after a burst of live events, and polls only slowly while connected", async () => {
    vi.stubGlobal("fetch", tokenReply({ live: true, token: "t", channels: ["org:o:branch:b:orders"] }));
    render(<LiveRefresh branchId={BRANCH} />);
    await advance(0);
    const stream = firstStream();
    act(() => stream.onopen?.());

    act(() => {
      stream.onmessage?.();
      stream.onmessage?.();
      stream.onmessage?.();
    });
    expect(refresh).not.toHaveBeenCalled();
    await advance(EVENT_DEBOUNCE_MS);
    expect(refresh).toHaveBeenCalledTimes(1);

    // The fifteen-second fallback no longer fires while the connection is up.
    refresh.mockClear();
    await advance(FALLBACK_REFRESH_MS * 2);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("goes back to the faster fallback when the connection drops", async () => {
    vi.stubGlobal("fetch", tokenReply({ live: true, token: "t", channels: ["org:o:branch:b:orders"] }));
    render(<LiveRefresh branchId={BRANCH} />);
    await advance(0);
    const stream = firstStream();
    act(() => stream.onopen?.());
    act(() => stream.onerror?.());
    await advance(CONNECTED_REFRESH_MS);
    expect(refresh).toHaveBeenCalled();
  });

  it("does nothing while the tab is hidden, and refreshes when it comes back", async () => {
    vi.stubGlobal("fetch", tokenReply({ live: false, channels: [] }));
    render(<LiveRefresh branchId={BRANCH} />);
    const state = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await advance(FALLBACK_REFRESH_MS * 2);
    expect(refresh).not.toHaveBeenCalled();

    state.mockReturnValue("visible");
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(refresh).toHaveBeenCalledTimes(1);
    state.mockRestore();
  });

  it("stops and closes the stream when it is removed", async () => {
    vi.stubGlobal("fetch", tokenReply({ live: true, token: "t", channels: ["org:o:branch:b:orders"] }));
    render(<LiveRefresh branchId={BRANCH} />);
    await advance(0);
    cleanup();
    expect(firstStream().closed).toBe(true);
    await advance(CONNECTED_REFRESH_MS * 2);
    expect(refresh).not.toHaveBeenCalled();
  });
});
