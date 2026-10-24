// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CounterPicker } from "./counter-picker";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(cleanup);

function setup(onSubmit = vi.fn((e: Event) => e.preventDefault())) {
  const { container } = render(
    <form onSubmit={(e) => onSubmit(e.nativeEvent)}>
      <CounterPicker suggested={["Kitchen", "Coffee bar"]} />
    </form>,
  );
  const form = container.querySelector("form") as HTMLFormElement;
  const box = screen.getByLabelText("Add another counter") as HTMLInputElement;
  const type = (text: string) => act(() => void fireEvent.change(box, { target: { value: text } }));
  const press = (name: string) =>
    act(() => void fireEvent.click(screen.getByRole("button", { name })));
  /** What the server would receive for this step. */
  const sent = () => {
    const data = new FormData(form);
    return { counters: data.getAll("counter"), more: data.get("moreCounters") };
  };
  return { box, type, press, sent, onSubmit };
}

describe("CounterPicker", () => {
  it("starts with the suggested counters ticked", () => {
    const { sent } = setup();
    expect(sent().counters).toEqual(["Kitchen", "Coffee bar"]);
  });

  it("adds one counter per press, ticked, and clears the box for the next", () => {
    const { box, type, press, sent } = setup();
    type("Dosa");
    press("Add counter");
    expect(box.value).toBe("");
    type("  Chaat   corner ");
    press("Add counter");
    expect(sent().counters).toEqual(["Kitchen", "Coffee bar", "Dosa", "Chaat corner"]);
    expect(sent().more).toBe("");
    expect(screen.getByRole("button", { name: "Remove Dosa" })).toBeTruthy();
  });

  it("adds with Enter and does not send the step", () => {
    const { box, type, sent, onSubmit } = setup();
    type("Dosa");
    const notPrevented = fireEvent.keyDown(box, { key: "Enter" });
    expect(notPrevented).toBe(false);
    expect(sent().counters).toContain("Dosa");
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("refuses a counter that is already listed, in any letter case", () => {
    const { type, press, sent } = setup();
    type("coffee BAR");
    press("Add counter");
    expect(screen.getByRole("alert").textContent).toBe("coffee BAR is already in the list.");
    expect(sent().counters).toEqual(["Kitchen", "Coffee bar"]);
    type("Dosa");
    press("Add counter");
    type("dosa");
    press("Add counter");
    expect(sent().counters.filter((c) => c === "Dosa")).toHaveLength(1);
  });

  it("asks for a real name when there is almost nothing typed", () => {
    const { type, press } = setup();
    type("D");
    press("Add counter");
    expect(screen.getByRole("alert").textContent).toMatch(/at least 2 letters/);
  });

  it("keeps the add button off while the box is empty", () => {
    const { type } = setup();
    const button = screen.getByRole("button", { name: "Add counter" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    type("Dosa");
    expect(button.disabled).toBe(false);
  });

  it("removes an added counter", () => {
    const { type, press, sent } = setup();
    type("Dosa");
    press("Add counter");
    press("Remove Dosa");
    expect(sent().counters).toEqual(["Kitchen", "Coffee bar"]);
  });

  it("still sends a name that was typed but not added", () => {
    const { type, sent } = setup();
    type("Dosa");
    expect(sent().more).toBe("Dosa");
  });
});
