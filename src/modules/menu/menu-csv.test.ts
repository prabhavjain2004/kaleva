import { describe, expect, it } from "vitest";
import { CsvError, guardCell, parseCsv, toCsv, unguardCell } from "./csv";
import { formatExtras, parseExtras, parseMenuCsv, templateCsv } from "./menu-csv";

const lookups = { taxRateNames: ["GST 5%", "GST 18%"], stationKeys: ["kitchen", "bar"] };
const HEADER =
  "category,subcategory,item,description,dietary_mark,variant,price,tax_rate,kitchen_counter,extras,image";

describe("parseCsv", () => {
  it("reads quoted fields, doubled quotes, commas and line breaks inside quotes", () => {
    const rows = parseCsv('a,b,c\r\n"x, y","say ""hi""","line1\nline2"\r\n');
    expect(rows).toEqual([
      ["a", "b", "c"],
      ["x, y", 'say "hi"', "line1\nline2"],
    ]);
  });
  it("accepts a byte-order mark, LF, CR and a missing final newline, and skips empty lines", () => {
    expect(parseCsv("﻿a,b\n\nc,d")).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
    expect(parseCsv("a,b\rc,d\r")).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
    expect(parseCsv("")).toEqual([]);
  });
  it("keeps empty fields", () => {
    expect(parseCsv("a,,c\n,,\n")).toEqual([
      ["a", "", "c"],
      ["", "", ""],
    ]);
  });
  it("rejects an unclosed quote and too many rows", () => {
    expect(() => parseCsv('a,"b\nc')).toThrow(CsvError);
    expect(() => parseCsv("a\n".repeat(20), 5)).toThrow(/more than 5 rows/);
  });
  it("round-trips through toCsv", () => {
    const rows = [
      ["a", 'b "q"', "c,d", "e\nf"],
      ["", "x", "", "y"],
    ];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });
});

describe("spreadsheet formula protection", () => {
  it("prefixes cells that a spreadsheet would run, and removes the prefix again", () => {
    for (const v of ["=1+1", "+44", "-5", "@SUM(A1)"]) {
      expect(guardCell(v)).toBe(`'${v}`);
      expect(unguardCell(guardCell(v))).toBe(v);
    }
    expect(guardCell("Paneer")).toBe("Paneer");
    expect(unguardCell("'quoted")).toBe("'quoted");
  });
});

describe("extras column", () => {
  it("parses groups, limits and prices", () => {
    const { groups, problems } = parseExtras(
      "Dips [0-2]: Mint +10 | Garlic +20.50; Spice [1-1]: Mild | Hot",
    );
    expect(problems).toEqual([]);
    expect(groups).toEqual([
      {
        name: "Dips",
        minSelect: 0,
        maxSelect: 2,
        choices: [
          { name: "Mint", priceDeltaPaise: 1000 },
          { name: "Garlic", priceDeltaPaise: 2050 },
        ],
      },
      {
        name: "Spice",
        minSelect: 1,
        maxSelect: 1,
        choices: [
          { name: "Mild", priceDeltaPaise: 0 },
          { name: "Hot", priceDeltaPaise: 0 },
        ],
      },
    ]);
  });
  it("allows no limit and no brackets", () => {
    expect(parseExtras("Toppings [1-]: a | b").groups[0]).toMatchObject({
      minSelect: 1,
      maxSelect: null,
    });
    expect(parseExtras("Toppings: a | b").groups[0]).toMatchObject({
      minSelect: 0,
      maxSelect: null,
    });
  });
  it("reports what is wrong in plain words", () => {
    expect(parseExtras("no colon here").problems[0]).toMatch(/needs a name and choices/);
    expect(parseExtras("A [3-2]: x | y").problems[0]).toMatch(/most cannot be less than the least/);
    expect(parseExtras("A [3-]: x | y").problems[0]).toMatch(/more than you offer/);
    expect(parseExtras("A: x +abc").problems[0]).toMatch(/not a valid amount/);
    expect(parseExtras("A:").problems[0]).toMatch(/at least one choice/);
  });
  it("formats groups back into the same text", () => {
    const text = "Dips [0-2]: Mint +10 | Garlic +20.50; Spice [1-1]: Mild | Hot";
    const { groups } = parseExtras(text);
    const back = formatExtras(
      groups.map((g) => ({
        name: g.name,
        minSelect: g.minSelect,
        maxSelect: g.maxSelect,
        modifiers: g.choices,
      })),
    );
    expect(back).toBe(text);
    expect(parseExtras(back).groups).toEqual(groups);
  });
});

