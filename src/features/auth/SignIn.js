import React, { useState } from "react";
import { signInWithGoogle, signInForTesting, signInMessage, signOut } from "../../data/session";
import { USE_EMULATORS } from "../../data/firebase";

export default function SignIn({ session }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(session.error || "");
  const run = fn => async () => {
    setBusy(true); setErr("");
    try { await fn(); } catch (e) { setErr(signInMessage(e)); } finally { setBusy(false); }
  };

  if (session.state === "noAccess") {
    return (
      <div className="signin"><div className="card">
        <h1>No access yet</h1>
        <p className="muted">
          {session.reason === "unverified"
            ? "This Google account's email isn't verified."
            : <>You're signed in as <b>{session.user?.email}</b>, but that account isn't set up for this business. Ask the owner to add it, or sign in with a different Google account.</>}
        </p>
        {session.error && <div className="banner bad small">{session.error}</div>}
        <button className="btn block" onClick={() => signOut()}>Use a different account</button>
      </div></div>
    );
  }

  return (
    <div className="signin"><div className="card">
      <h1>Sign in</h1>
      <p className="muted">Use the Google account your business is set up with.</p>
      <button className="btn primary block" disabled={busy} onClick={run(signInWithGoogle)}>
        <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden><path fill="#fff" d="M44.5 20H24v8.5h11.8C34.7 33.9 30 37 24 37c-7.2 0-13-5.8-13-13s5.8-13 13-13c3.1 0 5.9 1.1 8.1 2.9l6.4-6.4C34.6 4.1 29.6 2 24 2 11.8 2 2 11.8 2 24s9.8 22 22 22c11 0 21-8 21-22 0-1.3-.2-2.7-.5-4z" /></svg>
        Continue with Google
      </button>
      {USE_EMULATORS && <button className="btn block" disabled={busy} onClick={run(() => signInForTesting())}>Test sign-in (local only)</button>}
      {err && <div className="banner bad small">{err}</div>}
    </div></div>
  );
}
