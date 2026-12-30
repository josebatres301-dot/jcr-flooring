// Sign-in with Google, and which company the signed-in person belongs to.
import { useEffect, useState } from "react";
import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signInWithRedirect, getRedirectResult, signInWithCredential, signOut as fbSignOut } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { auth, db, USE_EMULATORS } from "./firebase";

const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: "select_account" });

// Home-screen apps on iPhone can't open popups; they use a full-page redirect.
const standalone = () => window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone === true;

// Browsers built into other apps may not have popups at all.
const noPopups = () => typeof window.open !== "function";

// Browsers inside other apps often block what Google sign-in needs, and Firebase
// only reports that as "internal-error". Say what to do instead.
const BLOCKED = ["auth/internal-error", "auth/web-storage-unsupported", "auth/operation-not-supported-in-this-environment"];
export const signInMessage = e => (BLOCKED.includes(e.code)
  ? "Sign-in couldn't finish in this browser. Open this page in Safari or Chrome and try again."
  : e.message);

export async function signInWithGoogle() {
  if (standalone() || noPopups()) return signInWithRedirect(auth, provider);
  try {
    await signInWithPopup(auth, provider);
  } catch (e) {
    if (["auth/popup-blocked", "auth/operation-not-supported-in-this-environment", "auth/cancelled-popup-request"].includes(e.code)) return signInWithRedirect(auth, provider);
    if (e.code === "auth/popup-closed-by-user") return;
    throw e;
  }
}

// Emulator only: sign in as a test account without Google.
export function signInForTesting(email = "owner@example.com") {
  if (!USE_EMULATORS) throw new Error("Testing sign-in is only available with the emulators.");
  const token = JSON.stringify({ sub: email, email, email_verified: true });
  return signInWithCredential(auth, GoogleAuthProvider.credential(token));
}

export const signOut = () => fbSignOut(auth);

// { state: "loading" | "signedOut" | "noAccess" | "ready", user, companyId, role, error }
export function useSession() {
  const [s, setS] = useState({ state: "loading" });
  useEffect(() => {
    getRedirectResult(auth).catch(e => setS({ state: "signedOut", error: signInMessage(e) }));
    return onAuthStateChanged(auth, async user => {
      if (!user) return setS(prev => ({ state: "signedOut", error: prev.error }));
      if (!user.emailVerified) return setS({ state: "noAccess", user, reason: "unverified" });
      try {
        const m = await getDoc(doc(db, "memberships", user.email.toLowerCase()));
        if (!m.exists()) return setS({ state: "noAccess", user });
        setS({ state: "ready", user, companyId: m.data().companyId, role: m.data().role || "member" });
      } catch (e) {
        setS({ state: "noAccess", user, error: e.message });
      }
    });
  }, []);
  return s;
}
