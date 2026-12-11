// ─── ONE-TIME COPY: OLD LAYOUT → NEW LAYOUT ─────────────────────────────────
// Pure function: takes the old collections as plain objects, returns the new
// documents (path → data) and a check report. It never changes its input, and
// the script that runs it only ever writes new paths, so the old data stays
// untouched as the backup. Ids are derived from old ids, so running it again
// rewrites the same documents instead of making duplicates.

const { num, toCents } = require("./money");
const { parseLegacyDate } = require("./dates");
const { unitLabelsFromAddress, makeUnits } = require("./units");
const { numberSeq } = require("./numbering");
const { invoiceTotalCents, linesTotalCents } = require("./lines");

const clean = o => JSON.parse(JSON.stringify(o)); // drops undefined, deep copy

// Items: the old app kept prices in two places; the "Default Prices" document
// won over the preset's own price when a line was built, so it wins here too.
function convertPreset(p, prices = {}) {
  const inputType = p.inputType || (p.flat ? "fixed" : String(p.desc || "").includes("Material") ? "manual_price" : "quantity");
  const template = p.descTemplate || p.autoDetailTemplate || "";
  return {
    name: p.desc || "",
    label: p.item || p.desc || "",
    template,
    unit: p.unit === "job" ? "" : p.unit || "",
    price: prices[p.desc] ?? p.price ?? 0,
    qtyMode: inputType === "quantity" ? "measure" : "count",
    appliesTo: inputType === "manual_price" ? "job" : p.multiplyByUnits ?? true ? "each" : "job",
    defaultQty: inputType === "quantity" ? "" : 1,
    category: p.categoryId || "",
    order: p.order ?? 999,
  };
}

// A floor plan row → a template line, matching how the old app priced it.
function convertPlanItem(it, presetsByDesc, categoriesById) {
  const preset = presetsByDesc[it.desc] || {};
  const inputType = it.inputType || (it.flat != null ? (it.flat ? "fixed" : "quantity") : preset.inputType || "quantity");
  const each = !it.forceQty1 && (it.multiplyByUnits ?? preset.multiplyByUnits ?? true);
  const template = it.descTemplate || preset.descTemplate || "";
  const custom = !!it.isCustom;
  const label = custom ? categoriesById[it.categoryId]?.name || "Other" : preset.item || it.item || it.desc || "";
  const base = { label, unit: it.unit === "job" ? "" : it.unit || "", price: it.price ?? preset.price ?? 0, category: it.categoryId || preset.categoryId || "", itemId: preset._id || undefined };
  if (custom) return { ...base, description: it.desc || "", autoDescription: false, template: "", qty: num(it.qty), qtyMode: inputType === "quantity" ? "measure" : "count", appliesTo: inputType === "manual_price" ? "job" : each ? "each" : "job" };
  if (inputType === "quantity") return { ...base, description: template ? "" : it.desc || "", autoDescription: !!template, template, qty: num(it.qty), qtyMode: "measure", appliesTo: each ? "each" : "job" };
  if (inputType === "fixed") return { ...base, description: template || it.desc || "", autoDescription: false, template: "", qty: it.count == null || it.count === "" ? 1 : num(it.count), qtyMode: "count", appliesTo: each ? "each" : "job" };
  return { ...base, description: template || it.desc || "", autoDescription: false, template: "", qty: 1, qtyMode: "count", appliesTo: "job" };
}

// A printed row from an old invoice → a line that prints exactly the same.
function convertRow(row, presetsByDesc, i) {
  const amountCents = toCents(row.amount);
  return {
    id: `m${i}`,
    label: row.itemLabel || row.item || row.desc || "",
    description: row.detail ?? row.desc ?? "",
    autoDescription: false,
    template: "",
    qty: num(row.displayQty ?? row.qty ?? 1),
    unit: "",
    price: num(row.unitPrice ?? row.price ?? 0),
    appliesTo: "job",
    qtyMode: "count",
    category: row.categoryId || presetsByDesc[row.desc]?.categoryId || "",
    fixedAmountCents: amountCents,
    printed: { qty: row.displayQty ?? row.qty ?? 1, priceCents: toCents(row.unitPrice ?? row.price ?? 0) },
  };
}

