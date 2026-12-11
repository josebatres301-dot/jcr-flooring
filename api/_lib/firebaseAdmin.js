// firebase-admin, set up once per function instance.
// FIREBASE_SERVICE_ACCOUNT: the service account JSON (or the same, base64).
// FIREBASE_STORAGE_BUCKET: e.g. my-project.appspot.com
const admin = require("firebase-admin");

function app() {
  if (admin.apps.length) return admin.app();
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  const options = { storageBucket: process.env.FIREBASE_STORAGE_BUCKET };
  if (raw) {
    const json = raw.trim().startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
    options.credential = admin.credential.cert(JSON.parse(json));
  } else {
    options.projectId = process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID; // emulator / local
  }
  return admin.initializeApp(options);
}

module.exports = {
  admin,
  db: () => app().firestore(),
  auth: () => app().auth(),
  bucket: () => app().storage().bucket(),
};
