#!/usr/bin/env node
// One-time copy of the old data into the new layout.
//
//   node scripts/migrate.js --company jcr --owner you@gmail.com --profile scripts/profile.json
//        → dry run: reads everything, prints the check report, writes nothing
//   … --write --confirm-project <firebase-project-id>
//        → writes the new documents
//
// Safety:
//   * Reads the old collections; only ever writes under companies/<id>/ and
//     memberships/. The old data is left exactly as it is, as the backup.
//   * Stops if the report shows any customer whose counts or totals differ.
//   * Can be run again (e.g. on switch day to pick up invoices made since the
//     first run). On a re-run it never overwrites anything changed in the new
//     app, never lowers an invoice counter, and keeps your settings.
//   * Against a real project it needs --confirm-project with the project id.
//
// Credentials: GOOGLE_APPLICATION_CREDENTIALS=<service-account.json>, or run
// with FIRESTORE_EMULATOR_HOST set to use the emulator.

const fs = require("fs");
const { migrate } = require("../src/shared/migration");

const OLD = ["builders", "invoices", "paid", "floorPlans", "lineItemPresets", "lineItemCategories", "savedAddresses"];

async function readOld(db) {
  const out = {};
  for (const name of OLD) {
    const snap = await db.collection(name).get();
    out[name] = snap.docs.map(d => ({ _id: d.id, ...d.data() }));
  }
  const prices = await db.doc("prices/default").get();
  out.prices = prices.exists ? prices.data() : {};
  return out;
}

// Decide what a re-run may write.
async function plan(db, docs, companyId) {
  const writes = [], skipped = [];
  const paths = Object.keys(docs);
  for (let i = 0; i < paths.length; i += 300) {
    const chunk = paths.slice(i, i + 300);
    const snaps = await db.getAll(...chunk.map(p => db.doc(p)));
    snaps.forEach((s, k) => {
      const path = chunk[k], data = docs[path];
      if (!s.exists) return writes.push([path, data]);
      const cur = s.data();
      const kind = path.split("/").slice(-2, -1)[0];
      if (path.startsWith(`companies/${companyId}/counters/`)) return writes.push([path, { ...data, last: Math.max(cur.last || 0, data.last) }]);
      if ((kind === "invoices" || kind === "moneyIn") && cur.createdAt && cur.updatedAt === cur.createdAt && (cur.events || []).every(e => e.type === "copied")) return writes.push([path, { ...data, createdAt: cur.createdAt, updatedAt: cur.createdAt }]);
      skipped.push(path);
    });
  }
  return { writes, skipped };
}

async function run({ db, companyId, ownerEmail, profile, write = false, force = false, log = console.log, nowISO }) {
  const old = await readOld(db);
  const { docs, report } = migrate(old, { companyId, ownerEmail, profile, nowISO });
  log(formatReport(report));
  if (!report.ok && !force) {
    log("\nSTOPPED: old and new totals don't match. Nothing was written.");
    return { report, written: 0, skipped: [] };
  }
  const { writes, skipped } = await plan(db, docs, companyId);
  if (!write) {
    log(`\nDry run: would write ${writes.length} documents (${skipped.length} already exist and were changed in the new app, so they'd be left alone). Nothing was written.`);
    return { report, written: 0, wouldWrite: writes.length, skipped };
  }
  for (let i = 0; i < writes.length; i += 400) {
    const batch = db.batch();
    writes.slice(i, i + 400).forEach(([p, d]) => {
      if (!p.startsWith(`companies/${companyId}`) && !p.startsWith("memberships/")) throw new Error(`refusing to write outside the new layout: ${p}`);
      batch.set(db.doc(p), d);
    });
    await batch.commit();
  }
  log(`\nWrote ${writes.length} documents. Left ${skipped.length} alone because they were changed in the new app.`);
  return { report, written: writes.length, skipped };
}

const money = c => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;
function formatReport(r) {
  const lines = ["CHECK REPORT (old → new)", ""];
  for (const c of r.customers) {
    lines.push(`${c.ok ? "OK  " : "DIFF"} ${c.customer}`);
    lines.push(`     outstanding: ${c.outstanding.oldCount} → ${c.outstanding.newCount} invoices, ${money(c.outstanding.oldCents)} → ${money(c.outstanding.newCents)}`);
    lines.push(`     paid:        ${c.paid.oldCount} → ${c.paid.newCount} invoices, ${money(c.paid.oldCents)} → ${money(c.paid.newCents)}`);
  }
  lines.push("", `Documents: ${Object.entries(r.counts).map(([k, v]) => `${v} ${k}`).join(", ")}`);
  if (r.issues.length) lines.push("", "Worth a look:", ...r.issues.map(i => `  • ${i}`));
  lines.push("", r.ok ? "Every customer matches to the cent." : "Some customers DON'T match.");
  return lines.join("\n");
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const arg = n => { const i = args.indexOf(`--${n}`); return i > -1 ? args[i + 1] : undefined; };
  const flag = n => args.includes(`--${n}`);
  (async () => {
    const companyId = arg("company"), ownerEmail = arg("owner");
    if (!companyId || !ownerEmail) throw new Error("Usage: node scripts/migrate.js --company <id> --owner <google email> [--profile file.json] [--write --confirm-project <id>] [--report out.json]");
    const admin = require("firebase-admin");
    admin.initializeApp(process.env.FIRESTORE_EMULATOR_HOST ? { projectId: process.env.GCLOUD_PROJECT || "demo-jcr" } : undefined);
    const db = admin.firestore();
    const keyFile = process.env.GOOGLE_APPLICATION_CREDENTIALS;
    const projectId = admin.app().options.projectId || process.env.GCLOUD_PROJECT || (keyFile ? JSON.parse(fs.readFileSync(keyFile, "utf8")).project_id : undefined);
    if (flag("write") && !process.env.FIRESTORE_EMULATOR_HOST && (!projectId || arg("confirm-project") !== projectId)) {
      throw new Error(`To write to the real project, add --confirm-project ${projectId || "<project id>"}`);
    }
    const profile = arg("profile") ? JSON.parse(fs.readFileSync(arg("profile"), "utf8")) : {};
    console.log(`Project: ${projectId}${process.env.FIRESTORE_EMULATOR_HOST ? " (emulator)" : ""}\n`);
    const result = await run({ db, companyId, ownerEmail, profile, write: flag("write"), force: flag("force") });
    if (arg("report")) fs.writeFileSync(arg("report"), JSON.stringify(result.report, null, 2));
    process.exit(result.report.ok ? 0 : 1);
  })().catch(e => { console.error(e.message); process.exit(1); });
}

module.exports = { run, readOld, formatReport };
