// Security rules, checked against the Firebase emulators.
// Run with: npm run test:rules
import { test, describe, before, after, beforeEach } from "node:test";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs } from "firebase/firestore";
import { ref, uploadBytes, getBytes } from "firebase/storage";

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("Run through `npm run test:rules` so the emulators are up.");

let env;
const owner = () => env.authenticatedContext("u1", { email: "Owner@Example.com", email_verified: true });
const stranger = () => env.authenticatedContext("u2", { email: "someone@else.com", email_verified: true });
const unverified = () => env.authenticatedContext("u3", { email: "owner@example.com", email_verified: false });
const anon = () => env.unauthenticatedContext();

describe("security rules", () => {
  before(async () => {
    const [fh, fp] = process.env.FIRESTORE_EMULATOR_HOST.split(":");
    const [sh, sp] = (process.env.FIREBASE_STORAGE_EMULATOR_HOST || "127.0.0.1:9199").split(":");
    env = await initializeTestEnvironment({
      projectId: process.env.GCLOUD_PROJECT || "demo-jcr",
      firestore: { rules: readFileSync("firestore.rules", "utf8"), host: fh, port: +fp },
      storage: { rules: readFileSync("storage.rules", "utf8"), host: sh, port: +sp },
    });
  });
  after(() => env?.cleanup());
  beforeEach(async () => {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async c => {
      const db = c.firestore();
      await setDoc(doc(db, "memberships/owner@example.com"), { companyId: "jcr", role: "owner" });
      await setDoc(doc(db, "companies/jcr/customers/b1"), { companyId: "jcr", name: "B" });
      await setDoc(doc(db, "companies/jcr/counters/b1"), { companyId: "jcr", last: 10 });
      await setDoc(doc(db, "companies/jcr/invoices/sent1"), { companyId: "jcr", status: "sent", number: "BL11", numberSeq: 11 });
      await setDoc(doc(db, "companies/other/customers/x"), { companyId: "other" });
      await setDoc(doc(db, "invoices/1"), { builder: "b1", amount: 100 }); // old layout
    });
  });

  test("nobody signed out can read or write anything", async () => {
    const db = anon().firestore();
    await assertFails(getDoc(doc(db, "companies/jcr/customers/b1")));
    await assertFails(getDoc(doc(db, "invoices/1")));
    await assertFails(setDoc(doc(db, "invoices/2"), { amount: 1 }));
    await assertFails(getDoc(doc(db, "memberships/owner@example.com")));
  });

  test("a signed-in member works with their own company (email case doesn't matter)", async () => {
    const db = owner().firestore();
    await assertSucceeds(getDoc(doc(db, "memberships/owner@example.com")));
    await assertSucceeds(getDocs(collection(db, "companies/jcr/customers")));
    await assertSucceeds(setDoc(doc(db, "companies/jcr/items/i1"), { companyId: "jcr", name: "x" }));
    await assertSucceeds(getDoc(doc(db, "companies/jcr/counters/b1")));
  });

  test("other companies, other accounts and unverified emails are refused", async () => {
    await assertFails(getDoc(doc(owner().firestore(), "companies/other/customers/x")));
    await assertFails(setDoc(doc(owner().firestore(), "companies/jcr/items/i2"), { companyId: "other" }));
    await assertFails(getDoc(doc(stranger().firestore(), "companies/jcr/customers/b1")));
    await assertFails(getDoc(doc(unverified().firestore(), "companies/jcr/customers/b1")));
    await assertFails(setDoc(doc(owner().firestore(), "memberships/someone@else.com"), { companyId: "jcr" }));
  });

  test("the old top-level collections are closed to the app", async () => {
    await assertFails(getDoc(doc(owner().firestore(), "invoices/1")));
  });

  test("only the server hands out invoice numbers", async () => {
    const db = owner().firestore();
    await assertFails(setDoc(doc(db, "companies/jcr/counters/b1"), { companyId: "jcr", last: 99 }));
    await assertSucceeds(setDoc(doc(db, "companies/jcr/invoices/d1"), { companyId: "jcr", status: "draft", number: null }));
    await assertFails(setDoc(doc(db, "companies/jcr/invoices/d2"), { companyId: "jcr", status: "draft", number: "BL12" }));
    await assertFails(setDoc(doc(db, "companies/jcr/invoices/d3"), { companyId: "jcr", status: "sent" }));
    await assertFails(updateDoc(doc(db, "companies/jcr/invoices/d1"), { status: "sent" }));
    await assertFails(updateDoc(doc(db, "companies/jcr/invoices/sent1"), { number: "BL12" }));
    await assertSucceeds(updateDoc(doc(db, "companies/jcr/invoices/sent1"), { status: "paid", paidCents: 100 }));
    await assertSucceeds(updateDoc(doc(db, "companies/jcr/invoices/sent1"), { status: "void" }));
  });

  test("drafts can be deleted, numbered invoices can't", async () => {
    const db = owner().firestore();
    await setDoc(doc(db, "companies/jcr/invoices/d1"), { companyId: "jcr", status: "draft" });
    await assertSucceeds(deleteDoc(doc(db, "companies/jcr/invoices/d1")));
    await assertFails(deleteDoc(doc(db, "companies/jcr/invoices/sent1")));
  });

  test("receipts: members only, images and PDFs only", async () => {
    const img = new Uint8Array([1, 2, 3]);
    await assertSucceeds(uploadBytes(ref(owner().storage(), "companies/jcr/receipts/d1/a.jpg"), img, { contentType: "image/jpeg" }));
    await assertSucceeds(getBytes(ref(owner().storage(), "companies/jcr/receipts/d1/a.jpg")));
    await assertFails(getBytes(ref(stranger().storage(), "companies/jcr/receipts/d1/a.jpg")));
    await assertFails(getBytes(ref(anon().storage(), "companies/jcr/receipts/d1/a.jpg")));
    await assertFails(uploadBytes(ref(owner().storage(), "companies/jcr/receipts/d1/x.html"), img, { contentType: "text/html" }));
    await assertFails(uploadBytes(ref(owner().storage(), "receipts/BL1/a.jpg"), img, { contentType: "image/jpeg" }));
  });
});
