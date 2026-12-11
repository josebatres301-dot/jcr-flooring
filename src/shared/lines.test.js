import { lineRow, invoiceRows, linesTotalCents, invoiceTotalCents, lineFromItem, linesFromTemplate, updateLine, oneOffLine, lineDescription } from "./lines";

const duplex = [{ id: "u1", label: "1409" }, { id: "u2", label: "1411" }];
const house = [{ id: "u1", label: "Unit 1" }];

test("a measured line on every unit prints like the old invoices", () => {
  const line = { label: "LVP Install / Slab", autoDescription: true, template: "{qty} SQ FT @ {price}/SF", qty: 550, unit: "SF", price: 1.15, appliesTo: "each", qtyMode: "measure" };
  expect(lineRow(line, duplex)).toEqual({ label: "LVP Install / Slab", description: "550 SQ FT @ $1.15/SF", qty: 2, priceCents: 63250, amountCents: 126500 });
  expect(lineRow(line, house).amountCents).toBe(63250);
});

test("a counted line multiplies quantity, not price", () => {
  const trip = { label: "Other", description: "Trip Fee", qty: 3, price: 100, appliesTo: "job", qtyMode: "count" };
  expect(lineRow(trip, duplex)).toEqual({ label: "Other", description: "Trip Fee", qty: 3, priceCents: 10000, amountCents: 30000 });
  const each = { ...trip, appliesTo: "each" };
  expect(lineRow(each, duplex)).toMatchObject({ qty: 6, amountCents: 60000 });
});

test("a line for one unit names the unit and counts once", () => {
  const shower = { label: "Tile", description: "Tile over 2 showers", qty: 1, price: 350, appliesTo: "u1", qtyMode: "count" };
  expect(lineRow(shower, duplex)).toMatchObject({ description: "1409: Tile over 2 showers", qty: 1, amountCents: 35000 });
  expect(lineDescription(shower, house)).toBe("Tile over 2 showers");
});

test("amounts round to the cent and PRICE × QTY always equals AMOUNT", () => {
  for (const qty of [1250.5, 333.33, 1, 0.5, 17]) {
    for (const price of [1.15, 0.875, 45.5, 10, 2.333]) {
      for (const qtyMode of ["measure", "count"]) {
        for (const units of [house, duplex]) {
          const r = lineRow({ qty, price, qtyMode, appliesTo: "each", description: "x" }, units);
          expect(Number.isInteger(r.amountCents)).toBe(true);
          expect(Math.abs(r.amountCents - Math.round(r.qty * r.priceCents))).toBeLessThanOrEqual(qtyMode === "count" && !Number.isInteger(qty) ? 1 : 0);
        }
      }
    }
  }
  // the old app turned 1250.5 SF × $1.15 into a whole-dollar $1,438; now it's $1,438.08
  expect(lineRow({ qty: 1250.5, price: 1.15, qtyMode: "measure", appliesTo: "each" }, house).amountCents).toBe(143808);
});

test("blank and zero-quantity lines don't print; everything else does", () => {
  const lines = [
    { id: "a", label: "Tile", description: "Kitchen", qty: 0, price: 10, qtyMode: "measure", appliesTo: "each" },
    { id: "b", label: "", description: "", qty: 1, price: "", qtyMode: "count", appliesTo: "job" },
    { id: "c", label: "Other", description: "Free touch-up", qty: 1, price: 0, qtyMode: "count", appliesTo: "job" },
    { id: "d", label: "Other", description: "Haul-off", qty: 1, price: 60, qtyMode: "count", appliesTo: "job" },
  ];
  expect(invoiceRows(lines, duplex).map(r => r.id)).toEqual(["c", "d"]);
  expect(linesTotalCents(lines, duplex)).toBe(6000);
});

test("typing a description stops the automatic wording; editing old lines recomputes them", () => {
  const auto = { autoDescription: true, template: "{qty} SF", qty: 10, price: 1 };
  expect(updateLine(auto, "description", "My words").autoDescription).toBe(false);
  const old = { qty: 2, price: 632.5, qtyMode: "count", appliesTo: "job", fixedAmountCents: 126500, printed: { qty: 2, priceCents: 63250 } };
  expect(lineRow(old, duplex).amountCents).toBe(126500);
  const edited = updateLine(old, "qty", 3);
  expect(edited.fixedAmountCents).toBeUndefined();
  expect(lineRow(edited, duplex).amountCents).toBe(189750);
  expect(updateLine(old, "label", "Tile").fixedAmountCents).toBe(126500);
});

test("old invoices keep their sent total until edited", () => {
  const inv = { units: duplex, lines: [{ qty: 1, price: 100, qtyMode: "count", appliesTo: "job", description: "x" }], legacyTotalCents: 350000 };
  expect(invoiceTotalCents(inv)).toBe(350000);
  expect(invoiceTotalCents({ ...inv, legacyTotalCents: undefined })).toBe(10000);
});

test("saved items and floor plans pre-fill lines; lines stay editable", () => {
  const item = { id: "i1", name: "LVP Slab", label: "LVP Install", template: "{qty} SQ FT @ {price}/SF", unit: "SF", price: 1.15, qtyMode: "measure", appliesTo: "each" };
  const line = lineFromItem(item);
  expect(line).toMatchObject({ label: "LVP Install", autoDescription: true, qty: "", price: 1.15, itemId: "i1" });
  const tpl = { id: "t1", lines: [{ id: "x", appliesTo: "each" }, { id: "y", appliesTo: "unit:1" }, { id: "z", appliesTo: "unit:5" }] };
  expect(linesFromTemplate(tpl, duplex).map(l => l.appliesTo)).toEqual(["each", "u2", "job"]);
  expect(oneOffLine("drywall patch")).toMatchObject({ description: "drywall patch", qty: 1, appliesTo: "job" });
});
