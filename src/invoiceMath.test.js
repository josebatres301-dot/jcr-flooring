import { resolveRows, resolveItem, resolveAll, invoiceTotal, deriveSideLabels } from "./invoiceMath";

// The live presets as of Dec 2026 (Settings → Line Item Presets).
const PRESETS = [
  { desc: "LVP Install — Slab",     item: "LVP Install / Slab",     inputType: "quantity", unit: "SF",  price: 1.15, descTemplate: "{qty} SQ FT @ {price}/SF", multiplyByUnits: true },
  { desc: "LVP Install — Subfloor", item: "LVP Install / Subfloor", inputType: "quantity", unit: "SF",  price: 1.65, descTemplate: "{qty} SQ FT @ {price}/SF", multiplyByUnits: true },
  { desc: "Tile — Kitchen",         item: "Tile", inputType: "quantity", unit: "SF",  price: 10,  descTemplate: "{qty} SQFT Kitchen",     multiplyByUnits: true },
  { desc: "Tile — Backsplash Small",item: "Tile", inputType: "quantity", unit: "job", price: 50,  descTemplate: "{qty} Small Backsplash", multiplyByUnits: true },
  { desc: "Tile — Backsplash Large",item: "Tile", inputType: "quantity", unit: "job", price: 100, descTemplate: "{qty} Large Backsplash", multiplyByUnits: true },
  { desc: "Tile Over Shower",       item: "Tile", inputType: "quantity", unit: "job", price: 175, descTemplate: "Tile over {qty} shower{s}", multiplyByUnits: true },
  { desc: "Tile Over 2 Showers",    item: "Tile", inputType: "fixed",    unit: "job", price: 350, descTemplate: "Tile over 2 showers",   multiplyByUnits: true },
  { desc: "Trip Fee",               item: "Other", inputType: "fixed",   unit: "job", price: 100, descTemplate: "Trip Fee",              multiplyByUnits: false },
  { desc: "Material Cost",          item: "Materials", inputType: "manual_price", unit: "job", price: 0, descTemplate: "Materials",     multiplyByUnits: false },
];

// ── The resolver exactly as it was in App.js before this change ──────────────
const legacyResolve = (i, presets, mult) => {
  const preset = presets.find(p => p.desc === i.desc) || {};
  const inputType = i.inputType || (i.flat != null ? (i.flat ? "fixed" : "quantity") : (preset.inputType || "quantity"));
  const multiplyByUnits = i.forceQty1 ? false : (i.multiplyByUnits ?? preset.multiplyByUnits ?? true);
  const effectivePrice = parseFloat(i.price ?? preset.price ?? 0);
  const baseQty = parseFloat(i.qty || 0);
  const effectiveMult = multiplyByUnits ? mult : 1;
  let displayQty, unitPrice, amount, detail;
  if (inputType === "quantity") {
    displayQty = effectiveMult; unitPrice = baseQty * effectivePrice;
    amount = Math.round(baseQty * effectivePrice * effectiveMult);
    const tmpl = i.descTemplate || preset.descTemplate || "";
    detail = tmpl.replace("{qty}", baseQty).replace("{price}", "$" + effectivePrice);
  } else if (inputType === "fixed") {
    displayQty = effectiveMult; unitPrice = effectivePrice;
    amount = Math.round(effectivePrice * effectiveMult);
    detail = i.descTemplate || preset.descTemplate || i.desc || "";
  } else if (inputType === "manual_price") {
    displayQty = 1; unitPrice = effectivePrice; amount = Math.round(effectivePrice);
    detail = i.descTemplate || preset.descTemplate || i.desc || "";
  } else { displayQty = 1; unitPrice = 0; amount = 0; detail = i.desc || ""; }
  if (i.isCustom) detail = i.desc || "";
  const itemLabel = i.isCustom ? "Other" : (preset.item || i.item || i.desc);
  return { ...i, displayQty, unitPrice, amount, detail, itemLabel, inputType };
};
const legacyAll = (items, presets, mult) =>
  items.filter(i => i.desc).map(i => legacyResolve(i, presets, mult))
    .filter(r => r.inputType !== "quantity" || parseFloat(r.qty || 0) > 0 || r.isCustom);

const line = (desc, qty, extra = {}) => ({ id: desc + qty, desc, qty: String(qty), ...extra });

