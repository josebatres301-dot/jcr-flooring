// ─── INVOICE MATH ────────────────────────────────────────────────────────────
// One place that turns a line item the user built into the row(s) printed on
// the invoice. The build screen, the preview and the PDF all read these rows.
//
// A line item has a SCOPE that says how it applies to the job:
//   "each"  – the same on every unit   (duplex → ×2, house → ×1)
//   "job"   – once for the whole job   (always ×1)
//   "split" – different on each side of a duplex (side A qty / side B qty)
//
// Older invoices and floor plans have no scope. They fall back to the old
// flags (forceQty1, multiplyByUnits), so they resolve exactly as before.

const num = v => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};

// "$1.5" reads like a typo on an invoice; show "$1.50". Leaves 1.15, 10, 1.125 alone.
const priceText = p => "$" + (/^\d+\.\d$/.test(String(p)) ? p.toFixed(2) : p);

const fillTemplate = (tmpl, qty, price) =>
  (tmpl || "")
    .replace("{qty}", qty)
    .replace("{price}", priceText(price))
    .replace("{s}", qty === 1 ? "" : "s");

export const DEFAULT_SIDE_LABELS = ["Side A", "Side B"];

// Work out what to call the two sides from how the address was typed.
//   "2477 100/200 S Goebel Ct" → ["Unit 100", "Unit 200"]
//   "1409/11 N Hornet Ln"      → ["1409 side", "1411 side"]
//   anything else              → ["Side A", "Side B"]
export function deriveSideLabels(unitNum = "", streetName = "") {
  const tokens = `${unitNum} ${streetName}`.trim().split(/\s+/).filter(Boolean);
  const lead = [];
  for (const t of tokens) {
    if (/^[A-Za-z]/.test(t)) break; // stop at the first word of the street name
    lead.push(t);
  }
  const pair = lead.find(t => /^[0-9A-Za-z]+\/[0-9A-Za-z]+$/.test(t));
  if (!pair) return [...DEFAULT_SIDE_LABELS];
  let [a, b] = pair.split("/");
  if (/^\d+$/.test(a) && /^\d+$/.test(b) && b.length < a.length) {
    b = a.slice(0, a.length - b.length) + b; // 1409/11 → 1411
  }
  if (a === b) return [...DEFAULT_SIDE_LABELS];
  return lead.length > 1 ? [`Unit ${a}`, `Unit ${b}`] : [`${a} side`, `${b} side`];
}

export function itemInputType(item, preset = {}) {
  return item.inputType
    || (item.flat != null ? (item.flat ? "fixed" : "quantity") : (preset.inputType || "quantity"));
}

// Which scope applies. `mult` is 2 for a duplex, 1 for a house.
export function itemScope(item, preset = {}, mult = 2) {
  let scope = item.scope;
  if (!scope) {
    if (item.forceQty1) scope = "job";
    else scope = (item.multiplyByUnits ?? preset.multiplyByUnits ?? true) ? "each" : "job";
  }
  if (scope === "split" && mult !== 2) scope = "job"; // a house has no sides
  return scope;
}

// Turn one line item into the invoice rows it produces (0, 1 or 2 rows).
export function resolveRows(item, { presets = [], mult = 2, sideLabels = DEFAULT_SIDE_LABELS, categories = [] } = {}) {
  const preset = presets.find(p => p.desc === item.desc) || {};
  const inputType = itemInputType(item, preset);
  const price = num(item.price ?? preset.price ?? 0);
  const tmpl = item.descTemplate || preset.descTemplate || "";
  // A custom line prints under the category it was filed in ("Tile"), not a blanket "Other".
  const customCat = item.isCustom ? categories.find(c => c.id === item.categoryId) : null;
  const itemLabel = item.isCustom ? (customCat?.name || "Other") : (preset.item || item.item || item.desc);
  const scope = inputType === "manual_price" ? "job" : itemScope(item, preset, mult);

  const baseDetail = q => {
    if (item.isCustom) return item.desc || "";
    if (inputType === "quantity") return fillTemplate(tmpl, q, price);
    return tmpl || item.desc || "";
  };
  const withSide = (label, text) => (label ? `${label}: ${text}` : text);

  // One printed row. `units` is how many times it repeats (the QTY column).
  const row = (base, { qty, count, units, sideLabel }) => {
    let displayQty, unitPrice, amount;
    if (inputType === "quantity") {
      displayQty = units;
      unitPrice = qty * price;
      amount = Math.round(qty * price * units);
    } else if (inputType === "fixed") {
      displayQty = count * units;
      unitPrice = price;
      amount = Math.round(price * count * units);
    } else if (inputType === "manual_price") {
      displayQty = 1;
      unitPrice = price;
      amount = Math.round(price);
    } else {
      displayQty = 1; unitPrice = 0; amount = 0;
    }
    const known = inputType === "quantity" || inputType === "fixed" || inputType === "manual_price";
    const detail = known ? withSide(sideLabel, baseDetail(qty)) : (item.desc || "");
    const out = { ...base, displayQty, unitPrice, amount, detail, itemLabel, inputType };
    // Firestore refuses `undefined` values, so never hand one back on a row.
    Object.keys(out).forEach(k => out[k] === undefined && delete out[k]);
    return out;
  };

  if (scope === "split") {
    const { sideQty, ...rest } = item;
    const a = num(sideQty?.a);
    const b = num(sideQty?.b);
    const asCount = q => (inputType === "fixed" ? q : rest.count);
    // Same on both sides after all → print it the normal ×2 way.
    if (a === b) {
      if (a <= 0) return [];
      return [row({ ...rest, scope: "each", qty: String(a), count: asCount(a) }, { qty: a, count: a, units: mult })];
    }
    // Each side row stands on its own (scope "job"), so duplicating the
    // invoice later rebuilds the same rows instead of doubling them.
    return [[a, sideLabels[0] || DEFAULT_SIDE_LABELS[0], "a"], [b, sideLabels[1] || DEFAULT_SIDE_LABELS[1], "b"]]
      .filter(([q]) => q > 0)
      .map(([q, label, side]) => row(
        { ...rest, id: `${item.id}-${side}`, scope: "job", sideLabel: label, qty: String(q), count: asCount(q) },
        { qty: q, count: q, units: 1, sideLabel: label },
      ));
  }

  const fixedCount = item.count == null || item.count === "" ? 1 : num(item.count);
  return [row(item, {
    qty: num(item.qty),
    count: fixedCount,
    units: scope === "each" ? mult : 1,
    sideLabel: scope === "job" ? item.sideLabel : undefined,
  })];
}

// Single-row view of an item, for places that list one line per item
// (floor plan previews, the amount shown on a line item card).
export function resolveItem(item, ctx) {
  const rows = resolveRows(item, ctx);
  if (rows.length === 1) return rows[0];
  const amount = rows.reduce((s, r) => s + r.amount, 0);
  const base = rows[0] || resolveRows({ ...item, scope: "job" }, ctx)[0];
  return { ...base, amount, rows };
}

// Rows that actually print: drops empty quantity lines, keeps custom lines.
export const keepRow = r => {
  if (r.isCustom) return true;
  if (r.inputType === "quantity") return num(r.qty) > 0;
  if (r.inputType === "fixed") return r.displayQty > 0;
  return true;
};

export function resolveAll(items, ctx) {
  return items.filter(i => i.desc).flatMap(i => resolveRows(i, ctx)).filter(keepRow);
}

export const invoiceTotal = rows => Math.round(rows.reduce((s, r) => s + r.amount, 0));
