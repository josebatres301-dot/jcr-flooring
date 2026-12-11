// A small snapshot of the OLD database layout, shaped exactly like the old app
// wrote it. Old invoices' lineItems are produced with the old math
// (src/invoiceMath.js), the same way the old build screen produced them.
import { resolveAll, invoiceTotal } from "../../invoiceMath.js";

export const lineItemPresets = [
  { _id: "bi_0", desc: "LVP Install — Slab", item: "LVP Install", inputType: "quantity", unit: "SF", price: 1.15, descTemplate: "{qty} SQ FT on Slab @ {price}/SF", multiplyByUnits: true, categoryId: "cat_lvp", isBuiltIn: true, order: 0 },
  { _id: "bi_1", desc: "LVP Install — Subfloor", item: "LVP Install", inputType: "quantity", unit: "SF", price: 1.75, descTemplate: "{qty} SQ FT on Subfloor @ {price}/SF", multiplyByUnits: true, categoryId: "cat_lvp", isBuiltIn: true, order: 1 },
  { _id: "bi_2", desc: "Tile — Kitchen", item: "Tile", inputType: "quantity", unit: "SF", price: 10, descTemplate: "{qty} SQFT Kitchen", multiplyByUnits: true, categoryId: "cat_tile", isBuiltIn: true, order: 2 },
  { _id: "bi_3", desc: "Tile — Backsplash Small", item: "Tile", inputType: "fixed", unit: "job", price: 50, descTemplate: "1 Small Backsplash", multiplyByUnits: true, categoryId: "cat_tile", isBuiltIn: true, order: 3 },
  { _id: "bi_8", desc: "Trip Fee", item: "Other", inputType: "fixed", unit: "job", price: 100, descTemplate: "Trip Fee", multiplyByUnits: false, categoryId: "cat_other", isBuiltIn: true, order: 8 },
  { _id: "bi_10", desc: "Materials Cost", item: "Materials", inputType: "manual_price", unit: "job", price: 0, descTemplate: "Materials", multiplyByUnits: false, categoryId: "cat_materials", isBuiltIn: true, order: 10 },
  { _id: "cp_tile_1shower", desc: "Tile Over 1 Shower", item: "Tile", inputType: "quantity", unit: "job", price: 175, descTemplate: "Tile over {qty} shower{s}", multiplyByUnits: true, categoryId: "cat_tile", isBuiltIn: false, order: 12 },
];
// "Default Prices" document: Subfloor was raised to 1.65 there, which is the
// price the old app actually used.
export const prices = { "LVP Install — Slab": 1.15, "LVP Install — Subfloor": 1.65, "Tile — Kitchen": 10 };
const effectivePresets = lineItemPresets.map(p => ({ ...p, price: prices[p.desc] ?? p.price }));

export const lineItemCategories = [
  { id: "cat_lvp", name: "LVP Install", color: "#3b82f6", order: 1 },
  { id: "cat_tile", name: "Tile", color: "#8b5cf6", order: 2 },
  { id: "cat_materials", name: "Materials", color: "#f59e0b", order: 4 },
  { id: "cat_other", name: "Other", color: "#64748b", order: 5 },
];

export const builders = [
  { _id: "b1", id: "b1", name: "Builder One", company: "Builder One LLC", email: "one@example.com", prefix: "BO", lastNum: 2176, color: "#3b82f6" },
  { _id: "b2", id: "b2", name: "Builder Two", company: "Two Homes Inc", email: "two@example.com", prefix: "TW", lastNum: 20, color: "#10b981" },
];

const ctx = mult => ({ presets: effectivePresets, mult, sideLabels: ["1409 side", "1411 side"], categories: lineItemCategories });
const L = (desc, qty, extra = {}) => {
  const p = effectivePresets.find(x => x.desc === desc);
  return { id: desc + qty, desc, item: p.item, unit: p.unit, qty: String(qty), price: p.price, inputType: p.inputType, descTemplate: p.descTemplate, multiplyByUnits: p.multiplyByUnits, categoryId: p.categoryId, ...extra };
};
const built = (items, mult) => { const rows = resolveAll(items, ctx(mult)); return { lineItems: rows, amount: invoiceTotal(rows) }; };

const duplexA = built([L("LVP Install — Slab", 550), L("LVP Install — Subfloor", 500), L("Tile — Kitchen", 15), L("Tile — Backsplash Small", 1, { count: "4" })], 2);
const splitJob = built([
  L("LVP Install — Slab", 1250),
  { ...L("Tile Over 1 Shower", ""), scope: "split", sideQty: { a: "2", b: "1" } },
  L("Trip Fee", "", { count: "2" }),
  { id: "c1", isCustom: true, desc: "Outlet repair", unit: "job", qty: "1", price: "85", inputType: "quantity", multiplyByUnits: false, categoryId: "cat_other" },
], 2);
const fractional = built([L("LVP Install — Slab", 1250.5), L("Materials Cost", "", { price: "412.37", priceOverridden: true })], 1);

