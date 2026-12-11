// Server side of sending invoices. Order of events, so nothing is ever lost:
//   1. In one transaction: check the invoices, give each a number from its
//      customer's counter, and save them (status "unsent").
//   2. Build the PDFs from what was saved and email them to the address on
//      the customer's record (never an address sent by the browser).
//   3. Mark them "sent". If the email fails they stay "unsent" with their
//      number, ready to send again.

const { HttpError } = require("./http");
const { buildPDF } = require("../_buildPdf");
const { invoiceRows, invoiceTotalCents } = require("../../src/shared/lines");
const { formatNumber, nextSeq } = require("../../src/shared/numbering");
const { formatNumericDate } = require("../../src/shared/dates");
const { formatMoney } = require("../../src/shared/money");

const MAX_PER_EMAIL = 20;

const emailsOf = c => String(c?.email || "").split(/[,;]\s*/).map(e => e.trim().toLowerCase()).filter(e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));

async function loadProfile(db, cid) {
  const s = await db.doc(`companies/${cid}/settings/profile`).get();
  return s.exists ? s.data() : {};
}

async function readFile(bucket, path) {
  const [buf] = await bucket.file(path).download();
  return buf;
}

async function loadLogo(bucket, cid, profile) {
  if (!profile.logoPath || !profile.logoPath.startsWith(`companies/${cid}/`)) return null;
  try { return await readFile(bucket, profile.logoPath); } catch { return null; }
}

const pdfData = (inv, customer, profile, logo, numberOverride) => ({
  profile, logo,
  invoiceNum: numberOverride || inv.number || "DRAFT",
  date: formatNumericDate(inv.date) || "",
  amountCents: invoiceTotalCents(inv),
  billTo: customer?.billTo || customer?.name || "",
  address: inv.job?.address || "",
  city: inv.job?.city || "",
  rows: invoiceRows(inv.lines, inv.units),
  notes: inv.notes || "",
});

// Step 1. Returns the saved invoices (with numbers) and their customer.
async function issueNumbers(db, cid, ids, { resend, by, now }) {
  const refs = ids.map(id => db.doc(`companies/${cid}/invoices/${id}`));
  return db.runTransaction(async tx => {
    const snaps = await Promise.all(refs.map(r => tx.get(r)));
    const invs = snaps.map((s, i) => {
      if (!s.exists) throw new HttpError(404, `Invoice ${ids[i]} wasn't found.`);
      return { id: s.id, ...s.data() };
    });
    const custIds = [...new Set(invs.map(i => i.customerId))];
    if (custIds.some(c => !c)) throw new HttpError(400, "Pick who the invoice is for before sending.");
    const custSnaps = await Promise.all(custIds.map(c => tx.get(db.doc(`companies/${cid}/customers/${c}`))));
    const customers = Object.fromEntries(custSnaps.map(s => [s.id, s.exists ? s.data() : null]));
    const needNumber = custIds.filter(c => invs.some(i => i.customerId === c && !i.number));
    const counterSnaps = await Promise.all(needNumber.map(c => tx.get(db.doc(`companies/${cid}/counters/${c}`))));
    const counters = Object.fromEntries(counterSnaps.map(s => [s.id, s.exists ? s.data().last || 0 : 0]));

    // One email, one recipient list: every invoice's customer must share it.
    const lists = custIds.map(c => emailsOf(customers[c]).sort().join(","));
    if (custIds.some(c => !customers[c])) throw new HttpError(400, "That customer no longer exists.");
    if (!lists[0]) throw new HttpError(400, "This customer has no email address on file. Add one under Customers.");
    if (new Set(lists).size > 1) throw new HttpError(400, "These invoices go to different email addresses. Send them separately.");

    for (const inv of invs) {
      if (inv.status === "void") throw new HttpError(400, `${inv.number || "This invoice"} is void.`);
      if (!resend && !["draft", "unsent"].includes(inv.status)) throw new HttpError(409, `${inv.number} was already sent.`);
      if (resend && !inv.number) throw new HttpError(400, "Only sent invoices can be resent.");
      if (!inv.number && invoiceRows(inv.lines, inv.units).length === 0) throw new HttpError(400, "An invoice needs at least one line before it can be sent.");
    }

    const at = now();
    for (const inv of invs) {
      if (inv.number) continue;
      const c = customers[inv.customerId];
      const seq = nextSeq(counters[inv.customerId], c.firstNumber);
      counters[inv.customerId] = seq;
      inv.number = formatNumber(c.prefix, seq, c.numberPad || 3);
      inv.numberSeq = seq;
      inv.status = "unsent";
      inv.totalCents = invoiceTotalCents(inv);
      inv.events = [...(inv.events || []), { type: "numbered", at, by, number: inv.number }];
      tx.update(db.doc(`companies/${cid}/invoices/${inv.id}`), { number: inv.number, numberSeq: seq, status: "unsent", totalCents: inv.totalCents, issuedAt: at, events: inv.events, updatedAt: at });
    }
    for (const c of needNumber) tx.set(db.doc(`companies/${cid}/counters/${c}`), { companyId: cid, last: counters[c] }, { merge: true });
    return { invs, customer: customers[custIds[0]], to: lists[0].split(",") };
  });
}

