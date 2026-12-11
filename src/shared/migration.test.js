import old, { effective } from "./__fixtures__/oldData";
import { migrate } from "./migration";
import { invoiceRows, invoiceTotalCents, linesFromTemplate, linesTotalCents } from "./lines";
import { unitsFor } from "./units";
import { resolveAll, invoiceTotal } from "../invoiceMath";
import { toCents } from "./money";

const opts = { companyId: "jcr", ownerEmail: "Owner@Example.com", profile: { businessName: "Test Co" }, nowISO: "2026-12-11T00:00:00.000Z" };
const run = () => migrate(old, opts);
const P = "companies/jcr/";

test("the check report matches old and new to the cent", () => {
  const { report } = run();
  expect(report.ok).toBe(true);
  expect(report.counts).toEqual({ customers: 2, invoices: 9, items: 7, templates: 2, addresses: 1, moneyIn: 3 });
});

test("every copied invoice prints the same rows and total as before", () => {
  const { docs } = run();
  for (const o of old.invoices) {
    const inv = docs[`${P}invoices/L${o._id}`];
    expect(invoiceTotalCents(inv)).toBe(toCents(o.amount));
    const rows = invoiceRows(inv.lines, inv.units);
    expect(rows.map(r => [r.label, r.description, r.qty, r.priceCents, r.amountCents])).toEqual(
      (o.lineItems || []).map(r => [r.itemLabel, r.detail, r.displayQty, toCents(r.unitPrice), toCents(r.amount)]),
    );
  }
});

test("statuses, dates, numbers, job sites and receipts come across", () => {
  const { docs } = run();
  const a = docs[`${P}invoices/L1714000000000.42`];
  expect(a).toMatchObject({ status: "sent", number: "BO2177", numberSeq: 2177, customerId: "b1", date: "2026-11-20", job: { address: "1409/11 N Hornet Ln", city: "Newton, KS 67114" }, notes: "Gate code 1234", templateName: "2 Story Plan A", companyId: "jcr" });
  expect(a.units.map(u => u.label)).toEqual(["1409", "1411"]);
  expect(a.receipts[0].url).toMatch(/^https:\/\/firebasestorage/);
  const p = docs[`${P}invoices/L101`];
  expect(p).toMatchObject({ status: "paid", date: "2026-01-18", paidOn: "2026-02-15", paidCents: 165000 });
  expect(docs[`${P}moneyIn/L101`]).toMatchObject({ amountCents: 165000, date: "2026-02-15", allocations: [{ invoiceId: "L101", amountCents: 165000 }] });
  expect(docs[`${P}invoices/L5`].date).toBeNull();
  expect(docs["memberships/owner@example.com"]).toEqual({ companyId: "jcr", role: "owner" });
});

test("invoice numbers continue where they left off, past any number already used", () => {
  const { docs, report } = run();
  expect(docs[`${P}counters/b1`].last).toBe(2178); // lastNum said 2176 but BO2178 exists
  expect(docs[`${P}counters/b2`].last).toBe(21);
  expect(report.issues.join("\n")).toMatch(/BO2178 exists/);
});

test("problems in the old data are reported, not hidden", () => {
  const issues = run().report.issues.join("\n");
  expect(issues).toMatch(/BO2176: lines add up to \$3615\.00 but the invoice total is \$3500\.00/);
  expect(issues).toMatch(/TW019 is used by 2 invoices/);
  expect(issues).toMatch(/"sometime in March" isn't a date/);
});

test("saved items take the price the old app really used", () => {
  const { docs } = run();
  expect(docs[`${P}items/bi_1`]).toMatchObject({ name: "LVP Install — Subfloor", label: "LVP Install", price: 1.65, qtyMode: "measure", appliesTo: "each", unit: "SF" });
  expect(docs[`${P}items/bi_8`]).toMatchObject({ qtyMode: "count", appliesTo: "job", unit: "" });
  expect(docs[`${P}items/bi_10`]).toMatchObject({ appliesTo: "job" });
});

test("floor plans become templates that total the same as the old plan", () => {
  const { docs } = run();
  for (const plan of old.floorPlans[0].plans) {
    const tpl = docs[`${P}templates/b1_${plan.id}`];
    const mult = plan.type === "duplex" ? 2 : 1;
    expect(tpl.unitCount).toBe(mult);
    const units = unitsFor("", tpl.unitCount);
    const lines = linesFromTemplate(tpl, units);
    const legacy = resolveAll(plan.items, { presets: effective, mult, categories: old.lineItemCategories });
    expect(linesTotalCents(lines, units)).toBe(invoiceTotal(legacy) * 100);
    expect(invoiceRows(lines, units).map(r => r.description)).toEqual(legacy.map(r => r.detail));
  }
  expect(docs[`${P}templates/b1_p1`].lines[0].itemId).toBe("bi_0");
});

test("running it twice gives the same result and never changes the old data", () => {
  const before = JSON.stringify(old);
  expect(JSON.stringify(run())).toEqual(JSON.stringify(run()));
  expect(JSON.stringify(old)).toEqual(before);
});