describe("existing invoices come out exactly the same", () => {
  test("every old-style item, duplex and house, matches the old math field for field", () => {
    const items = [];
    // "Tile Over Shower" uses the new {s} plural token, which old invoices never had.
    for (const p of PRESETS.filter(p => !p.descTemplate.includes("{s}"))) {
      for (const qty of ["", "0", "1", "4", "15", "550", "1250.5"]) {
        for (const flags of [{}, { forceQty1: true }, { multiplyByUnits: false }, { price: "2.25", priceOverridden: true }, { price: p.price }]) {
          items.push({ id: `${p.desc}-${qty}-${JSON.stringify(flags)}`, desc: p.desc, qty, ...flags });
        }
      }
    }
    // custom items + plan-style items (no template of their own) + unknown preset
    items.push({ id: "c1", isCustom: true, desc: "Outlet repair", unit: "job", qty: "1", price: "85", inputType: "quantity", multiplyByUnits: false });
    items.push({ id: "c2", isCustom: true, desc: "Extra demo", unit: "hr", qty: "3", price: "40", inputType: "quantity", multiplyByUnits: true });
    items.push({ id: "c3", isCustom: true, desc: "", qty: "1", price: "0", inputType: "quantity" });
    items.push({ id: "p1", desc: "LVP Install — Slab", unit: "SF", qty: 1250, price: 1.15, inputType: "quantity" });
    items.push({ id: "x1", desc: "Renamed Preset", qty: 2, price: 30, inputType: "fixed" });
    for (const mult of [1, 2]) {
      expect(resolveAll(items, { presets: PRESETS, mult })).toEqual(legacyAll(items, PRESETS, mult));
    }
    expect(items.length).toBeGreaterThan(280);
  });

  test("BL2219 (2 Story Plan A duplex) still totals $3,615", () => {
    const rows = resolveAll([
      line("LVP Install — Slab", 550), line("LVP Install — Subfloor", 500),
      line("Tile — Kitchen", 15), line("Tile — Backsplash Small", 4),
    ], { presets: PRESETS, mult: 2 });
    expect(rows.map(r => [r.itemLabel, r.detail, r.displayQty, r.unitPrice, r.amount])).toEqual([
      ["LVP Install / Slab", "550 SQ FT @ $1.15/SF", 2, 632.5, 1265],
      ["LVP Install / Subfloor", "500 SQ FT @ $1.65/SF", 2, 825, 1650],
      ["Tile", "15 SQFT Kitchen", 2, 150, 300],
      ["Tile", "4 Small Backsplash", 2, 200, 400],
    ]);
    expect(invoiceTotal(rows)).toBe(3615);
  });

  test("MH1134 (Abbington duplex) still totals $3,675 and BL2217 (house) $1,845", () => {
    const abbington = [line("LVP Install — Slab", 1250), line("Tile — Kitchen", 25), line("Tile — Backsplash Small", 1), line("Tile — Backsplash Large", 1)];
    expect(invoiceTotal(resolveAll(abbington, { presets: PRESETS, mult: 2 }))).toBe(3675);
    const island = [line("LVP Install — Slab", 1300), line("Tile — Backsplash Small", 1), line("Tile — Backsplash Large", 1), line("Tile — Kitchen", 20)];
    expect(invoiceTotal(resolveAll(island, { presets: PRESETS, mult: 1 }))).toBe(1845);
  });
});

