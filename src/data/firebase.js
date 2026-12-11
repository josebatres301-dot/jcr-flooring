// Firebase setup. With REACT_APP_USE_EMULATORS=true the app talks to the local
// emulators (fake data) instead of the real project.
import { initializeApp } from "firebase/app";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, connectFirestoreEmulator, memoryLocalCache } from "firebase/firestore";
import { getStorage, connectStorageEmulator } from "firebase/storage";
import { getAuth, connectAuthEmulator } from "firebase/auth";

export const USE_EMULATORS = process.env.REACT_APP_USE_EMULATORS === "true";

const config = USE_EMULATORS
  ? { apiKey: "demo-key", authDomain: "demo-jcr.firebaseapp.com", projectId: "demo-jcr", storageBucket: "demo-jcr.appspot.com", appId: "demo" }
  : {
      apiKey: process.env.REACT_APP_FIREBASE_API_KEY,
      authDomain: process.env.REACT_APP_FIREBASE_AUTH_DOMAIN,
      projectId: process.env.REACT_APP_FIREBASE_PROJECT_ID,
      storageBucket: process.env.REACT_APP_FIREBASE_STORAGE_BUCKET,
      messagingSenderId: process.env.REACT_APP_FIREBASE_MESSAGING_SENDER_ID,
      appId: process.env.REACT_APP_FIREBASE_APP_ID,
    };

export const app = initializeApp(config);

// Writes are kept on the device first, so a draft survives a dropped signal,
// a closed tab or a phone call, and syncs when the connection is back.
let cache;
try { cache = persistentLocalCache({ tabManager: persistentMultipleTabManager() }); } catch { cache = memoryLocalCache(); }
export const db = initializeFirestore(app, { localCache: cache, ignoreUndefinedProperties: true });
export const storage = getStorage(app);
export const auth = getAuth(app);

if (USE_EMULATORS) {
  const host = window.location.hostname;
  connectFirestoreEmulator(db, host, 8085);
  connectStorageEmulator(storage, host, 9199);
  connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
}
