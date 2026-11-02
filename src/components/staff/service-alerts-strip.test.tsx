// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ServiceRequestView } from "@/modules/orders/client";
import { ServiceAlertsStrip } from "./service-alerts-strip";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/app/(staff)/app/(shell)/tables/actions", () => ({
  acknowledgeServiceRequestAction: vi.fn(),
  resolveServiceRequestAction: vi.fn(),
}));

function request(over: Partial<ServiceRequestView> & { id: string; tableLabel: string }): ServiceRequestView {
  return {
    tableSessionId: `session-${over.id}`,
    tableId: `table-${over.id}`,
    type: "call_waiter",
    status: "open",
    createdAt: "2026-11-02T12:00:00.000Z",
    ageMinutes: 0,
    acknowledgedAt: null,
    assignedWaiterName: null,
    emphasis: "normal",
    ...over,
  };
}

const order = () => screen.getAllByText(/^(T-\d)$/).map((el) => el.textContent);

describe("ServiceAlertsStrip (issue #75)", () => {
  afterEach(() => cleanup());

  it("shows requests in the order it is given, so the server's order is kept", () => {
    render(
      <ServiceAlertsStrip
        canRespond
        requests={[
          request({ id: "1", tableLabel: "T-1", emphasis: "yours", assignedWaiterName: "Ravi Kumar" }),
          request({ id: "2", tableLabel: "T-2", emphasis: "everyone", assignedWaiterName: "Meera Shah" }),
          request({ id: "3", tableLabel: "T-3" }),
          request({ id: "4", tableLabel: "T-4", emphasis: "dimmed", assignedWaiterName: "Meera Shah" }),
        ]}
      />,
    );
    expect(order()).toEqual(["T-1", "T-2", "T-3", "T-4"]);
  });

  it("marks a request as Yours for the assigned waiter, and names the waiter for others", () => {
    render(
      <ServiceAlertsStrip
        canRespond
        requests={[
          request({ id: "1", tableLabel: "T-1", emphasis: "yours", assignedWaiterName: "Ravi Kumar" }),
          request({ id: "2", tableLabel: "T-2", emphasis: "dimmed", assignedWaiterName: "Meera Shah" }),
        ]}
      />,
    );
    expect(screen.getByText("Yours")).toBeTruthy();
    expect(screen.getByText(/Waiter: Meera/)).toBeTruthy();
    expect(document.querySelector('[data-emphasis="dimmed"]')?.className).toContain("opacity-60");
  });

  it("highlights an escalated request for everyone, and leaves a table with no waiter as it was", () => {
    render(
      <ServiceAlertsStrip
        canRespond
        requests={[
          request({ id: "1", tableLabel: "T-1", emphasis: "everyone", assignedWaiterName: "Ravi Kumar" }),
          request({ id: "2", tableLabel: "T-2" }),
        ]}
      />,
    );
    expect(screen.getByText("Needs anyone")).toBeTruthy();
    const plain = document.querySelector('[data-emphasis="normal"]');
    expect(plain?.className).not.toContain("opacity-60");
    expect(plain?.className).not.toContain("ring-2");
    expect(screen.queryByText("Yours")).toBeNull();
  });
});