describe("parseMenuCsv (Tech_3.5.1)", () => {
  it("reads the downloadable template without problems", () => {
    const r = parseMenuCsv(templateCsv(), lookups);
    expect(r.errors).toEqual([]);
    expect(
      r.items.map((i) => [
        i.category,
        i.subcategory,
        i.name,
        i.variants.map((v) => [v.name, v.pricePaise]),
      ]),
    ).toEqual([
      [
        "Starters",
        "Tandoor",
        "Paneer Tikka",
        [
          ["Half", 18000],
          ["Full", 32000],
        ],
      ],
      ["Mains", null, "Dal Makhani", [["Regular", 26000]]],
      ["Mains", null, "Butter Chicken", [["Regular", 38050]]],
    ]);
    const tikka = r.items[0]!;
    expect(tikka).toMatchObject({
      dietaryMark: "veg",
      taxRateName: "GST 5%",
      stationKey: "kitchen",
    });
    expect(tikka.extras[0]?.name).toBe("Dips");
    expect(r.items[2]?.dietaryMark).toBe("non_veg");
  });

  it("reports problems by spreadsheet row, and stops nothing it can still read", () => {
    const r = parseMenuCsv(
      [
        HEADER,
        "Starters,,Paneer Tikka,,veg,Half,180,GST 5%,kitchen,,",
        "Starters,,Soup,,veg,,,GST 5%,kitchen,,",
        "Starters,,Pakora,,tasty,Regular,90,GST 5%,kitchen,,",
        "Starters,,Chaat,,veg,Regular,abc,GST 5%,kitchen,,",
        ",,Nameless category,,veg,Regular,50,GST 5%,kitchen,,",
        "Starters,,Wine,,veg,Regular,500,GST 99%,cellar,,",
      ].join("\n"),
      lookups,
    );
    const at = (row: number) =>
      r.errors.filter((e) => e.row === row).map((e) => `${e.column}: ${e.message}`);
    expect(at(2)).toEqual([]);
    expect(at(3)).toEqual(["price: price is missing."]);
    expect(at(4)[0]).toMatch(/"tasty" is not veg, non-veg or egg/);
    expect(at(5)[0]).toMatch(/"abc" is not a valid price/);
    expect(at(6)).toEqual(["category: category is missing."]);
    expect(at(7).join(" ")).toMatch(/GST 99%.*not set up/);
    expect(at(7).join(" ")).toMatch(/cellar.*does not exist/);
  });

  it("merges rows of one dish and flags conflicts and repeated sizes", () => {
    const r = parseMenuCsv(
      [
        HEADER,
        "Mains,,Thali,Full meal,veg,Small,150,GST 5%,,,",
        "Mains,,Thali,,veg,Large,220,,,,",
        "Mains,,Thali,,egg,Jumbo,300,,,,",
        "Mains,,Thali,,,Large,250,,,,",
      ].join("\n"),
      lookups,
    );
    expect(r.errors.map((e) => `${e.row}: ${e.message}`)).toEqual([
      "4: Thali has two different marks. Use one for all its rows.",
      '5: Thali has the size "Large" twice.',
    ]);
    expect(r.items[0]).toMatchObject({ description: "Full meal", row: 2 });
  });

  it("asks for a dietary mark and a tax rate when it cannot decide", () => {
    const r = parseMenuCsv([HEADER, "Mains,,Dal,,,Regular,100,,,,"].join("\n"), lookups);
    expect(r.errors.map((e) => e.message)).toEqual([
      "Dal: dietary mark is missing (veg, non-veg or egg).",
      "Dal: tax rate is missing.",
    ]);
    // A restaurant with one tax rate gets it by default.
    const one = parseMenuCsv([HEADER, "Mains,,Dal,,veg,Regular,100,,,,"].join("\n"), {
      taxRateNames: ["GST 5%"],
      stationKeys: ["kitchen"],
    });
    expect(one.errors).toEqual([]);
    expect(one.items[0]?.taxRateName).toBe("GST 5%");
  });

  it("accepts spreadsheet header variations and warns about unknown columns", () => {
    const r = parseMenuCsv(
      [
        "Category,Name,Veg / Non-veg,Size,Price,Counter,Notes",
        "Mains,Dal,Veg,Regular,100,bar,hello",
      ].join("\n"),
      { taxRateNames: ["GST 5%"], stationKeys: ["kitchen", "bar"] },
    );
    expect(r.errors).toEqual([]);
    expect(r.items[0]).toMatchObject({ name: "Dal", dietaryMark: "veg", stationKey: "bar" });
    expect(r.warnings.map((w) => w.message)).toEqual([
      'The column "Notes" is not used and was skipped.',
    ]);
  });

  it("fails clearly for a missing column, an empty file or a file with no dishes", () => {
    expect(parseMenuCsv("category,item\nMains,Dal", lookups).errors[0]?.message).toMatch(
      /"price" is missing/,
    );
    expect(parseMenuCsv("", lookups).errors[0]?.message).toMatch(/empty/);
    expect(parseMenuCsv(HEADER, lookups).errors[0]?.message).toMatch(/no dishes/);
  });

  it("removes the protective apostrophe an export adds", () => {
    const r = parseMenuCsv(
      [HEADER, "Mains,,Dal,'-leading dash,veg,Regular,100,GST 5%,kitchen,,"].join("\n"),
      lookups,
    );
    expect(r.items[0]?.description).toBe("-leading dash");
  });

  it("warns that pictures are not fetched from the web", () => {
    const r = parseMenuCsv(
      [HEADER, "Mains,,Dal,,veg,Regular,100,GST 5%,kitchen,,https://example.com/a.jpg"].join("\n"),
      lookups,
    );
    expect(r.errors).toEqual([]);
    expect(r.warnings[0]?.message).toMatch(/not fetched from web addresses/);
  });

  it("rejects names that would break the extras format", () => {
    const r = parseMenuCsv(
      [HEADER, "Mains,,Dal,,veg,Regular,100,GST 5%,kitchen,Odd: x; y | z,"].join("\n"),
      lookups,
    );
    expect(r.errors.length).toBeGreaterThan(0);
  });
});
