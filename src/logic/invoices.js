// Pure helpers the screens use. No Firebase here, so all of it is unit-tested.
import { invoiceTotalCents, linesFromTemplate, invoiceRows } from "../shared/lines";
import { formatNumber, nextSeq } from "../shared/numbering";
import { daysBetween, todayISO } from "../shared/dates";
import { unitsFor } from "../shared/units";

export const totalOf = inv => invoiceTotalCents(inv || {});

// What is still owed on an invoice.
export const balanceCents = inv =>
  inv.status === "sent" ? Math.max(0, totalOf(inv) - (inv.paidCents || 0)) : 0;

export const isDraftLike = inv => inv.status === "draft" || inv.status === "unsent";

export const ageDays = (inv, today = todayISO()) => (inv.date ? daysBetween(inv.date, today) : null);

// The number the next invoice for this customer gets when sent (offset counts
// other drafts going out in the same email).
export function predictNumber(customer, counterLast, offset = 0) {
  if (!customer) return "";
  return formatNumber(customer.prefix, nextSeq(counterLast, customer.firstNumber) + offset, customer.numberPad || 3);
}

const byDate = (a, b) => String(a.date || "").localeCompare(String(b.date || "")) || String(a.number || "").localeCompare(String(b.number || ""));

// Outstanding invoices grouped by customer, biggest balance first.
export function groupOutstanding(invoices, customersById) {
  const groups = {};
  for (const inv of invoices) {
    if (balanceCents(inv) <= 0) continue;
    const g = (groups[inv.customerId] = groups[inv.customerId] || { customerId: inv.customerId, customer: customersById[inv.customerId] || null, invoices: [], owedCents: 0 });
    g.invoices.push(inv);
    g.owedCents += balanceCents(inv);
  }
  return Object.values(groups)
    .map(g => ({ ...g, invoices: g.invoices.sort(byDate) }))
    .sort((a, b) => b.owedCents - a.owedCents);
}

// Free-text search over number, address, city, customer, notes and amount.
export function matches(inv, customer, q) {
  const s = String(q || "").trim().toLowerCase();
  if (!s) return true;
  const total = (totalOf(inv) / 100).toFixed(2);
  const hay = [inv.number, inv.job?.address, inv.job?.city, customer?.name, customer?.billTo, inv.notes, total, total.replace(/\.00$/, "")]
    .filter(Boolean).join(" ").toLowerCase();
  return s.split(/\s+/).every(w => hay.includes(w.replace(/[$,]/g, "")));
}

// Spread a payment over invoices, oldest first (or in the order given when
// `ordered` is true). Returns [{invoiceId, amountCents}] and what's left over.
export function allocate(amountCents, invoices, { ordered = false } = {}) {
  let left = Math.max(0, Math.round(amountCents || 0));
  const list = ordered ? invoices : [...invoices].sort(byDate);
  const allocations = [];
  for (const inv of list) {
    if (left <= 0) break;
    const take = Math.min(left, balanceCents(inv));
    if (take > 0) { allocations.push({ invoiceId: inv.id, amountCents: take }); left -= take; }
  }
  return { allocations, unappliedCents: left };
}

// The invoice fields after applying (sign 1) or removing (sign -1) a payment.
export function paymentPatch(inv, amountCents, date, sign = 1) {
  const paidCents = Math.max(0, (inv.paidCents || 0) + sign * amountCents);
  const full = paidCents >= totalOf(inv) && totalOf(inv) > 0;
  if (inv.status === "void") return { paidCents };
  return { paidCents, status: full ? "paid" : "sent", paidOn: full ? (sign > 0 ? date : inv.paidOn || date) : null };
}

// Customer page: what they owe, what they paid this year, how fast, and a
// timeline of invoices and payments (newest first).
export function ledger(customerId, invoices, payments, year = Number(todayISO().slice(0, 4))) {
  const invs = invoices.filter(i => i.customerId === customerId && i.status !== "draft" && i.status !== "void");
  const pays = payments.filter(p => p.customerId === customerId);
  const owesCents = invs.reduce((s, i) => s + balanceCents(i), 0);
  const paidYearCents = pays.filter(p => String(p.date || "").startsWith(String(year))).reduce((s, p) => s + (p.amountCents || 0), 0);
  const waits = invs.filter(i => i.status === "paid" && i.date && i.paidOn).map(i => daysBetween(i.date, i.paidOn)).filter(d => d != null && d >= 0);
  const avgDaysToPay = waits.length ? Math.round(waits.reduce((a, b) => a + b, 0) / waits.length) : null;
  const activity = [
    ...invs.map(i => ({ kind: "invoice", date: i.date || "", id: i.id, invoice: i })),
    ...pays.map(p => ({ kind: "payment", date: p.date || "", id: p.id, payment: p })),
  ].sort((a, b) => String(b.date).localeCompare(String(a.date)) || (a.kind === "payment" ? -1 : 1));
  return { owesCents, paidYearCents, avgDaysToPay, activity };
}

