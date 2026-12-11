// ─── LINE MATH ──────────────────────────────────────────────────────────────
// An invoice is a list of lines. Anything can be a line. A line:
//   label        ITEMS column ("Tile")
//   description  DESCRIPTION column, printed exactly as typed …
//   template     … unless autoDescription is on: then it's filled from the
//                template ("{qty} SQ FT @ {price}/SF") as qty/price change
//   qty, unit, price (dollars; may have more than 2 decimals)
//   appliesTo    "each" (every unit), a unit id ("u2"), or "job" (once)
//   qtyMode      "measure": qty lives in the description, QTY column shows
//                  how many units it repeats for, PRICE is qty × price
//                "count":   QTY column is qty × units, PRICE is the price
//   fixedAmountCents / printed: set only on lines copied from old invoices,
//                so they print exactly as they did. Editing the line drops them.
//
// Amounts round to the cent, and PRICE × QTY on the printed row always equals
// AMOUNT, so what a builder reads adds up.

const { num, roundCents, priceText } = require("./money");

const fillTemplate = (tmpl, qty, price, unit) =>
  String(tmpl || "")
    .split("{qty}").join(String(qty))
    .split("{price}").join(priceText(price))
    .split("{unit}").join(unit || "")
    .split("{s}").join(num(qty) === 1 ? "" : "s");

const multiplier = (line, units = []) => (line.appliesTo === "each" ? Math.max(1, units.length) : 1);

const unitFor = (line, units = []) => units.find(u => u.id === line.appliesTo) || null;

// The description as printed, unit prefix included.
function lineDescription(line, units = []) {
  const base = line.autoDescription && line.template
    ? fillTemplate(line.template, line.qty === "" || line.qty == null ? 0 : line.qty, line.price, line.unit)
    : String(line.description || "");
  const unit = unitFor(line, units);
  return unit && units.length > 1 && unit.label ? `${unit.label}: ${base}` : base;
}

// The printed row for one line: { label, description, qty, priceCents, amountCents }.
function lineRow(line, units = []) {
  const description = lineDescription(line, units);
  const label = String(line.label || "");
  if (line.fixedAmountCents != null) {
    return { label, description, qty: line.printed?.qty ?? 1, priceCents: line.printed?.priceCents ?? line.fixedAmountCents, amountCents: line.fixedAmountCents };
  }
  const m = multiplier(line, units);
  const qty = num(line.qty);
  if ((line.qtyMode || "count") === "measure") {
    const perUnit = roundCents(qty * num(line.price) * 100);
    return { label, description, qty: m, priceCents: perUnit, amountCents: perUnit * m };
  }
  const priceCents = roundCents(num(line.price) * 100);
  return { label, description, qty: roundQty(qty * m), priceCents, amountCents: roundCents(priceCents * qty * m) };
}

const roundQty = q => Number(q.toFixed(4));

// A line prints unless it's blank or its quantity is empty/zero.
const lineIsPrinted = line =>
  line.fixedAmountCents != null ||
  (num(line.qty) !== 0 && (String(line.label || "").trim() || lineDescription(line).trim() || num(line.price) !== 0));

const invoiceRows = (lines = [], units = []) => lines.filter(lineIsPrinted).map(l => ({ id: l.id, ...lineRow(l, units) }));

const linesTotalCents = (lines = [], units = []) => invoiceRows(lines, units).reduce((s, r) => s + r.amountCents, 0);

// The total an invoice is worth. Copied old invoices keep the total they were
// sent with (legacyTotalCents) until they are edited.
const invoiceTotalCents = inv => (inv.legacyTotalCents != null ? inv.legacyTotalCents : linesTotalCents(inv.lines, inv.units));

let seq = 0;
const newId = () => `l${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// A blank one-off line from whatever was typed.
const oneOffLine = (text = "") => ({ id: newId(), label: "", description: text, autoDescription: false, template: "", qty: 1, unit: "", price: "", appliesTo: "job", qtyMode: "count", category: "" });

// A line pre-filled from a saved item. Every field stays editable.
const lineFromItem = item => ({
  id: newId(),
  label: item.label || item.name || "",
  description: item.template ? "" : item.name || "",
  autoDescription: !!item.template,
  template: item.template || "",
  qty: item.defaultQty ?? (item.qtyMode === "measure" ? "" : 1),
  unit: item.unit || "",
  price: item.price ?? "",
  appliesTo: item.appliesTo || "each",
  qtyMode: item.qtyMode || "count",
  category: item.category || "",
  itemId: item.id,
});

// Template (floor plan) lines store "unit:<n>" for a line that applies to the
// n-th unit; map that to this job's unit ids.
const linesFromTemplate = (template, units) =>
  (template.lines || []).map(l => {
    let appliesTo = l.appliesTo;
    const m = /^unit:(\d+)$/.exec(appliesTo || "");
    if (m) appliesTo = units[+m[1]]?.id || "job";
    return { ...l, id: newId(), appliesTo, templateId: template.id };
  });

// Any change to what a copied old line computes from makes it a normal line.
const EDIT_DROPS_FIXED = new Set(["qty", "price", "appliesTo", "qtyMode"]);
function updateLine(line, field, value) {
  const next = { ...line, [field]: value };
  if (EDIT_DROPS_FIXED.has(field) && line.fixedAmountCents != null) {
    delete next.fixedAmountCents;
    delete next.printed;
  }
  if (field === "description") next.autoDescription = false;
  return next;
}

module.exports = {
  fillTemplate, multiplier, lineDescription, lineRow, lineIsPrinted, invoiceRows,
  linesTotalCents, invoiceTotalCents, oneOffLine, lineFromItem, linesFromTemplate, updateLine, newId,
};
