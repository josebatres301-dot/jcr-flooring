// Dress rehearsal of the one-time copy against the Firestore emulator:
// seed the OLD layout, run the script, check the new layout and that the old
// data wasn't touched. Run with: npm run test:rules
import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import old from "../src/shared/__fixtures__/oldData.js";

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("Run through `npm run test:rules` so the emulators are up.");
const require = createRequire(import.meta.url);
const fb = require("../api/_lib/firebaseAdmin.js");
const { run } = require("../scripts/migrate.js");
const db = fb.db();
const quiet = () => {};

async function seedOld() {
  await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${process.env.GCLOUD_PROJECT}/databases/(default)/documents`, { method: "DELETE" });
  const batch = db.batch();
  for (const name of ["builders", "invoices", "paid", "floorPlans", "lineItemPresets", "lineItemCategories", "savedAddresses"]) {
    for (const { _id, ...data } of old[name]) batch.set(db.doc(`${name}/${_id ?? data.id}`), data);
  }
  batch.set(db.doc("prices/default"), old.prices);
  await batch.commit();
}
async function snapshotOld() {
  const out = {};
  for (const name of ["builders", "invoices", "paid", "floorPlans", "lineItemPresets", "lineItemCategories", "savedAddresses", "prices"]) {
    const s = await db.collection(name).get();
    out[name] = s.docs.map(d => [d.id, JSON.stringify(d.data()), d.updateTime.toMillis()]).sort();
  }
  return JSON.stringify(out);
}
const opts = { companyId: "jcr", ownerEmail: "owner@example.com", profile: { businessName: "Test Co" }, log: quiet };

describe("copy script on a copy of the data", () => {
  beforeEach(seedOld);

  test("dry run writes nothing", async () => {
    const before = await snapshotOld();
    const r = await run({ db, ...opts, nowISO: "2026-12-11T00:00:00.000Z" });
    assert.equal(r.report.ok, true);
    assert.equal(r.written, 0);
    assert.ok(r.wouldWrite > 20);
    assert.equal((await db.collection("companies").get()).size, 0);
    assert.equal(await snapshotOld(), before);
  });

  test("writes the new layout and leaves the old data byte-for-byte untouched", async () => {
    const before = await snapshotOld();
    const r = await run({ db, ...opts, write: true, nowISO: "2026-12-11T00:00:00.000Z" });
    assert.equal(r.report.ok, true);
    assert.equal(await snapshotOld(), before);
    assert.equal((await db.collection("companies/jcr/invoices").get()).size, 9);
    assert.equal((await db.doc("companies/jcr/counters/b1").get()).data().last, 2178);
    assert.equal((await db.doc("memberships/owner@example.com").get()).data().companyId, "jcr");
  });

  test("a second run picks up new old-app invoices but never undoes work done in the new app", async () => {
    await run({ db, ...opts, write: true, nowISO: "2026-12-11T00:00:00.000Z" });
    // In the new app: mark one paid, rename a customer, change the profile, issue BO2179.
    await db.doc("companies/jcr/invoices/L1714000000000.42").update({ status: "paid", paidCents: 1, updatedAt: "2026-12-12T00:00:00.000Z" });
    await db.doc("companies/jcr/customers/b1").update({ name: "Renamed" });
    await db.doc("companies/jcr/settings/profile").update({ businessName: "Edited" });
    await db.doc("companies/jcr/counters/b1").update({ last: 2179 });
    // Meanwhile the old app made one more invoice.
    await db.doc("invoices/999").set({ id: 999, builder: "b2", invoiceNum: "TW022", address: "1 A St", city: "X", jobType: "house", amount: 100, date: "12/10/26", lineItems: [] });

    const r = await run({ db, ...opts, write: true, nowISO: "2026-12-13T00:00:00.000Z" });
    assert.equal(r.report.ok, true);
    assert.equal((await db.doc("companies/jcr/invoices/L1714000000000.42").get()).data().status, "paid");
    assert.equal((await db.doc("companies/jcr/customers/b1").get()).data().name, "Renamed");
    assert.equal((await db.doc("companies/jcr/settings/profile").get()).data().businessName, "Edited");
    assert.equal((await db.doc("companies/jcr/counters/b1").get()).data().last, 2179);
    assert.equal((await db.doc("companies/jcr/invoices/L999").get()).data().number, "TW022");
    assert.equal((await db.doc("companies/jcr/counters/b2").get()).data().last, 22);
  });
});
