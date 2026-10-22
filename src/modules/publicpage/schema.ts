import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  jsonb,
  pgPolicy,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { id, organizationId, timestamps } from "../../lib/db/columns";
import { kalevaApp, platformReadPolicies, systemPolicies, tenantPolicies } from "../../lib/db/rls";
import { mediaAssets } from "../media/schema";
import { branches, organizations } from "../tenancy/schema";

/**
 * Public addresses (Tech_2.3.1). `domain/<handle>` is the restaurant page and `domain/<handle>/<outlet>` an
 * outlet page. Handles are case-insensitive and stored lowercase. A changed handle keeps its old row with
 * `is_current = false`, so the old address keeps redirecting. Resolving an address is deliberately readable
 * without a tenant (it is public by design); everything else is tenant-scoped.
 */
export const handles = pgTable(
  "handles",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    handle: text("handle").notNull(),
    /** `organization` for the restaurant address, `outlet` for an outlet's name inside it. */
    kind: text("kind").notNull(),
    branchId: uuid("branch_id"),
    isCurrent: boolean("is_current").notNull().default(true),
    ...timestamps(),
  },
  (t) => [
    // Restaurant handles are unique across the platform, whether current or retired.
    uniqueIndex("handles_org_handle_uq")
      .on(sql`lower(${t.handle})`)
      .where(sql`${t.kind} = 'organization'`),
    // Outlet handles are unique within the restaurant.
    uniqueIndex("handles_outlet_handle_uq")
      .on(t.organizationId, sql`lower(${t.handle})`)
      .where(sql`${t.kind} = 'outlet'`),
    uniqueIndex("handles_one_current_org_uq")
      .on(t.organizationId)
      .where(sql`${t.kind} = 'organization' and ${t.isCurrent}`),
    // The outlet must belong to the same restaurant: a row can never point at another restaurant's outlet.
    foreignKey({ name: "handles_branch_org_fk", columns: [t.branchId, t.organizationId], foreignColumns: [branches.id, branches.organizationId] }).onDelete("cascade"),
    index("handles_org_idx").on(t.organizationId),
    check("handles_kind_chk", sql`${t.kind} in ('organization', 'outlet')`),
    check("handles_branch_chk", sql`(${t.kind} = 'outlet') = (${t.branchId} is not null)`),
    check("handles_format_chk", sql`${t.handle} ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(${t.handle}) between 3 and 40`),
    ...tenantPolicies("handles"),
    // Anyone can resolve an address to an organisation. Nothing else about the organisation is exposed here.
    pgPolicy("handles_public_resolve", { for: "select", to: kalevaApp, using: sql`true` }),
    ...platformReadPolicies("handles"),
  ],
);

/** What a restaurant's public page shows (Tech_2.3.3). The accent is validated for contrast on the server. */
export const publicPageSettings = pgTable(
  "public_page_settings",
  {
    organizationId: uuid("organization_id")
      .primaryKey()
      .references(() => organizations.id, { onDelete: "cascade" }),
    published: boolean("published").notNull().default(false),
    tagline: text("tagline").notNull().default(""),
    about: text("about").notNull().default(""),
    cuisine: text("cuisine").array().notNull().default(sql`'{}'::text[]`),
    /** Media ids. The media table arrives with images in Phase 3. */
    logoMediaId: uuid("logo_media_id"),
    coverMediaId: uuid("cover_media_id"),
    themePreset: text("theme_preset").notNull().default("modern"),
    /** One of the eight accent ids, or `custom`. */
    accent: text("accent").notNull().default("teal"),
    accentCustom: text("accent_custom"),
    socialLinks: jsonb("social_links").$type<Record<string, string>>().notNull().default({}),
    showContact: boolean("show_contact").notNull().default(true),
    ...timestamps(),
  },
  (t) => [
    // A logo or cover must be one of this restaurant's own files.
    foreignKey({
      name: "public_page_logo_fk",
      columns: [t.logoMediaId, t.organizationId],
      foreignColumns: [mediaAssets.id, mediaAssets.organizationId],
    }),
    foreignKey({
      name: "public_page_cover_fk",
      columns: [t.coverMediaId, t.organizationId],
      foreignColumns: [mediaAssets.id, mediaAssets.organizationId],
    }),
    check("public_page_theme_chk", sql`${t.themePreset} in ('classic', 'modern', 'street', 'minimal')`),
    check("public_page_custom_chk", sql`${t.accentCustom} is null or ${t.accentCustom} ~ '^#[0-9a-f]{6}$'`),
    pgPolicy("public_page_settings_tenant", {
      for: "all",
      to: kalevaApp,
      using: sql`organization_id = nullif(current_setting('app.org_id', true), '')::uuid`,
      withCheck: sql`organization_id = nullif(current_setting('app.org_id', true), '')::uuid`,
    }),
    // The sitemap lists every published page across restaurants (Tech_4.1.4).
    ...systemPolicies("public_page_settings"),
    ...platformReadPolicies("public_page_settings"),
  ],
);
