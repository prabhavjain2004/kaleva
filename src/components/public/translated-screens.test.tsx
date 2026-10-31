// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { ReceiptViewData } from "@/modules/billing/client";
import { CustomerReceiptView } from "./customer-receipt";
import { LocaleProvider, Tr } from "./locale-context";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const receipt: ReceiptViewData = {
  restaurantName: "Spice Route",
  legalName: null,
  branchName: "Main",
  branchAddress: null,
  gstin: null,
  billNumber: 4,
  invoiceNumber: "B1/26-27/00001",
  invoiceDate: "2026-10-27",
  tableLabel: "T1",
  billDate: "2026-10-27",
  lines: [
    {
      itemName: "Dal Makhani",
      variantName: "Regular",
      quantity: 1,
      unitPricePaise: 30000,
      modifiers: [],
      grossPaise: 30000,
      discountPaise: 0,
      netPaise: 30000,
      taxRateName: "GST",
      taxRateBp: 500,
      taxPaise: 1500,
      status: "active",
    },
  ],
  subtotalPaise: 30000,
  discountPaise: 0,
  serviceChargePaise: 0,
  taxTotalPaise: 1500,
  roundOffPaise: 0,
  totalPaise: 31500,
  paidPaise: 31500,
  duePaise: 0,
  taxBreakup: [],
  payments: [],
  expiresAt: "2026-11-27",
};

afterEach(() => {
  cleanup();
  document.cookie = "kaleva-locale=; max-age=0; path=/";
});

describe("translated guest screens (issue #14)", () => {
  it("shows the receipt in Hindi when the guest chose Hindi, and English otherwise", () => {
    render(
      <LocaleProvider locale="hi">
        <CustomerReceiptView receipt={receipt} />
      </LocaleProvider>,
    );
    expect(screen.getByText("कुल:")).toBeTruthy();
    expect(screen.getByText("डिजिटल रसीद")).toBeTruthy();
    expect(screen.queryByText("Total:")).toBeNull();
    // Dish names are the restaurant's own words and are not translated here.
    expect(screen.getByText("Dal Makhani")).toBeTruthy();
    cleanup();

    render(<CustomerReceiptView receipt={receipt} />);
    expect(screen.getByText("Total:")).toBeTruthy();
  });

  it("switches a cached page's text to the language in the cookie in the browser", () => {
    document.cookie = "kaleva-locale=hi; path=/";
    render(<Tr k="page.viewMenu" />);
    expect(screen.getByText("मेन्यू देखें")).toBeTruthy();
    cleanup();

    document.cookie = "kaleva-locale=; max-age=0; path=/";
    render(<Tr k="page.viewMenu" />);
    expect(screen.getByText("View menu")).toBeTruthy();
  });
});
