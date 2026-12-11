// Server functions, checked against the Firebase emulators with a fake mailer.
// Run with: npm run test:rules
import { test, describe, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("Run through `npm run test:rules` so the emulators are up.");
process.env.FIREBASE_STORAGE_BUCKET ||= `${process.env.GCLOUD_PROJECT}.appspot.com`;

const require = createRequire(import.meta.url);
const fb = require("../api/_lib/firebaseAdmin.js");
const { makeHandler: makeSend } = require("../api/send-invoice.js");
const { makeHandler: makePreview } = require("../api/preview-invoice.js");

const db = fb.db();
const CID = "jcr";
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;

async function idToken(email, verified = true) {
  let user;
  try { user = await fb.auth().getUserByEmail(email); } catch { user = await fb.auth().createUser({ email, password: "pass1234" }); }
  await fb.auth().updateUser(user.uid, { emailVerified: verified });
  const r = await fetch(`http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: "pass1234", returnSecureToken: true }),
  });
  return (await r.json()).idToken;
}

function call(handler, { token, body }) {
  return new Promise(resolve => {
    const res = {
      headers: {}, statusCode: 200,
      setHeader(k, v) { this.headers[k] = v; },
      status(c) { this.statusCode = c; return this; },
      json(b) { resolve({ status: this.statusCode, body: b }); },
      send(b) { resolve({ status: this.statusCode, body: b, headers: this.headers }); },
      end() { resolve({ status: this.statusCode }); },
    };
    handler({ method: "POST", headers: token ? { authorization: `Bearer ${token}` } : {}, body }, res);
  });
}

const line = (extra = {}) => ({ id: "a", label: "Tile", description: "Kitchen", qty: 15, price: 10, qtyMode: "measure", appliesTo: "each", ...extra });
const draft = (id, extra = {}) => db.doc(`companies/${CID}/invoices/${id}`).set({
  companyId: CID, status: "draft", number: null, customerId: "b1", job: { address: "1409/11 N Hornet Ln", city: "Newton, KS" },
  units: [{ id: "u1", label: "1409" }, { id: "u2", label: "1411" }], date: "2026-12-11", lines: [line()], events: [], ...extra,
});
const read = async id => (await db.doc(`companies/${CID}/invoices/${id}`).get()).data();

let mailbox, mailFails, token;
const mailer = {
  async send(msg) {
    // The invoices must already be saved with their numbers before the email goes.
    msg.savedFirst = await Promise.all(msg.attachments.filter(a => a.contentType === "application/pdf").map(async a => {
      const snap = await db.collection(`companies/${CID}/invoices`).where("number", "==", a.filename.replace(".pdf", "")).get();
      return snap.size === 1 && snap.docs[0].data().status === "unsent";
    }));
    if (mailFails) throw new Error("smtp down");
    mailbox.push(msg);
  },
};
const send = makeSend({ mailer });
const preview = makePreview({});

describe("server functions", () => {
  before(async () => { token = await idToken("owner@example.com"); });
  beforeEach(async () => {
    mailbox = []; mailFails = false;
    await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${process.env.GCLOUD_PROJECT}/databases/(default)/documents`, { method: "DELETE" });
    await db.doc("memberships/owner@example.com").set({ companyId: CID, role: "owner" });
    await db.doc(`companies/${CID}/settings/profile`).set({ companyId: CID, businessName: "Test Co", footer: "Thanks" });
    await db.doc(`companies/${CID}/customers/b1`).set({ companyId: CID, name: "Builder One", billTo: "Builder One LLC", email: "One@Example.com", prefix: "BO", numberPad: 3 });
    await db.doc(`companies/${CID}/customers/b2`).set({ companyId: CID, name: "Two", billTo: "Two", email: "two@example.com", prefix: "TW" });
    await db.doc(`companies/${CID}/customers/b3`).set({ companyId: CID, name: "Same inbox", billTo: "Three", email: "one@example.com", prefix: "TH", firstNumber: 500 });
    await db.doc(`companies/${CID}/counters/b1`).set({ companyId: CID, last: 2176 });
  });

  test("refuses callers who aren't signed in or aren't members", async () => {
    await draft("d1");
    assert.equal((await call(send, { body: { invoiceIds: ["d1"] } })).status, 401);
    assert.equal((await call(send, { token: "garbage", body: { invoiceIds: ["d1"] } })).status, 401);
    assert.equal((await call(send, { token: await idToken("stranger@example.com"), body: { invoiceIds: ["d1"] } })).status, 403);
    assert.equal((await call(send, { token: await idToken("unverified@example.com", false), body: { invoiceIds: ["d1"] } })).status, 403);
    assert.equal((await call(preview, { body: { invoiceId: "d1" } })).status, 401);
    assert.equal(mailbox.length, 0);
    assert.equal((await read("d1")).number, null);
  });

  test("numbers, saves, then emails the address on file", async () => {
    await draft("d1");
    const r = await call(send, { token, body: { invoiceIds: ["d1"], message: "Hi", to: "attacker@evil.com" } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.numbers, ["BO2177"]);
    assert.equal(mailbox.length, 1);
    assert.equal(mailbox[0].to, "one@example.com");
    assert.deepEqual(mailbox[0].savedFirst, [true]);
    assert.equal(mailbox[0].subject, "BO2177");
    assert.match(mailbox[0].text, /^Hi\n\nPlease find attached invoice BO2177/);
    const inv = await read("d1");
    assert.equal(inv.status, "sent");
    assert.equal(inv.totalCents, 30000);
    assert.deepEqual(inv.events.map(e => e.type), ["numbered", "sent"]);
    assert.equal((await db.doc(`companies/${CID}/counters/b1`).get()).data().last, 2177);
  });

  test("two devices sending at once never get the same number", async () => {
    await Promise.all(["a", "b", "c", "d"].map(id => draft(id)));
    const results = await Promise.all(["a", "b", "c", "d"].map(id => call(send, { token, body: { invoiceIds: [id] } })));
    results.forEach(r => assert.equal(r.status, 200, JSON.stringify(r.body)));
    const nums = results.map(r => r.body.numbers[0]).sort();
    assert.deepEqual(nums, ["BO2177", "BO2178", "BO2179", "BO2180"]);
  });

  test("a failed email leaves the invoice saved and numbered, ready to send again", async () => {
    await draft("d1");
    mailFails = true;
    const r = await call(send, { token, body: { invoiceIds: ["d1"] } });
    assert.equal(r.status, 502);
    assert.match(r.body.error, /saved as BO2177/);
    let inv = await read("d1");
    assert.equal(inv.status, "unsent");
    assert.equal(inv.number, "BO2177");
    mailFails = false;
    const again = await call(send, { token, body: { invoiceIds: ["d1"] } });
    assert.equal(again.status, 200);
    inv = await read("d1");
    assert.equal(inv.number, "BO2177");
    assert.equal(inv.status, "sent");
    assert.deepEqual(inv.events.map(e => e.type), ["numbered", "send_failed", "sent"]);
  });

  test("bundles several invoices in one email, only to one address", async () => {
    await draft("d1"); await draft("d2"); await draft("d3", { customerId: "b3" }); await draft("d4", { customerId: "b2" });
    const r = await call(send, { token, body: { invoiceIds: ["d1", "d2", "d3"] } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.numbers, ["BO2177", "BO2178", "TH500"]);
    assert.equal(mailbox[0].attachments.length, 3);
    assert.equal(mailbox[0].subject, "BO2177 + BO2178 + TH500");
    await draft("d5");
    const mixed = await call(send, { token, body: { invoiceIds: ["d5", "d4"] } });
    assert.equal(mixed.status, 400);
    assert.equal((await read("d5")).number, null);
  });

  test("won't send twice, won't send empty or customerless invoices; resend keeps the number", async () => {
    await draft("d1");
    await call(send, { token, body: { invoiceIds: ["d1"] } });
    assert.equal((await call(send, { token, body: { invoiceIds: ["d1"] } })).status, 409);
    const re = await call(send, { token, body: { invoiceIds: ["d1"], resend: true } });
    assert.equal(re.status, 200);
    assert.deepEqual(re.body.numbers, ["BO2177"]);
    assert.equal((await read("d1")).status, "sent");
    await draft("e1", { lines: [] });
    assert.equal((await call(send, { token, body: { invoiceIds: ["e1"] } })).status, 400);
    await draft("e2", { customerId: "" });
    assert.equal((await call(send, { token, body: { invoiceIds: ["e2"] } })).status, 400);
    await db.doc(`companies/${CID}/customers/b2`).update({ email: "" });
    await draft("e3", { customerId: "b2" });
    const noEmail = await call(send, { token, body: { invoiceIds: ["e3"] } });
    assert.equal(noEmail.status, 400);
    assert.match(noEmail.body.error, /no email address on file/);
  });

  test("preview returns a PDF showing the number it would get", async () => {
    await draft("d1");
    const r = await call(preview, { token, body: { invoiceId: "d1" } });
    assert.equal(r.status, 200);
    assert.equal(r.headers["Content-Type"], "application/pdf");
    assert.equal(r.body.subarray(0, 4).toString(), "%PDF");
    assert.equal((await read("d1")).number, null);
  });
});