async function loadReceipts(bucket, cid, invs) {
  const out = [];
  for (const inv of invs) {
    for (const r of inv.receipts || []) {
      try {
        let buf, name = r.name || "receipt";
        if (r.path && r.path.startsWith(`companies/${cid}/`)) buf = await readFile(bucket, r.path);
        else if (r.url && new URL(r.url).hostname === "firebasestorage.googleapis.com") {
          const res = await fetch(r.url);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          buf = Buffer.from(await res.arrayBuffer());
        } else continue;
        const ext = ((r.path || new URL(r.url).pathname).split(".").pop() || "jpg").toLowerCase().slice(0, 4);
        const contentType = ext === "pdf" ? "application/pdf" : ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
        out.push({ filename: `${inv.number} ${name}`.replace(/[\\/]/g, "-"), content: buf, contentType });
      } catch (e) {
        console.error("[send-invoice] receipt skipped:", e.message);
      }
    }
  }
  return out;
}

async function sendInvoices({ db, bucket, mailer, companyId, invoiceIds, message = "", resend = false, by = "", now = () => new Date().toISOString() }) {
  const ids = [...new Set((invoiceIds || []).map(String))];
  if (!ids.length) throw new HttpError(400, "No invoices to send.");
  if (ids.length > MAX_PER_EMAIL) throw new HttpError(400, `Send at most ${MAX_PER_EMAIL} invoices in one email.`);

  const { invs, customer, to } = await issueNumbers(db, companyId, ids, { resend, by, now });
  const profile = await loadProfile(db, companyId);
  const logo = await loadLogo(bucket, companyId, profile);
  const subject = invs.map(i => i.number).join(" + ");
  const list = invs.map(i => `• ${i.number}: ${[i.job?.address, i.job?.city].filter(Boolean).join(", ")} (${formatMoney(invoiceTotalCents(i))})`).join("\n");
  const intro = invs.length === 1
    ? `Please find attached invoice ${invs[0].number} for ${[invs[0].job?.address, invs[0].job?.city].filter(Boolean).join(", ")}.`
    : `Please find attached ${invs.length} invoices:\n${list}`;
  const text = [String(message || "").trim(), intro, `Thank you for your business.${profile.businessName ? ` — ${profile.businessName}` : ""}`].filter(Boolean).join("\n\n");

  try {
    const pdfs = await Promise.all(invs.map(i => buildPDF(pdfData(i, customer, profile, logo))));
    const receipts = await loadReceipts(bucket, companyId, invs);
    await mailer.send({
      fromName: profile.businessName, to: to.join(", "), subject, text,
      attachments: [...invs.map((i, k) => ({ filename: `${i.number}.pdf`, content: pdfs[k], contentType: "application/pdf" })), ...receipts],
    });
  } catch (err) {
    const at = now();
    await Promise.all(invs.map(i => db.doc(`companies/${companyId}/invoices/${i.id}`).update({
      events: [...(i.events || []), { type: "send_failed", at, by, error: String(err.message || err).slice(0, 300) }], updatedAt: at,
    })));
    throw new HttpError(502, `The email didn't go out (${err.message}). The invoice is saved as ${invs.map(i => i.number).join(", ")}; you can send it again.`);
  }

  const at = now();
  await Promise.all(invs.map(i => db.doc(`companies/${companyId}/invoices/${i.id}`).update({
    status: i.status === "unsent" ? "sent" : i.status,
    totalCents: invoiceTotalCents(i),
    sentAt: at,
    events: [...(i.events || []), { type: resend ? "resent" : "sent", at, by, to }],
    updatedAt: at,
  })));
  return { numbers: invs.map(i => i.number), to };
}

// PDF preview. Unnumbered drafts show the number they would get if sent now;
// `offset` counts earlier drafts for the same customer in the same email.
async function previewInvoice({ db, bucket, companyId, invoiceId, offset = 0 }) {
  const s = await db.doc(`companies/${companyId}/invoices/${String(invoiceId)}`).get();
  if (!s.exists) throw new HttpError(404, "Invoice not found.");
  const inv = s.data();
  const cust = inv.customerId ? await db.doc(`companies/${companyId}/customers/${inv.customerId}`).get() : null;
  const customer = cust?.exists ? cust.data() : null;
  let number = inv.number;
  if (!number && customer) {
    const counter = await db.doc(`companies/${companyId}/counters/${inv.customerId}`).get();
    number = formatNumber(customer.prefix, nextSeq(counter.exists ? counter.data().last : 0, customer.firstNumber) + (Number(offset) || 0), customer.numberPad || 3);
  }
  const profile = await loadProfile(db, companyId);
  return buildPDF(pdfData(inv, customer, profile, await loadLogo(bucket, companyId, profile), number));
}

module.exports = { sendInvoices, previewInvoice, issueNumbers, emailsOf };
