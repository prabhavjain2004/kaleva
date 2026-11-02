// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BillPermissions } from "@/modules/billing/client";
import type { BillDetailView } from "@/modules/billing/client";
import { BillScreen } from "./bill-screen";

vi.mock("@/app/(staff)/app/(shell)/billing/actions", () => ({
  applyDiscountAction: vi.fn(),
  compBillLineAction: vi.fn(),
  issueRefundAction: vi.fn(),
  recordPaymentAction: vi.fn(),
  createPayLinkAction: vi.fn(),
  voidBillAction: vi.fn(),
  voidBillLineAction: vi.fn(),
}));
vi.mock("@/app/(staff)/app/(shell)/guests/actions", () => ({
  applyCouponAction: vi.fn(),
  linkBillAction: vi.fn(),
}));

const NONE: BillPermissions = {
  recordPayment: false,
  payOnline: false,
  applyDiscount: false,
  comp: false,
  voidLine: false,
  voidBill: false,
  refund: false,
  attachGuest: false,
};
const ALL: BillPermissions = Object.fromEntries(Object.keys(NONE).map((k) => [k, true])) as BillPermissions;

function bill(over: Partial<BillDetailView> = {}): BillDetailView {
  return {
    id: "bill-1",
    organizationId: "org-1",
    branchId: "branch-1",
    tableSessionId: "session-1",
    billNumber: 1,
    invoiceNumber: null,
    invoiceDate: null,
    status: "open",
    pricingMode: "tax_exclusive",
    subtotalPaise: 20000,
    discountPaise: 0,
    serviceChargePaise: 0,
    taxTotalPaise: 0,
    roundOffPaise: 0,
    totalPaise: 20000,
    paidPaise: 0,
    refundedPaise: 0,
    duePaise: 20000,
    taxBreakup: [],
    frozenAt: null,
    paidAt: null,
    createdAt: "2026-11-02T10:00:00.000Z",
    lines: [
      {
        id: "line-1",
        orderId: "order-1",
        orderLineId: "ol-1",
        itemName: "Paneer Tikka",
        variantName: "Full",
        quantity: 1,
        unitPricePaise: 20000,
        modifiers: [],
        grossPaise: 20000,
        discountPaise: 0,
        netPaise: 20000,
        taxRateName: "GST 5%",
        taxRateBp: 500,
        taxPaise: 0,
        status: "active",
        adjustmentReason: null,
      },
    ],
    adjustments: [],
    payments: [],
    refunds: [],
    ...over,
  };
}

function show(permissions: BillPermissions, over: Partial<BillDetailView> = {}, extra = {}) {
  render(
    <BillScreen
      bill={bill(over)}
      permissions={permissions}
      online={{ available: true, attempts: [] }}
      guests={[{ id: "g1", name: "Asha", maskedPhone: "98XXXXXX10" }]}
      {...extra}
    />,
  );
}

const has = (name: RegExp | string) => screen.queryAllByRole("button", { name }).length > 0;
const ASK = /Ask a cashier or manager to take payment/;

describe("BillScreen buttons follow the person's permissions (issue #73)", () => {
  afterEach(() => cleanup());

  it("shows a view-only person the bill and one calm line, and no money button", () => {
    show(NONE);
    expect(screen.getByText(/Paneer Tikka/)).toBeTruthy();
    expect(screen.getByText(ASK)).toBeTruthy();
    for (const name of [/Record Payment/, /Discount/, /Pay online/, /^Comp$/, /^Void$/, /Void Bill/]) {
      expect(has(name)).toBe(false);
    }
  });

  it("shows a cashier Record Payment, Discount and Pay online, but not Comp, Void or Refund", () => {
    show({ ...NONE, recordPayment: true, payOnline: true, applyDiscount: true });
    expect(has(/Record Payment/)).toBe(true);
    expect(has(/Discount/)).toBe(true);
    expect(has(/Pay online/)).toBe(true);
    expect(has(/^Comp$/)).toBe(false);
    expect(has(/^Void$/)).toBe(false);
    expect(has(/Void Bill/)).toBe(false);
    expect(screen.queryByText(ASK)).toBeNull();
  });

  it("shows a manager Comp and Void on each dish, and Void Bill on an unpaid bill", () => {
    show({ ...NONE, recordPayment: true, applyDiscount: true, comp: true, voidLine: true, voidBill: true });
    expect(has(/^Comp$/)).toBe(true);
    expect(has(/^Void$/)).toBe(true);
    expect(has(/Void Bill/)).toBe(true);
    expect(has(/Refund/)).toBe(false);
  });

  it("offers Refund only to someone who may issue one, and only once something is paid", () => {
    show({ ...NONE, refund: true }, { paidPaise: 20000, duePaise: 0, status: "paid" });
    expect(has(/Refund/)).toBe(true);
    cleanup();
    show(NONE, { paidPaise: 20000, duePaise: 0, status: "paid" });
    expect(has(/Refund/)).toBe(false);
  });

  it("shows everything to someone who holds every permission", () => {
    show(ALL);
    for (const name of [/Record Payment/, /Discount/, /Pay online/, /^Comp$/, /^Void$/, /Void Bill/]) {
      expect(has(name)).toBe(true);
    }
    expect(screen.queryByText(ASK)).toBeNull();
  });

  it("attaches a paid bill to a guest only for someone who may manage guests", () => {
    show({ ...NONE, attachGuest: true }, { status: "paid", paidPaise: 20000, duePaise: 0 });
    expect(screen.queryByLabelText(/Attach this visit to a guest/)).not.toBeNull();
    cleanup();
    show(NONE, { status: "paid", paidPaise: 20000, duePaise: 0 });
    expect(screen.queryByLabelText(/Attach this visit to a guest/)).toBeNull();
  });
});
