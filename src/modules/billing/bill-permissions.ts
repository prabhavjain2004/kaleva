import { can, type TenantContext } from "@/modules/access";

/**
 * Which money actions the bill screen offers this person (issue #73). Hiding a button is a convenience only: every action still
 * checks the same permission on the server, which is what protects the bill. One flag per button, each tied to the permission that
 * the server asks for when the action is taken.
 */
export type BillPermissions = {
  /** Record Payment: `payments.record`. */
  recordPayment: boolean;
  /** Pay online (payment link): `payments.record`. */
  payOnline: boolean;
  /** Discount, coupon and loyalty: `discounts.apply`. */
  applyDiscount: boolean;
  /** Comp a dish: `comps.issue`. */
  comp: boolean;
  /** Void a dish: `voids.issue`. */
  voidLine: boolean;
  /** Void the whole bill: `voids.issue`. */
  voidBill: boolean;
  /** Refund or correction: `refunds.issue`. */
  refund: boolean;
  /** Attach a paid bill to a guest: `customers.manage`. */
  attachGuest: boolean;
};

export function billPermissionsFor(ctx: TenantContext, branchId: string): BillPermissions {
  const at = { branchId };
  return {
    recordPayment: can(ctx, "payments.record", at),
    payOnline: can(ctx, "payments.record", at),
    applyDiscount: can(ctx, "discounts.apply", at),
    comp: can(ctx, "comps.issue", at),
    voidLine: can(ctx, "voids.issue", at),
    voidBill: can(ctx, "voids.issue", at),
    refund: can(ctx, "refunds.issue", at),
    attachGuest: can(ctx, "customers.manage", at),
  };
}