function migrate(old, { companyId, ownerEmail, profile = {}, nowISO = new Date().toISOString() }) {
  if (!companyId) throw new Error("companyId is required");
  const docs = {};
  const issues = [];
  const C = p => `companies/${companyId}/${p}`;
  const put = (path, data) => { docs[C(path)] = clean({ ...data, companyId }); };

  const builders = old.builders || [];
  const prices = old.prices || {};
  const presets = (old.lineItemPresets || []).map(p => ({ ...p, _id: p._id || p.id }));
  const presetsByDesc = Object.fromEntries(presets.map(p => [p.desc, { ...p, price: prices[p.desc] ?? p.price }]));
  const categories = (old.lineItemCategories || []).slice().sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
  const categoriesById = Object.fromEntries(categories.map(c => [c.id, c]));

  if (ownerEmail) docs[`memberships/${ownerEmail.trim().toLowerCase()}`] = { companyId, role: "owner" };
  docs[`companies/${companyId}`] = { companyId, name: profile.businessName || "", createdAt: nowISO };
  put("settings/profile", {
    businessName: "", ownerName: "", addressLine: "", cityLine: "", email: "", phone: "",
    footer: "Thank you for your business. Please remit payment upon receipt.",
    paymentTermsDays: 14,
    ...profile,
    categories: categories.map(c => ({ id: c.id, name: c.name, color: c.color || "#64748b" })),
  });

  // Customers + counters
  const allOld = [
    ...(old.invoices || []).map(d => ({ d, coll: "invoices" })),
    ...(old.paid || []).map(d => ({ d, coll: "paid" })),
  ];
  for (const b of builders) {
    put(`customers/${b._id || b.id}`, { name: b.name || "", billTo: b.company || b.name || "", email: b.email || "", prefix: b.prefix || "", color: b.color || "#64748b", numberPad: 3, firstNumber: 1 });
    const usedDocs = allOld.filter(x => x.d.builder === b.id && numberSeq(x.d.invoiceNum, b.prefix) != null);
    const used = usedDocs.map(x => numberSeq(x.d.invoiceNum, b.prefix));
    const maxUsed = used.length ? Math.max(...used) : 0;
    const maxNum = usedDocs.find(x => numberSeq(x.d.invoiceNum, b.prefix) === maxUsed)?.d.invoiceNum;
    const last = Math.max(num(b.lastNum), maxUsed);
    if (maxUsed > num(b.lastNum)) issues.push(`${b.name}: counter was ${b.lastNum} but ${maxNum} exists; next number continues from ${last}.`);
    put(`counters/${b._id || b.id}`, { last });
  }

  // Duplicate numbers (the old two-device bug) are kept, but reported.
  const seen = {};
  for (const { d } of allOld) if (d.invoiceNum) (seen[d.invoiceNum] = seen[d.invoiceNum] || []).push(d);
  Object.entries(seen).filter(([, v]) => v.length > 1).forEach(([n, v]) => issues.push(`Invoice number ${n} is used by ${v.length} invoices; both copied.`));

  // Items
  for (const p of presets) put(`items/${p._id}`, convertPreset(p, prices));

  // Floor plans → templates
  for (const fp of old.floorPlans || []) {
    const builderId = fp._id;
    for (const plan of fp.plans || []) {
      const lines = (plan.items || []).map((it, i) => ({ id: `t${i}`, ...convertPlanItem(it, presetsByDesc, categoriesById) }));
      put(`templates/${builderId}_${plan.id}`, { name: plan.name || "", customerId: builderId, unitCount: plan.type === "duplex" ? 2 : 1, lines });
    }
  }

  // Saved addresses
  for (const a of old.savedAddresses || []) put(`addresses/${a._id || a.id}`, { street: a.street || "", city: a.city || "" });

  // Invoices (active and paid) → one collection
  const builderById = Object.fromEntries(builders.map(b => [b.id, b]));
  for (const { d, coll } of allOld) {
    const docId = `L${d._id ?? d.id}`;
    const b = builderById[d.builder];
    if (!b) issues.push(`${d.invoiceNum || docId}: builder "${d.builder}" no longer exists; copied anyway.`);
    const [street, cityFromAddr] = String(d.address || "").split(" · ");
    const dateText = coll === "paid" ? d.dateInvoiced || d.date : d.date;
    const date = parseLegacyDate(dateText);
    if (!date) issues.push(`${d.invoiceNum || docId}: invoice date "${dateText}" isn't a date; left blank.`);
    const paidOn = coll === "paid" ? parseLegacyDate(d.datePaid) : null;
    if (coll === "paid" && !paidOn) issues.push(`${d.invoiceNum || docId}: paid date "${d.datePaid}" isn't a date; left blank.`);
    const unitCount = d.jobType === "duplex" ? 2 : d.jobType === "house" ? 1 : unitLabelsFromAddress(street).length || 1;
    const labels = d.sideLabels?.length === unitCount ? d.sideLabels : unitLabelsFromAddress(street);
    const units = makeUnits(Array.from({ length: unitCount }, (_, i) => (labels.length === unitCount ? labels[i] : unitCount === 1 ? "Unit 1" : `Unit ${i + 1}`)));
    const lines = (d.lineItems || []).map((r, i) => convertRow(r, presetsByDesc, i));
    const totalCents = toCents(d.amount);
    const linesCents = linesTotalCents(lines, units);
    if (lines.length && linesCents !== totalCents) issues.push(`${d.invoiceNum || docId}: lines add up to $${(linesCents / 100).toFixed(2)} but the invoice total is $${(totalCents / 100).toFixed(2)} (total kept).`);
    const inv = {
      status: coll === "paid" ? "paid" : "sent",
      number: d.invoiceNum || null,
      numberSeq: b ? numberSeq(d.invoiceNum, b.prefix) : null,
      customerId: d.builder || "",
      job: { address: (street || "").trim(), city: d.city || (cityFromAddr || "").trim() },
      units,
      date,
      lines,
      notes: d.notes || "",
      receipts: (d.receiptUrls || []).map((url, i) => ({ url, name: `Receipt ${i + 1}` })),
      legacyTotalCents: totalCents,
      totalCents,
      paidCents: coll === "paid" ? totalCents : 0,
      paidOn,
      templateName: d.floorPlan || null,
      events: [{ type: "copied", at: nowISO, note: `from old ${coll} ${d._id ?? d.id}` }],
      legacy: { collection: coll, id: String(d._id ?? d.id), data: d },
      createdAt: nowISO,
      updatedAt: nowISO,
    };
    put(`invoices/${docId}`, inv);
    if (coll === "paid") {
      put(`moneyIn/${docId}`, { customerId: inv.customerId, date: paidOn, amountCents: totalCents, method: "", reference: "", allocations: [{ invoiceId: docId, amountCents: totalCents }], note: "Copied from the old paid log", createdAt: nowISO });
    }
  }

  return { docs, report: buildReport(old, docs, companyId, issues) };
}

