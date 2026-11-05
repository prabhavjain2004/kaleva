/**
 * Creates a demo café with an owner account, a published menu, tables and a public page, so a reviewer (for example a payment
 * provider) can sign in and see the product working. Everything goes through the same services the app uses.
 *
 * The owner's password is read from DEMO_CAFE_PASSWORD (at least 10 characters). When it is not set, a password is generated,
 * saved to .env.local (git-ignored) and printed once, because the owner has to hand it over. The script stops without changing
 * anything if the owner's email already has an account, so it is safe to run twice.
 *
 *   pnpm demo:seed-cafe
 */
import "./env";
import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { withTransaction } from "../src/lib/db";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { loadTenantContext, type TenantContext } from "../src/modules/access";
import { createVerifiedAccount, findUserByEmail } from "../src/modules/identity";
import { getAuth } from "../src/modules/identity/auth";
import { accounts } from "../src/modules/identity/schema";
import { listBranchesInScope, listMyOrganizations } from "../src/modules/tenancy";
import { attachGroup, createCategory, getBuilderMenu, createGroup, createItem, setCategoryStatus, setItemStatus } from "../src/modules/menu";
import { completeStep, createOrganization, saveProfile } from "../src/modules/onboarding";
import { savePublicPageSettings, setHandle } from "../src/modules/publicpage";
import { addTaxRate, listTaxRates } from "../src/modules/taxes";
import { bulkCreateTables, listTables } from "../src/modules/tables";

const OWNER_EMAIL = (process.env.DEMO_CAFE_EMAIL ?? "demo.owner@nexgenfc.tech").toLowerCase();
const OWNER_NAME = "Demo Cafe Owner";
const CAFE_NAME = "Brew Street Café";
const HANDLES = ["brew-street", "brew-street-cafe", "brew-street-demo"];
const GST = "GST 5%";

type Size = readonly [name: string, rupees: number];
type Dish = {
  name: string;
  description: string;
  mark: "veg" | "non_veg" | "egg";
  sizes: readonly Size[];
  extras?: readonly ("milk" | "coffee" | "syrup")[];
};

const MENU: ReadonlyArray<{ category: string; dishes: readonly Dish[] }> = [
  {
    category: "Coffee",
    dishes: [
      { name: "Espresso", description: "A short, strong shot of our house blend.", mark: "veg", sizes: [["Single", 90], ["Double", 130]], extras: ["syrup"] },
      { name: "Cappuccino", description: "Espresso with steamed milk and a deep layer of foam.", mark: "veg", sizes: [["Regular", 140], ["Large", 180]], extras: ["milk", "coffee", "syrup"] },
      { name: "Café Latte", description: "Smooth espresso with plenty of silky steamed milk.", mark: "veg", sizes: [["Regular", 150], ["Large", 190]], extras: ["milk", "coffee", "syrup"] },
      { name: "Cold Coffee", description: "Chilled coffee blended with milk and ice.", mark: "veg", sizes: [["Regular", 160], ["Large", 200]], extras: ["milk", "coffee", "syrup"] },
      { name: "Filter Coffee", description: "South Indian style, strong and frothy.", mark: "veg", sizes: [["Cup", 80]] },
    ],
  },
  {
    category: "Tea",
    dishes: [
      { name: "Masala Chai", description: "Tea brewed with ginger, cardamom and milk.", mark: "veg", sizes: [["Cup", 50], ["Large", 80]] },
      { name: "Green Tea", description: "Light and fresh, served hot.", mark: "veg", sizes: [["Cup", 90]] },
      { name: "Iced Lemon Tea", description: "Black tea over ice with fresh lemon.", mark: "veg", sizes: [["Glass", 120]] },
    ],
  },
  {
    category: "Cold and fresh",
    dishes: [
      { name: "Fresh Lime Soda", description: "Lime, soda and ice. Sweet or salted.", mark: "veg", sizes: [["Glass", 90]] },
      { name: "Mango Smoothie", description: "Ripe mango blended with yoghurt.", mark: "veg", sizes: [["Regular", 170]] },
      { name: "Chocolate Shake", description: "Thick chocolate shake with a scoop of ice cream.", mark: "veg", sizes: [["Regular", 180]] },
    ],
  },
  {
    category: "Sandwiches",
    dishes: [
      { name: "Veg Grilled Sandwich", description: "Vegetables, cheese and green chutney, grilled until crisp.", mark: "veg", sizes: [["Regular", 130]] },
      { name: "Paneer Tikka Sandwich", description: "Smoky paneer tikka with onions and mint mayo.", mark: "veg", sizes: [["Regular", 170]] },
      { name: "Chicken Club Sandwich", description: "Grilled chicken, lettuce, tomato and cheese in toasted bread.", mark: "non_veg", sizes: [["Regular", 210]] },
      { name: "Egg Bhurji Toast", description: "Spiced scrambled eggs on buttered toast.", mark: "egg", sizes: [["Regular", 140]] },
    ],
  },
  {
    category: "Snacks",
    dishes: [
      { name: "French Fries", description: "Crisp, salted and served with ketchup.", mark: "veg", sizes: [["Regular", 120]] },
      { name: "Peri Peri Fries", description: "Fries tossed in peri peri seasoning.", mark: "veg", sizes: [["Regular", 140]] },
      { name: "Veg Puff", description: "Flaky pastry filled with spiced vegetables.", mark: "veg", sizes: [["Piece", 60]] },
      { name: "Chicken Nuggets", description: "Crumbed chicken pieces with a spicy dip.", mark: "non_veg", sizes: [["6 pieces", 170]] },
    ],
  },
  {
    category: "Bakes and desserts",
    dishes: [
      { name: "Butter Croissant", description: "Flaky, buttery and baked every morning.", mark: "veg", sizes: [["Piece", 110]] },
      { name: "Chocolate Brownie", description: "Warm, fudgy brownie with chocolate sauce.", mark: "egg", sizes: [["Piece", 120]] },
      { name: "Blueberry Muffin", description: "Soft muffin with blueberries.", mark: "egg", sizes: [["Piece", 100]] },
      { name: "New York Cheesecake", description: "Creamy baked cheesecake on a biscuit base.", mark: "egg", sizes: [["Slice", 190]] },
    ],
  },
];

