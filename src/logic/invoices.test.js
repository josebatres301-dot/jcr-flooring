import {
  balanceCents, predictNumber, groupOutstanding, matches, allocate, paymentPatch, ledger,
  moneySummary, applyTemplate, clearTemplate, itemMatches, itemFromLine, templateLineFromLine, isEmptyDraft,
} from "./invoices";
import { lineFromItem, linesTotalCents } from "../shared/lines";

const line = (over = {}) => ({ id: over.id || "x", label: "Work", description: "Work", qty: 1, price: 100, appliesTo: "job", qtyMode: "count", ...over });
const inv = (id, cents, over = {}) => ({ id, status: "sent", customerId: "c1", date: "2026-11-01", lines: [line({ price: cents / 100 })], units: [{ id: "u1", label: "Unit 1" }], ...over });

test("balance is total minus what was paid, and zero unless sent", () => {
  expect(balanceCents(inv("a", 10000))).toBe(10000);
  expect(balanceCents(inv("a", 10000, { paidCents: 2500 }))).toBe(7500);
  expect(balanceCents(inv("a", 10000, { status: "paid" }))).toBe(0);
  expect(balanceCents(inv("a", 10000, { status: "draft" }))).toBe(0);
  expect(balanceCents(inv("a", 0, { legacyTotalCents: 418051 }))).toBe(418051);
});

test("predicted number continues the counter, honoring a higher starting number", () => {
  expect(predictNumber({ prefix: "BO" }, 2176)).toBe("BO2177");
  expect(predictNumber({ prefix: "BO" }, 2176, 2)).toBe("BO2179");
  expect(predictNumber({ prefix: "TW", firstNumber: 50 }, 20)).toBe("TW050");
  expect(predictNumber(null, 3)).toBe("");
});

test("outstanding groups by customer, biggest first, oldest invoice first", () => {
  const g = groupOutstanding([
    inv("a", 1000, { date: "2026-11-05" }), inv("b", 2000, { date: "2026-10-01" }),
    inv("c", 50000, { customerId: "c2" }), inv("d", 999, { status: "paid" }),
  ], { c1: { name: "One" }, c2: { name: "Two" } });
  expect(g.map(x => x.customerId)).toEqual(["c2", "c1"]);
  expect(g[1].invoices.map(i => i.id)).toEqual(["b", "a"]);
  expect(g[1].owedCents).toBe(3000);
});

test("search matches number, address, customer and amount", () => {
  const i = inv("a", 270000, { number: "BO2176", job: { address: "1221/23 SE 10th St", city: "Newton" } });
  expect(matches(i, { name: "Builder One" }, "bo2176")).toBe(true);
  expect(matches(i, { name: "Builder One" }, "10th newton")).toBe(true);
  expect(matches(i, { name: "Builder One" }, "builder")).toBe(true);
  expect(matches(i, {}, "$2,700")).toBe(true);
  expect(matches(i, {}, "hornet")).toBe(false);
});

test("a payment fills the oldest invoices first and reports what's left over", () => {
  const list = [inv("new", 30000, { date: "2026-11-20" }), inv("old", 20000, { date: "2026-10-01", paidCents: 5000 })];
  expect(allocate(40000, list)).toEqual({ allocations: [{ invoiceId: "old", amountCents: 15000 }, { invoiceId: "new", amountCents: 25000 }], unappliedCents: 0 });
  expect(allocate(60000, list).unappliedCents).toBe(15000);
});

test("payment patch marks paid when covered and reverses cleanly", () => {
  const i = inv("a", 10000);
  const p = paymentPatch(i, 10000, "2026-12-01");
  expect(p).toEqual({ paidCents: 10000, status: "paid", paidOn: "2026-12-01" });
  expect(paymentPatch({ ...i, ...p }, 10000, "2026-12-01", -1)).toEqual({ paidCents: 0, status: "sent", paidOn: null });
  expect(paymentPatch(i, 4000, "2026-12-01").status).toBe("sent");
});