describe("a duplex whose two sides are different", () => {
  const sideLabels = ["Unit 100", "Unit 200"];
  const ctx = { presets: PRESETS, mult: 2, sideLabels };
  // Side A: two showers, two small backsplashes.
  // Side B: one shower, one small + one large backsplash. Flooring identical.
  const items = [
    line("LVP Install — Slab", 1250),
    line("Tile — Kitchen", 25),
    { id: "sh", desc: "Tile Over Shower", scope: "split", sideQty: { a: "2", b: "1" } },
    { id: "bs", desc: "Tile — Backsplash Small", scope: "split", sideQty: { a: "2", b: "1" } },
    { id: "bl", desc: "Tile — Backsplash Large", scope: "split", sideQty: { a: "", b: "1" } },
  ];

  test("prints one row per side where they differ, normal ×2 rows where they match", () => {
    const rows = resolveAll(items, ctx);
    expect(rows.map(r => [r.detail, r.displayQty, r.unitPrice, r.amount])).toEqual([
      ["1250 SQ FT @ $1.15/SF", 2, 1437.5, 2875],
      ["25 SQFT Kitchen", 2, 250, 500],
      ["Unit 100: Tile over 2 showers", 1, 350, 350],
      ["Unit 200: Tile over 1 shower", 1, 175, 175],
      ["Unit 100: 2 Small Backsplash", 1, 100, 100],
      ["Unit 200: 1 Small Backsplash", 1, 50, 50],
      ["Unit 200: 1 Large Backsplash", 1, 100, 100],
    ]);
    // 2875 + 500 + (3 showers × 175) + (3 small × 50) + (1 large × 100)
    expect(invoiceTotal(rows)).toBe(2875 + 500 + 525 + 150 + 100);
  });

  test("every row's amount equals qty × price, and the rows add up to the total", () => {
    const rows = resolveAll(items, ctx);
    rows.forEach(r => expect(r.amount).toBe(Math.round(r.displayQty * r.unitPrice)));
    expect(rows.reduce((s, r) => s + r.amount, 0)).toBe(4150);
  });

  test("entering the same number on both sides collapses back to a normal ×2 row", () => {
    const rows = resolveRows({ id: "x", desc: "Tile — Backsplash Small", scope: "split", sideQty: { a: "1", b: "1" } }, ctx);
    expect(rows).toHaveLength(1);
    expect([rows[0].detail, rows[0].displayQty, rows[0].amount]).toEqual(["1 Small Backsplash", 2, 100]);
  });

  test("a fixed-price item can be counted per side too", () => {
    const rows = resolveRows({ id: "f", desc: "Tile Over 2 Showers", scope: "split", sideQty: { a: "1", b: "0" } }, ctx);
    expect(rows.map(r => [r.detail, r.displayQty, r.unitPrice, r.amount])).toEqual([["Unit 100: Tile over 2 showers", 1, 350, 350]]);
    const each = resolveRows({ id: "g", desc: "Trip Fee", count: "3" }, ctx);
    expect([each[0].displayQty, each[0].amount]).toEqual([3, 300]);
  });

  test("duplicating the sent invoice rebuilds the same rows and total (no doubling)", () => {
    const rows = resolveAll(items, ctx);
    const again = resolveAll(rows.map(r => ({ ...r, id: Math.random() })), ctx);
    expect(again.map(r => [r.detail, r.displayQty, r.unitPrice, r.amount]))
      .toEqual(rows.map(r => [r.detail, r.displayQty, r.unitPrice, r.amount]));
    expect(invoiceTotal(again)).toBe(invoiceTotal(rows));
  });

  test("the line item card shows the combined amount for a split line", () => {
    expect(resolveItem(items[2], ctx).amount).toBe(525);
    expect(resolveItem({ id: "e", desc: "Tile Over Shower", scope: "split", sideQty: {} }, ctx).amount).toBe(0);
  });

  test("switching the job to a house ignores sides instead of breaking", () => {
    const rows = resolveRows({ id: "h", desc: "Tile Over Shower", scope: "split", qty: "2", sideQty: { a: "2", b: "1" } }, { presets: PRESETS, mult: 1 });
    expect([rows[0].detail, rows[0].displayQty, rows[0].amount]).toEqual(["Tile over 2 showers", 1, 350]);
  });

  test("a custom line prints under its category instead of a blanket Other", () => {
    const custom = { id: "cu", isCustom: true, desc: "Tile over 1 shower", unit: "job", price: "175", inputType: "quantity", categoryId: "cat_tile", scope: "split", sideQty: { a: "0", b: "1" } };
    const cats = [{ id: "cat_tile", name: "Tile" }, { id: "cat_other", name: "Other" }];
    const rows = resolveRows(custom, { ...ctx, categories: cats });
    expect(rows.map(r => [r.itemLabel, r.detail, r.displayQty, r.amount])).toEqual([["Tile", "Unit 200: Tile over 1 shower", 1, 175]]);
    expect(resolveRows(custom, ctx)[0].itemLabel).toBe("Other");
  });

  test("a rate like 1.5 prints as $1.50, not $1.5", () => {
    const rows = resolveRows(line("LVP Install — Slab", 100, { price: 1.5 }), ctx);
    expect(rows[0].detail).toBe("100 SQ FT @ $1.50/SF");
  });

  test("a blank price never turns the total into NaN", () => {
    const rows = resolveAll([line("LVP Install — Slab", 100, { price: "", priceOverridden: true })], ctx);
    expect(invoiceTotal(rows)).toBe(0);
  });
});

describe("side names come from how the address is written", () => {
  test.each([
    ["2477 100/200", "S Goebel Ct", ["Unit 100", "Unit 200"]],
    ["2477", "100/200 S Goebel Ct", ["Unit 100", "Unit 200"]],
    ["1409/11", "N Hornet Ln", ["1409 side", "1411 side"]],
    ["12181/83", "Rosemary St", ["12181 side", "12183 side"]],
    ["218", "N Tomahawk St", ["Side A", "Side B"]],
    ["", "", ["Side A", "Side B"]],
  ])("%s %s", (unit, street, expected) => {
    expect(deriveSideLabels(unit, street)).toEqual(expected);
  });
});