const paise = (rupees: number) => Math.round(rupees * 100);

function generatePassword(): string {
  const part = () => randomBytes(3).toString("hex");
  return `Cafe-${part()}-${part()}-${part()}`;
}

function saveToLocalEnv(entries: Record<string, string>): void {
  const file = ".env.local";
  const existing = existsSync(file) ? readFileSync(file, "utf8") : "";
  const prefix = existing && !existing.endsWith("\n") ? "\n" : "";
  const lines = Object.entries(entries)
    .filter(([name]) => !new RegExp(`^${name}=`, "m").test(existing))
    .map(([name, value]) => `${name}=${value}`);
  if (lines.length > 0) appendFileSync(file, `${prefix}${lines.join("\n")}\n`);
}

let step = "start";
try {
  const existingUser = await findUserByEmail(OWNER_EMAIL);
  const generated = !process.env.DEMO_CAFE_PASSWORD;
  const password = process.env.DEMO_CAFE_PASSWORD ?? generatePassword();

  let ownerId: string;
  let organizationId: string;
  let branchId: string;
  if (existingUser) {
    // Only an unfinished run of this script is picked up again: the café exists but has no menu yet.
    const mine = (await listMyOrganizations(existingUser.id)).find((o) => o.name === CAFE_NAME && o.isOwner);
    if (!mine) {
      console.log(`${OWNER_EMAIL} already has an account. Nothing was changed.`);
      process.exit(0);
    }
    ownerId = existingUser.id;
    organizationId = mine.organizationId;
    const first = (await listBranchesInScope({ orgId: organizationId, userId: ownerId, branchIds: "*" }))[0];
    if (!first) throw new Error("The café has no outlet");
    branchId = first.id;
    const before = (await loadTenantContext({ userId: ownerId, orgId: organizationId })) as TenantContext;
    if ((await getBuilderMenu(before)).categories.length > 0) {
      console.log(`${CAFE_NAME} is already set up. Nothing was changed.`);
      process.exit(0);
    }
    console.log("Finishing an unfinished run, with a new password for the owner.");
    if (generated) saveToLocalEnv({ DEMO_CAFE_EMAIL: OWNER_EMAIL, DEMO_CAFE_PASSWORD: password });
    step = "owner password";
    const hash = await (await getAuth().$context).password.hash(password);
    await withTransaction((tx) => tx.update(accounts).set({ password: hash }).where(eq(accounts.userId, ownerId)));
  } else {
    // Saved before anything is created, so a run that stops half way never loses the password.
    if (generated) saveToLocalEnv({ DEMO_CAFE_EMAIL: OWNER_EMAIL, DEMO_CAFE_PASSWORD: password });
    step = "owner account";
    ownerId = (await createVerifiedAccount({ name: OWNER_NAME, email: OWNER_EMAIL, password })).id;
    step = "restaurant";
    const created = await createOrganization(ownerId, { name: CAFE_NAME, outletName: CAFE_NAME });
    organizationId = created.organizationId;
    branchId = created.branchId;
  }
  const ctx = (await loadTenantContext({ userId: ownerId, orgId: organizationId })) as TenantContext;

  step = "restaurant profile";
  await saveProfile(ctx, {
    name: CAFE_NAME,
    venueType: "cafe",
    outletBand: "one",
    prepStyle: "one_kitchen",
    serviceStyle: "table",
    teamSize: "small",
    menuStart: "add_myself",
  });

  step = "tax rate";
  const rates = await listTaxRates(ctx);
  if (!rates.history.some((r) => r.name === GST)) await addTaxRate(ctx, { name: GST, ratePercent: 5 });
  step = "tables";
  if ((await listTables(ctx, branchId)).length === 0) {
    await bulkCreateTables(ctx, branchId, { prefix: "Table ", from: 1, to: 8, seats: 4 });
  }

  step = "menu";
  const groups = {
    milk: await createGroup(ctx, {
      name: "Milk",
      minSelect: 0,
      maxSelect: 1,
      modifiers: [
        { name: "Oat milk", priceDeltaPaise: paise(40), available: true },
        { name: "Almond milk", priceDeltaPaise: paise(50), available: true },
        { name: "Soy milk", priceDeltaPaise: paise(40), available: true },
      ],
    }),
    coffee: await createGroup(ctx, {
      name: "Extras",
      minSelect: 0,
      maxSelect: null,
      modifiers: [
        { name: "Extra shot", priceDeltaPaise: paise(40), available: true },
        { name: "Whipped cream", priceDeltaPaise: paise(30), available: true },
      ],
    }),
    syrup: await createGroup(ctx, {
      name: "Syrup",
      minSelect: 0,
      maxSelect: 1,
      modifiers: [
        { name: "Vanilla", priceDeltaPaise: paise(30), available: true },
        { name: "Caramel", priceDeltaPaise: paise(30), available: true },
        { name: "Hazelnut", priceDeltaPaise: paise(30), available: true },
      ],
    }),
  };

  let dishCount = 0;
  for (const { category, dishes } of MENU) {
    const cat = await createCategory(ctx, { name: category });
    for (const dish of dishes) {
      const item = await createItem(ctx, {
        categoryId: cat.id,
        name: dish.name,
        description: dish.description,
        dietaryMark: dish.mark,
        taxRateName: GST,
        variants: dish.sizes.map(([name, rupees]) => ({ name, pricePaise: paise(rupees) })),
      });
      for (const extra of dish.extras ?? []) await attachGroup(ctx, item.id, groups[extra].id);
      await setItemStatus(ctx, item.id, "published");
      dishCount += 1;
    }
    await setCategoryStatus(ctx, cat.id, "published");
  }

  step = "public page";
  let handle: string | null = null;
  for (const candidate of HANDLES) {
    try {
      handle = (await setHandle(ctx, candidate)).handle;
      break;
    } catch {
      // Taken by someone else: try the next one.
    }
  }

  await savePublicPageSettings(ctx, {
    published: true,
    tagline: "Coffee, chai and a quiet corner.",
    about: "A small café serving freshly brewed coffee, chai, sandwiches and bakes. Scan the code on your table to order.",
    cuisine: ["Coffee", "Tea", "Bakes"],
    themePreset: "minimal",
    accent: "saffron",
    socialLinks: {},
    showContact: false,
  });

  step = "setup steps";
  for (const id of ["about", "outlet", "kitchen", "tables", "taxes", "menu", "team"]) {
    await completeStep(ctx, id, "done");
  }

  console.log(`created ${CAFE_NAME}: ${dishCount} dishes, 8 tables${handle ? `, page address /${handle}` : ""}`);
  console.log(`owner email:    ${OWNER_EMAIL}`);
  console.log(`owner password: ${password}`);
  console.log("sign in at /sign-in with that email and password.");
  process.exit(0);
} catch (error) {
  const e = error as { message?: string };
  console.error(`stopped at: ${step}. Run pnpm db:migrate first if the database is behind the code.`);
  console.error(`error: ${String(e.message ?? error).slice(0, 300)}`);
  const cause = (error as { cause?: { message?: string } }).cause;
  if (cause?.message) console.error(`cause: ${String(cause.message).slice(0, 300)}`);
  process.exit(1);
}
