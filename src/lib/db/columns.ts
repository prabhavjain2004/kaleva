import { bigint, integer, timestamp, uuid } from "drizzle-orm/pg-core";
import { uuidv7 } from "../id";

/** Shared column helpers (Tech_0.3.3). Money is integer paise, rates are integer basis points. */

export const id = () =>
  uuid("id")
    .primaryKey()
    .$defaultFn(() => uuidv7());

export const timestamps = () => ({
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const createdAtOnly = () => ({
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Every tenant-owned row carries its organisation (HLD_0.3.4). The foreign key is added where the table is defined. */
export const organizationId = () => uuid("organization_id").notNull();

/** Branch-owned rows also carry their branch. */
export const branchId = () => uuid("branch_id").notNull();

/** Integer paise stored as bigint, read as a JS number (safe up to about 90 trillion rupees). */
export const paise = (name: string) => bigint(name, { mode: "number" });

/** Integer basis points (500 = 5%). */
export const bps = (name: string) => integer(name);
