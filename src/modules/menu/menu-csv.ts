import { formatInr, parseRupees } from "@/lib/money";
import { CsvError, parseCsv, toCsv, unguardCell } from "./csv";
import { NO_TAX_RATE } from "./tax-names";
import { MAX_MODIFIERS_PER_GROUP, MAX_PRICE_PAISE, MAX_VARIANTS } from "./input";

/**
 * The menu file format (Tech_3.5.1). One row per size. Rows of the same dish (same category and name) form one
 * dish; its details are read from the first row that fills them in. The check step shows every problem by
 * row number as a spreadsheet shows it (the header is row 1) and nothing is imported while one remains.
 */
export const CSV_COLUMNS = [
  "category",
  "subcategory",
  "item",
  "description",
  "dietary_mark",
  "variant",
  "price",
  "tax_rate",
  "kitchen_counter",
  "extras",
  "image",
] as const;
export type CsvColumn = (typeof CSV_COLUMNS)[number];

const ALIASES: Record<string, CsvColumn> = {
  name: "item",
  dish: "item",
  size: "variant",
  portion: "variant",
  veg_non_veg: "dietary_mark",
  dietary: "dietary_mark",
  mark: "dietary_mark",
  tax: "tax_rate",
  tax_rate_name: "tax_rate",
  counter: "kitchen_counter",
  station: "kitchen_counter",
  station_key: "kitchen_counter",
  kitchen_counter_key: "kitchen_counter",
  modifiers: "extras",
  modifier_groups: "extras",
  image_url: "image",
  photo: "image",
};

export const MAX_IMPORT_ROWS = 2000;
export const MAX_IMPORT_BYTES = 1_000_000;

export type ImportProblem = { row: number; column?: string; message: string };

export type ImportChoice = { name: string; priceDeltaPaise: number };
export type ImportGroup = {
  name: string;
  minSelect: number;
  maxSelect: number | null;
  choices: ImportChoice[];
};

export type ImportItem = {
  /** First spreadsheet row of the dish. */
  row: number;
  category: string;
  subcategory: string | null;
  name: string;
  description: string | null;
  dietaryMark: "veg" | "non_veg" | "egg";
  taxRateName: string;
  stationKey: string;
  extras: ImportGroup[];
  variants: { row: number; name: string; pricePaise: number }[];
  imageUrl: string | null;
};

export type ParsedImport = {
  items: ImportItem[];
  errors: ImportProblem[];
  warnings: ImportProblem[];
  rowCount: number;
};

export type ImportLookups = {
  taxRateNames: readonly string[];
  stationKeys: readonly string[];
};

const norm = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
const clean = (s: string | undefined) => unguardCell((s ?? "").trim());

function markFrom(value: string): "veg" | "non_veg" | "egg" | null {
  switch (norm(value)) {
    case "veg":
    case "vegetarian":
    case "v":
      return "veg";
    case "non_veg":
    case "nonveg":
    case "non_vegetarian":
    case "nv":
      return "non_veg";
    case "egg":
    case "eggetarian":
    case "e":
      return "egg";
    default:
      return null;
  }
}

/**
 * Extras are written in one cell: `Dips [0-2]: Mint +10 | Garlic +20; Spice [1-1]: Mild | Hot`.
 * A group is `Name [least-most]: choice | choice`; leave `most` empty for no limit (`[0-]`), or omit the brackets
 * for an optional group with no limit. A choice is `Name` or `Name +price` in rupees.
 */
export function parseExtras(cell: string): { groups: ImportGroup[]; problems: string[] } {
  const groups: ImportGroup[] = [];
  const problems: string[] = [];
  for (const part of cell
    .split(";")
    .map((p) => p.trim())
    .filter(Boolean)) {
    const colon = part.indexOf(":");
    if (colon < 1) {
      problems.push(
        `"${part.slice(0, 30)}" needs a name and choices, like Dips [0-2]: Mint +10 | Garlic +20.`,
      );
      continue;
    }
    const header = part.slice(0, colon).trim();
    const body = part.slice(colon + 1);
    const m = /^(.*?)\s*(?:\[\s*(\d*)\s*-\s*(\d*)\s*\])?$/.exec(header);
    const name = (m?.[1] ?? header).trim();
    if (!name) {
      problems.push("A group of extras needs a name.");
      continue;
    }
    const minSelect = m?.[2] ? Number(m[2]) : 0;
    const maxSelect = m?.[3] ? Number(m[3]) : null;
    if (maxSelect !== null && (maxSelect < 1 || maxSelect < minSelect)) {
      problems.push(`${name}: the most cannot be less than the least.`);
      continue;
    }
    const choices: ImportChoice[] = [];
    for (const raw of body
      .split("|")
      .map((c) => c.trim())
      .filter(Boolean)) {
      const pm = /^(.*?)\s*\+\s*(\S+)$/.exec(raw);
      const label = (pm?.[1] ?? raw).trim();
      const price = pm ? parseRupees(pm[2] as string) : 0;
      if (!label) {
        problems.push(`${name}: a choice needs a name.`);
        continue;
      }
      if (price === null || price > MAX_PRICE_PAISE) {
        problems.push(`${name}: the price of ${label} is not a valid amount.`);
        continue;
      }
      choices.push({ name: label, priceDeltaPaise: price });
    }
    if (choices.length === 0) {
      problems.push(`${name}: add at least one choice.`);
      continue;
    }
    if (choices.length > MAX_MODIFIERS_PER_GROUP) {
      problems.push(`${name}: a group can have up to ${MAX_MODIFIERS_PER_GROUP} choices.`);
      continue;
    }
    if (minSelect > choices.length) {
      problems.push(`${name}: you ask customers to choose more than you offer.`);
      continue;
    }
    groups.push({ name, minSelect, maxSelect, choices });
  }
  return { groups, problems };
}

