// Local only: fills the Firebase emulators with FAKE data in the old layout,
// then runs the real one-time copy on it, so the new app can be tried end to
// end without touching real data.
//   FIRESTORE_EMULATOR_HOST=localhost:8085 GCLOUD_PROJECT=demo-jcr node scripts/dev-seed.mjs
import { createRequire } from "node:module";
import old from "../src/shared/__fixtures__/oldData.js";

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("Refusing to run without FIRESTORE_EMULATOR_HOST (emulator only).");
const require = createRequire(import.meta.url);
const admin = require("firebase-admin");
const { run } = require("./migrate.js");
admin.initializeApp({ projectId: process.env.GCLOUD_PROJECT || "demo-jcr" });
const db = admin.firestore();

// A year of fake paid work so the Money screen has something to show.
const streets = ["Long Path Ct", "SE 10th St", "N Tomahawk St", "Rosemary St", "W Lawson Cir", "E Wassall Ct"];
const extraPaid = [];
for (let m = 1; m <= 11; m++) {
  for (let k = 0; k < 2; k++) {
    const b = k ? old.builders[1] : old.builders[0];
    const n = 2100 + m * 2 + k;
    extraPaid.push({
      _id: `x${m}_${k}`, id: Number(`9${m}${k}`), builder: b.id, invoiceNum: `${b.prefix}${k ? String(m).padStart(3, "0") : n}`,
      address: `${1100 + m * 6}/${1102 + m * 6 - 1100} ${streets[(m + k) % streets.length]}`, city: k ? "Wichita, KS 67235" : "Newton, KS 67114",
      jobType: "duplex", amount: 2200 + ((m * 731 + k * 417) % 2600) + (k ? 0.5 : 0), lineItems: [], notes: "",
      dateInvoiced: `${m}/${3 + k * 9}/26`, datePaid: `${m}/${20 + k * 3 > 28 ? 28 : 20 + k * 3}/26`,
    });
  }
}

const data = { ...old, paid: [...old.paid, ...extraPaid] };
const batch = db.batch();
for (const name of ["builders", "invoices", "paid", "floorPlans", "lineItemPresets", "lineItemCategories", "savedAddresses"]) {
  for (const d of data[name]) { const { _id, ...rest } = d; batch.set(db.collection(name).doc(String(_id)), rest); }
}
batch.set(db.doc("prices/default"), data.prices);
await batch.commit();

const profile = { businessName: "Sample Flooring LLC", ownerName: "Sam Sample", addressLine: "100 Example Ave", cityLine: "Wichita, KS 67204", email: "billing@example.com", phone: "316-555-0100" };
await run({ db, companyId: "demo", ownerEmail: "owner@example.com", profile, write: true });
process.exit(0);