export const invoices = [
  { _id: "1714000000000.42", id: 1714000000000.42, builder: "b1", invoiceNum: "BO2177", address: "1409/11 N Hornet Ln · Newton, KS 67114", streetName: "N Hornet Ln", city: "Newton, KS 67114", jobType: "duplex", date: "11/20/26", notes: "Gate code 1234", receiptUrls: ["https://firebasestorage.googleapis.com/v0/b/x/o/receipts%2Fa.jpg?alt=media&token=t"], floorPlan: "2 Story Plan A", ...duplexA },
  { _id: "1714000000001.1", id: 1714000000001.1, builder: "b1", invoiceNum: "BO2178", address: "1415/17 N Hornet Ln · Newton, KS 67114", city: "Newton, KS 67114", jobType: "duplex", date: "11/21/26", notes: "", sideLabels: ["1409 side", "1411 side"], ...splitJob },
  { _id: "1714000000002", id: 1714000000002, builder: "b2", invoiceNum: "TW021", address: "218 N Tomahawk St · Wichita, KS 67235", city: "Wichita, KS 67235", jobType: "house", date: "12/1/26", notes: "", ...fractional },
  // Edited after the fact: the amount was changed but the lines weren't (old bug).
  { _id: "1714000000003", id: 1714000000003, builder: "b1", invoiceNum: "BO2176", address: "1221/23 SE 10th St · Newton, KS 67114", city: "Newton, KS 67114", jobType: "duplex", date: "4/16/26", notes: "", ...duplexA, amount: 3500 },
  // Logged by hand: no lines, typed date, typed amount with cents.
  { _id: "1714000000004", id: 1714000000004, builder: "b2", invoiceNum: "TW020", address: "9369/71 E Wassall Ct · Wichita, KS 67210", city: "Wichita, KS 67210", jobType: "duplex", amount: 4180.51, date: "3/25/26", lineItems: [], notes: "", floorPlan: null },
  // Seed-era invoice with a free-text date.
  { _id: "5", id: 5, builder: "b2", invoiceNum: "TW019", address: "17012/14 W Lawson Cir", city: "Wichita, KS 67052", jobType: "duplex", amount: 2400, date: "sometime in March", lineItems: [], notes: "" },
];

export const paid = [
  { _id: "101", id: 101, builder: "b1", invoiceNum: "BO2164", address: "600 Long Path Ct", city: "Goddard, KS 67052", amount: 1650, dateInvoiced: "1/18/26", datePaid: "2/15/26" },
  { _id: "102", id: 102, builder: "b1", invoiceNum: "BO2165", address: "596 Long Path Ct", city: "Goddard, KS 67052", amount: 1600, dateInvoiced: "1/18/26", datePaid: "2/15/26" },
  // Same number issued twice from two devices (old bug).
  { _id: "1714000000009", id: 1714000000009, builder: "b2", invoiceNum: "TW019", address: "12170/72 Rosemary St · Maize, KS 67026", city: "Maize, KS 67026", jobType: "duplex", amount: 3300, date: "4/3/26", dateInvoiced: "4/3/26", datePaid: "4/21/26", lineItems: [], notes: "" },
];

export const floorPlans = [
  { _id: "b1", plans: [
    { id: "p1", name: "2 Story Plan A", type: "duplex", items: [
      { desc: "LVP Install — Slab", unit: "SF", qty: 550, price: 1.15, inputType: "quantity" },
      { desc: "LVP Install — Subfloor", unit: "SF", qty: 500, price: 1.65, inputType: "quantity" },
      { desc: "Tile — Kitchen", unit: "SF", qty: 15, price: 10, inputType: "quantity" },
      { desc: "Tile — Backsplash Small", unit: "job", qty: 0, price: 50, inputType: "fixed" },
      { isCustom: true, desc: "Haul-off", unit: "job", qty: 1, price: 60, inputType: "quantity" },
    ] },
    { id: "p2", name: "Ranch B", type: "house", items: [
      { desc: "LVP Install — Slab", unit: "SF", qty: 1300, price: 1.15, inputType: "quantity" },
      { desc: "Trip Fee", unit: "job", qty: 0, price: 100, inputType: "fixed" },
    ] },
  ] },
  { _id: "b2", plans: [] },
];

export const savedAddresses = [{ _id: "addr_n_hornet_ln", id: "addr_n_hornet_ln", street: "N Hornet Ln", city: "Newton, KS 67114" }];

export const effective = effectivePresets;

export default { builders, invoices, paid, floorPlans, prices, lineItemPresets, lineItemCategories, savedAddresses };