export function formatExtras(
  groups: readonly {
    name: string;
    minSelect: number;
    maxSelect: number | null;
    modifiers: readonly { name: string; priceDeltaPaise: number }[];
  }[],
): string {
  return groups
    .map((g) => {
      const rule = `[${g.minSelect}-${g.maxSelect ?? ""}]`;
      const choices = g.modifiers
        .map((m) =>
          m.priceDeltaPaise > 0
            ? `${m.name} +${formatInr(m.priceDeltaPaise, { symbol: false, trimZeroDecimals: true })}`
            : m.name,
        )
        .join(" | ");
      return `${g.name} ${rule}: ${choices}`;
    })
    .join("; ");
}

const RESERVED_IN_NAMES = /[;|:[\]]/;

/** An item being assembled from its rows. `markSet` records that the file gave a dietary mark. */
type Draft = ImportItem & { markSet: boolean };

export function parseMenuCsv(text: string, lookups: ImportLookups): ParsedImport {
  const result: ParsedImport = { items: [], errors: [], warnings: [], rowCount: 0 };
  if (text.length > MAX_IMPORT_BYTES) {
    result.errors.push({ row: 1, message: "This file is too large. Keep it under 1 MB." });
    return result;
  }
  let table: string[][];
  try {
    table = parseCsv(text, MAX_IMPORT_ROWS);
  } catch (error) {
    result.errors.push({
      row: 1,
      message: error instanceof CsvError ? error.message : "We could not read this file.",
    });
    return result;
  }
  const header = table[0];
  if (!header) {
    result.errors.push({
      row: 1,
      message: "The file is empty. Download the template to see the columns.",
    });
    return result;
  }
  const index = new Map<CsvColumn, number>();
  header.forEach((h, i) => {
    const key = norm(h);
    const column = (CSV_COLUMNS as readonly string[]).includes(key)
      ? (key as CsvColumn)
      : ALIASES[key];
    if (column && !index.has(column)) index.set(column, i);
    else if (key)
      result.warnings.push({
        row: 1,
        column: h.trim(),
        message: `The column "${h.trim()}" is not used and was skipped.`,
      });
  });
  for (const required of ["category", "item", "price"] as const) {
    if (!index.has(required)) {
      result.errors.push({
        row: 1,
        column: required,
        message: `The column "${required}" is missing. Download the template to see the columns.`,
      });
    }
  }
  if (result.errors.length > 0) return result;
  const dataRows = table.slice(1);
  result.rowCount = dataRows.length;
  if (dataRows.length === 0) {
    result.errors.push({ row: 2, message: "The file has no dishes yet." });
    return result;
  }
  const cell = (row: string[], column: CsvColumn) => clean(row[index.get(column) ?? -1]);

  // With no rates of its own a restaurant charges no tax; with exactly one rate that rate is the default.
  const ownRates = lookups.taxRateNames.filter((n) => n !== NO_TAX_RATE);
  const defaultTax =
    ownRates.length === 0 ? NO_TAX_RATE : ownRates.length === 1 ? (ownRates[0] as string) : null;
  const byKey = new Map<string, Draft>();
  const seenVariants = new Map<string, Set<string>>();

  dataRows.forEach((row, i) => {
    const rowNo = i + 2;
    const problem = (column: CsvColumn, message: string) =>
      result.errors.push({ row: rowNo, column, message });
    if (row.every((c) => c.trim() === "")) return;

    const category = cell(row, "category");
    const subcategory = cell(row, "subcategory") || null;
    const name = cell(row, "item");
    if (!category) return problem("category", "category is missing.");
    if (!name) return problem("item", "item name is missing.");
    if (category.length > 80 || (subcategory?.length ?? 0) > 80)
      problem("category", "keep category names to 80 characters.");
    if (name.length > 120) problem("item", "keep the item name to 120 characters.");

    const key = [category, subcategory ?? "", name].map((s) => s.toLowerCase()).join("\u0000");
    let item = byKey.get(key);
    if (!item) {
      item = {
        markSet: false,
        row: rowNo,
        category,
        subcategory,
        name,
        description: null,
        dietaryMark: "veg",
        taxRateName: "",
        stationKey: "",
        extras: [],
        variants: [],
        imageUrl: null,
      };
      byKey.set(key, item);
      seenVariants.set(key, new Set());
    }

    const description = cell(row, "description");
    if (description) {
      if (description.length > 500)
        problem("description", "keep the description to 500 characters.");
      else if (!item.description) item.description = description;
    }

    const markCell = cell(row, "dietary_mark");
    if (markCell) {
      const mark = markFrom(markCell);
      if (!mark) problem("dietary_mark", `"${markCell}" is not veg, non-veg or egg.`);
      else if (item.markSet && item.dietaryMark !== mark) {
        problem("dietary_mark", `${name} has two different marks. Use one for all its rows.`);
      } else {
        item.dietaryMark = mark;
        item.markSet = true;
      }
    }

    const tax = cell(row, "tax_rate");
    if (tax) {
      const match = lookups.taxRateNames.find((n) => n.toLowerCase() === tax.toLowerCase());
      if (!match)
        problem(
          "tax_rate",
          `the tax rate "${tax}" is not set up. Add it under Billing and tax first.`,
        );
      else item.taxRateName = match;
    }

    const counter = cell(row, "kitchen_counter");
    if (counter) {
      const keyName = counter.toLowerCase();
      const match = lookups.stationKeys.find((k) => k === keyName);
      if (!match) problem("kitchen_counter", `the kitchen counter "${counter}" does not exist.`);
      else item.stationKey = match;
    }

    const extrasCell = cell(row, "extras");
    if (extrasCell) {
      const { groups, problems } = parseExtras(extrasCell);
      for (const p of problems) problem("extras", p);
      if (groups.length > 0 && item.extras.length === 0) item.extras = groups;
    }

    const image = cell(row, "image");
    if (image && !item.imageUrl) item.imageUrl = image;

    const variantName = cell(row, "variant") || "Regular";
    if (variantName.length > 60) problem("variant", "keep the size name to 60 characters.");
    const priceCell = cell(row, "price");
    let price: number | null = null;
    if (!priceCell) problem("price", "price is missing.");
    else {
      price = parseRupees(priceCell);
      if (price === null)
        problem("price", `"${priceCell}" is not a valid price. Use rupees, like 180 or 180.50.`);
      else if (price > MAX_PRICE_PAISE) problem("price", "that price is too high.");
    }
    const seen = seenVariants.get(key) as Set<string>;
    if (seen.has(variantName.toLowerCase()))
      problem("variant", `${name} has the size "${variantName}" twice.`);
    seen.add(variantName.toLowerCase());
    if (price !== null) item.variants.push({ row: rowNo, name: variantName, pricePaise: price });
  });

  // Dish-level checks, reported on the dish's first row.
  for (const item of byKey.values()) {
    const at = (column: CsvColumn, message: string) =>
      result.errors.push({ row: item.row, column, message });
    if (!item.markSet)
      at("dietary_mark", `${item.name}: dietary mark is missing (veg, non-veg or egg).`);
    if (!item.taxRateName) {
      if (defaultTax) item.taxRateName = defaultTax;
      else at("tax_rate", `${item.name}: tax rate is missing.`);
    }
    if (!item.stationKey)
      item.stationKey = lookups.stationKeys.includes("kitchen")
        ? "kitchen"
        : (lookups.stationKeys[0] ?? "kitchen");
    if (item.variants.length > MAX_VARIANTS)
      at("variant", `${item.name}: a dish can have up to ${MAX_VARIANTS} sizes.`);
    for (const g of [item.category, item.subcategory ?? ""]) {
      if (RESERVED_IN_NAMES.test(g) && g)
        at("category", `${g}: avoid ; | : [ ] in category names.`);
    }
    for (const g of item.extras) {
      if (RESERVED_IN_NAMES.test(g.name) || g.choices.some((c) => RESERVED_IN_NAMES.test(c.name))) {
        at("extras", `${g.name}: avoid ; | : [ ] in names of extras.`);
      }
    }
    if (item.imageUrl) {
      result.warnings.push({
        row: item.row,
        column: "image",
        message: `Pictures are not fetched from web addresses. Add the photo for ${item.name} in the menu builder.`,
      });
    }
  }
  result.items = [...byKey.values()]
    .filter((it) => it.variants.length > 0)
    .map(({ markSet: _markSet, ...item }) => item);
  return result;
}

export function templateCsv(): string {
  return toCsv([
    [...CSV_COLUMNS],
    [
      "Starters",
      "Tandoor",
      "Paneer Tikka",
      "Smoky cottage cheese",
      "veg",
      "Half",
      "180",
      "GST 5%",
      "kitchen",
      "Dips [0-2]: Mint chutney +10 | Garlic dip +20",
      "",
    ],
    ["Starters", "Tandoor", "Paneer Tikka", "", "", "Full", "320", "", "", "", ""],
    [
      "Mains",
      "",
      "Dal Makhani",
      "Slow cooked black lentils",
      "veg",
      "",
      "260",
      "GST 5%",
      "kitchen",
      "Spice level [1-1]: Mild | Medium | Hot",
      "",
    ],
    [
      "Mains",
      "",
      "Butter Chicken",
      "",
      "non-veg",
      "Regular",
      "380.50",
      "GST 5%",
      "kitchen",
      "",
      "",
    ],
  ]);
}