// Money screen numbers for one year.
export function moneySummary(year, invoices, payments, categories = []) {
  const y = String(year);
  const inYear = d => String(d || "").startsWith(y);
  const yearPays = payments.filter(p => inYear(p.date));
  const byMonth = Array.from({ length: 12 }, () => 0);
  for (const p of yearPays) byMonth[Number(p.date.slice(5, 7)) - 1] += p.amountCents || 0;
  const live = invoices.filter(i => i.status === "sent" || i.status === "paid");
  const outstanding = live.filter(i => balanceCents(i) > 0);
  const invoicedYear = live.filter(i => inYear(i.date));
  const catName = Object.fromEntries(categories.map(c => [c.id, c]));
  const cats = {};
  for (const inv of invoicedYear) {
    const rows = invoiceRows(inv.lines, inv.units);
    const linesSum = rows.reduce((s, r) => s + r.amountCents, 0);
    rows.forEach((r, k) => {
      const line = (inv.lines || []).find(l => l.id === r.id) || {};
      const key = line.category && catName[line.category] ? line.category : "";
      cats[key] = (cats[key] || 0) + r.amountCents;
      if (k === rows.length - 1 && totalOf(inv) !== linesSum) cats[key] += totalOf(inv) - linesSum;
    });
    if (!rows.length) cats[""] = (cats[""] || 0) + totalOf(inv);
  }
  const byCategory = Object.entries(cats)
    .map(([id, cents]) => ({ id, name: catName[id]?.name || "Uncategorized", color: catName[id]?.color || "#8A8F98", cents }))
    .filter(c => c.cents !== 0)
    .sort((a, b) => b.cents - a.cents);
  return {
    inCents: yearPays.reduce((s, p) => s + (p.amountCents || 0), 0),
    paymentsCount: yearPays.length,
    owedCents: outstanding.reduce((s, i) => s + balanceCents(i), 0),
    owedCount: outstanding.length,
    over30: outstanding.filter(i => (ageDays(i) ?? 0) > 30).length,
    invoicedCents: invoicedYear.reduce((s, i) => s + totalOf(i), 0),
    invoicedCount: invoicedYear.length,
    byMonth,
    byCategory,
    payments: [...yearPays].sort((a, b) => String(b.date).localeCompare(String(a.date))),
  };
}

// Tapping a floor plan: its lines replace the lines that came from a floor
// plan before; one-offs and saved-item lines stay. The job gets the plan's
// unit count when it differs.
export function applyTemplate(invoice, template) {
  let units = invoice.units?.length ? invoice.units : unitsFor(invoice.job?.address, 1);
  const n = template.unitCount || units.length;
  if (n !== units.length) units = unitsFor(invoice.job?.address, n);
  const kept = (invoice.lines || []).filter(l => !l.templateId);
  return { units, lines: [...linesFromTemplate(template, units), ...kept], templateName: template.name, templateId: template.id };
}

// Removing a plan's lines (tapping the selected plan again).
export const clearTemplate = invoice => ({ lines: (invoice.lines || []).filter(l => !l.templateId), templateName: null, templateId: null });

// Saved items whose name or label matches what's typed in the add bar.
export function itemMatches(items, q, limit = 6) {
  const s = String(q || "").trim().toLowerCase();
  const list = [...items].sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || String(a.name).localeCompare(String(b.name)));
  if (!s) return list.slice(0, limit);
  const words = s.split(/\s+/);
  return list.filter(it => {
    const hay = `${it.name || ""} ${it.label || ""} ${it.template || ""}`.toLowerCase();
    return words.every(w => hay.includes(w));
  }).slice(0, limit);
}

// Turn a line back into a reusable saved item.
export const itemFromLine = (line, name) => ({
  name: name || line.description || line.label || "Item",
  label: line.label || "",
  template: line.autoDescription ? line.template || "" : "",
  unit: line.unit || "",
  price: line.price === "" ? 0 : Number(line.price) || 0,
  qtyMode: line.qtyMode || "count",
  appliesTo: line.appliesTo === "each" ? "each" : "job",
  defaultQty: line.qtyMode === "measure" ? "" : 1,
  category: line.category || "",
  order: 999,
});

// Floor plans store "unit:<n>" instead of this job's unit ids.
export const templateLineFromLine = (line, units) => {
  const i = units.findIndex(u => u.id === line.appliesTo);
  const { id, templateId, fixedAmountCents, printed, ...rest } = line;
  return { ...rest, id, appliesTo: i >= 0 ? `unit:${i}` : line.appliesTo };
};

export const isEmptyDraft = inv => inv.status === "draft" && !inv.customerId && !inv.job?.address && !(inv.lines || []).length && !inv.notes;