test("ledger: owes, paid this year, days to pay, newest activity first", () => {
  const invoices = [inv("a", 10000, { status: "paid", paidOn: "2026-11-11", date: "2026-11-01" }), inv("b", 5000, { date: "2026-11-20" }), inv("z", 999, { customerId: "c2" })];
  const payments = [{ id: "p", customerId: "c1", date: "2026-11-11", amountCents: 10000 }];
  const l = ledger("c1", invoices, payments, 2026);
  expect(l.owesCents).toBe(5000);
  expect(l.paidYearCents).toBe(10000);
  expect(l.avgDaysToPay).toBe(10);
  expect(l.activity.map(a => a.id)).toEqual(["b", "p", "a"]);
});

test("money summary: collected by month, owed, invoiced by category", () => {
  const invoices = [
    inv("a", 0, { lines: [line({ id: "1", price: 300, category: "t" }), line({ id: "2", price: 200 })], date: "2026-03-02" }),
    inv("b", 0, { lines: [], legacyTotalCents: 5000, date: "2026-04-02", status: "paid" }),
    inv("c", 9999, { date: "2025-01-01" }),
  ];
  const payments = [{ date: "2026-04-03", amountCents: 5000 }, { date: "2025-12-30", amountCents: 1 }];
  const m = moneySummary(2026, invoices, payments, [{ id: "t", name: "Tile", color: "#000" }]);
  expect(m.inCents).toBe(5000);
  expect(m.byMonth[3]).toBe(5000);
  expect(m.owedCents).toBe(50000 + 9999);
  expect(m.invoicedCents).toBe(55000);
  expect(m.byCategory).toEqual([
    { id: "", name: "Uncategorized", color: "#8A8F98", cents: 25000 },
    { id: "t", name: "Tile", color: "#000", cents: 30000 },
  ].sort((a, b) => b.cents - a.cents));
});

test("applying a floor plan sets units, replaces earlier plan lines, keeps one-offs", () => {
  const plan = { id: "p1", name: "Plan A", unitCount: 2, lines: [line({ id: "t0", appliesTo: "each", price: 10 }), line({ id: "t1", appliesTo: "unit:1", price: 5 })] };
  const start = { job: { address: "1409/11 N Hornet Ln" }, units: [{ id: "u1", label: "Unit 1" }], lines: [line({ id: "old", templateId: "p0" }), line({ id: "mine", description: "Trip" })] };
  const r = applyTemplate(start, plan);
  expect(r.units.map(u => u.label)).toEqual(["1409", "1411"]);
  expect(r.lines.map(l => l.appliesTo)).toEqual(["each", "u2", "job"]);
  expect(r.lines[2].description).toBe("Trip");
  expect(linesTotalCents(r.lines, r.units)).toBe(2000 + 500 + 10000);
  expect(clearTemplate({ ...start, ...r }).lines.map(l => l.description)).toEqual(["Trip"]);
});

test("add bar finds saved items by any word", () => {
  const items = [{ name: "Tile Over 1 Shower", label: "Tile", order: 2 }, { name: "Trip Fee", label: "Other", order: 1 }, { name: "Drywall repair", label: "Other", order: 3 }];
  expect(itemMatches(items, "shower").map(i => i.name)).toEqual(["Tile Over 1 Shower"]);
  expect(itemMatches(items, "other").map(i => i.name)).toEqual(["Trip Fee", "Drywall repair"]);
  expect(itemMatches(items, "").length).toBe(3);
});

test("a line saved as an item comes back as the same line", () => {
  const l = { ...lineFromItem({ id: "i", name: "Tile Over 1 Shower", label: "Tile", template: "Tile over {qty} shower{s}", price: 175, qtyMode: "measure", appliesTo: "each" }), qty: 2 };
  const back = lineFromItem({ ...itemFromLine(l), id: "j" });
  expect({ ...back, id: 0, qty: 2, itemId: 0 }).toEqual({ ...l, id: 0, itemId: 0 });
});

test("floor plan lines store unit positions, not ids", () => {
  expect(templateLineFromLine(line({ appliesTo: "u2", templateId: "x" }), [{ id: "u1" }, { id: "u2" }]).appliesTo).toBe("unit:1");
  expect(templateLineFromLine(line({ appliesTo: "each" }), []).appliesTo).toBe("each");
});

test("empty drafts are recognized so they can be cleaned up", () => {
  expect(isEmptyDraft({ status: "draft", lines: [] })).toBe(true);
  expect(isEmptyDraft({ status: "draft", lines: [], customerId: "c" })).toBe(false);
  expect(isEmptyDraft({ status: "sent", lines: [] })).toBe(false);
});