// Old vs new, per customer: counts and totals must match to the cent.
function buildReport(old, docs, companyId, issues) {
  const prefix = `companies/${companyId}/invoices/`;
  const newInv = Object.entries(docs).filter(([p]) => p.startsWith(prefix)).map(([, v]) => v);
  const ids = new Set([...(old.builders || []).map(b => b.id), ...(old.invoices || []).map(i => i.builder), ...(old.paid || []).map(i => i.builder)]);
  const rows = [...ids].map(id => {
    const name = (old.builders || []).find(b => b.id === id)?.name || id;
    const oldOut = (old.invoices || []).filter(i => i.builder === id);
    const oldPaid = (old.paid || []).filter(i => i.builder === id);
    const newOut = newInv.filter(i => i.customerId === id && i.status === "sent");
    const newPaid = newInv.filter(i => i.customerId === id && i.status === "paid");
    const r = {
      customer: name,
      outstanding: { oldCount: oldOut.length, newCount: newOut.length, oldCents: oldOut.reduce((s, i) => s + toCents(i.amount), 0), newCents: newOut.reduce((s, i) => s + invoiceTotalCents(i), 0) },
      paid: { oldCount: oldPaid.length, newCount: newPaid.length, oldCents: oldPaid.reduce((s, i) => s + toCents(i.amount), 0), newCents: newPaid.reduce((s, i) => s + invoiceTotalCents(i), 0) },
    };
    r.ok = r.outstanding.oldCount === r.outstanding.newCount && r.outstanding.oldCents === r.outstanding.newCents && r.paid.oldCount === r.paid.newCount && r.paid.oldCents === r.paid.newCents;
    return r;
  });
  const count = p => Object.keys(docs).filter(k => k.startsWith(`companies/${companyId}/${p}/`)).length;
  return {
    ok: rows.every(r => r.ok),
    customers: rows,
    counts: { customers: count("customers"), invoices: count("invoices"), items: count("items"), templates: count("templates"), addresses: count("addresses"), moneyIn: count("moneyIn") },
    issues,
  };
}

module.exports = { migrate, convertPreset, convertPlanItem, convertRow };
