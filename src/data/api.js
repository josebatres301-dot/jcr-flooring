// Calls to the server functions. Every call carries the signed-in person's
// Google login, which the server checks.
import { auth } from "./firebase";

async function post(path, body) {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error("You're signed out. Sign in again.");
  let res;
  try {
    res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  } catch {
    throw new Error("No connection. Nothing was sent; try again when you're back online.");
  }
  if (!res.ok) {
    let msg = `The server answered ${res.status}.`;
    try { msg = (await res.json()).error || msg; } catch {}
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  return res;
}

export async function sendInvoices(invoiceIds, { message = "", resend = false } = {}) {
  const res = await post("/api/send-invoice", { invoiceIds, message, resend });
  return res.json();
}

// Returns an object URL for the PDF; revoke it when done.
export async function previewPdf(invoiceId, offset = 0) {
  const res = await post("/api/preview-invoice", { invoiceId, offset });
  return URL.createObjectURL(await res.blob());
}
