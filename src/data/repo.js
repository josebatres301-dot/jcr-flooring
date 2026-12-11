// Every write the app makes. Each document carries its companyId; the
// security rules check it.
import { collection, deleteDoc, doc, setDoc, updateDoc, writeBatch } from "firebase/firestore";
import { ref, uploadBytes, deleteObject } from "firebase/storage";
import { db, storage, auth } from "./firebase";
import { todayISO } from "../shared/dates";
import { paymentPatch } from "../logic/invoices";

const now = () => new Date().toISOString();
const me = () => auth.currentUser?.email || "";
const C = (cid, ...p) => doc(db, "companies", cid, ...p);
export const newDocId = (cid, coll) => doc(collection(db, "companies", cid, coll)).id;

// ── Invoices ────────────────────────────────────────────────────────────────
export async function createDraft(cid, init = {}) {
  const id = newDocId(cid, "invoices");
  const data = {
    companyId: cid, status: "draft", number: null, numberSeq: null,
    customerId: "", job: { address: "", city: "" }, units: [{ id: "u1", label: "Unit 1" }], unitsAuto: true,
    date: todayISO(), lines: [], notes: "", receipts: [], templateName: null, templateId: null,
    paidCents: 0, createdAt: now(), updatedAt: now(), createdBy: me(), events: [{ type: "created", at: now(), by: me() }],
    ...init,
  };
  setDoc(C(cid, "invoices", id), data).catch(e => console.error("draft not saved", e)); // resolves when the server has it; the device copy is immediate
  return id;
}

export const saveInvoice = (cid, id, patch) => updateDoc(C(cid, "invoices", id), { ...patch, companyId: cid, updatedAt: now() });
export const deleteDraft = (cid, id) => deleteDoc(C(cid, "invoices", id));

export function setStatus(cid, inv, status, extra = {}) {
  return updateDoc(C(cid, "invoices", inv.id), {
    status, ...extra, companyId: cid, updatedAt: now(),
    events: [...(inv.events || []), { type: status === "void" ? "voided" : `marked_${status}`, at: now(), by: me() }],
  });
}

// ── Payments ────────────────────────────────────────────────────────────────
// One payment can cover several invoices. Saved together, so totals never
// disagree.
export async function recordPayment(cid, { customerId, date, amountCents, method, reference, note, allocations }, invoicesById) {
  const id = newDocId(cid, "moneyIn");
  const b = writeBatch(db);
  b.set(C(cid, "moneyIn", id), { companyId: cid, customerId, date, amountCents, method: method || "", reference: reference || "", note: note || "", allocations, createdAt: now(), createdBy: me() });
  for (const a of allocations) {
    const inv = invoicesById[a.invoiceId];
    b.update(C(cid, "invoices", inv.id), { ...paymentPatch(inv, a.amountCents, date), companyId: cid, updatedAt: now(), events: [...(inv.events || []), { type: "payment", at: now(), by: me(), amountCents: a.amountCents, paymentId: id }] });
  }
  await b.commit();
  return id;
}

export async function deletePayment(cid, payment, invoicesById) {
  const b = writeBatch(db);
  for (const a of payment.allocations || []) {
    const inv = invoicesById[a.invoiceId];
    if (!inv) continue;
    b.update(C(cid, "invoices", inv.id), { ...paymentPatch(inv, a.amountCents, payment.date, -1), companyId: cid, updatedAt: now(), events: [...(inv.events || []), { type: "payment_removed", at: now(), by: me(), amountCents: a.amountCents, paymentId: payment.id }] });
  }
  b.delete(C(cid, "moneyIn", payment.id));
  await b.commit();
}

// ── Settings-like collections ───────────────────────────────────────────────
export async function saveDoc(cid, coll, id, data) {
  const docId = id || newDocId(cid, coll);
  await setDoc(C(cid, coll, docId), { ...data, companyId: cid, updatedAt: now() }, { merge: true });
  return docId;
}
export const removeDoc = (cid, coll, id) => deleteDoc(C(cid, coll, id));
export const saveProfile = (cid, patch) => setDoc(C(cid, "settings", "profile"), { ...patch, companyId: cid }, { merge: true });

// ── Files ───────────────────────────────────────────────────────────────────
// Phone photos are shrunk before upload (receipts don't need 12 megapixels).
async function shrinkImage(file, max = 2000) {
  if (!/^image\/(jpeg|png|webp|heic)/.test(file.type) || file.size < 1_500_000) return file;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * k); canvas.height = Math.round(bmp.height * k);
    canvas.getContext("2d").drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(r => canvas.toBlob(r, "image/jpeg", 0.85));
    return blob ? new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
  } catch { return file; }
}

export async function uploadReceipt(cid, invoiceId, file) {
  const f = await shrinkImage(file);
  if (!/^(image\/|application\/pdf$)/.test(f.type)) throw new Error("Receipts can be photos or PDFs.");
  if (f.size > 15 * 1024 * 1024) throw new Error("That file is over 15 MB.");
  const safe = f.name.replace(/[^\w.-]+/g, "_").slice(-60);
  const path = `companies/${cid}/receipts/${invoiceId}/${Date.now()}-${safe}`;
  await uploadBytes(ref(storage, path), f, { contentType: f.type });
  return { path, name: f.name.replace(/\.\w+$/, "") || "Receipt" };
}

export const deleteFile = path => deleteObject(ref(storage, path)).catch(() => {});

export async function uploadLogo(cid, file) {
  if (!/^image\/(png|jpeg)$/.test(file.type)) throw new Error("The logo must be a PNG or JPG.");
  const path = `companies/${cid}/branding/logo-${Date.now()}.${file.type === "image/png" ? "png" : "jpg"}`;
  await uploadBytes(ref(storage, path), file, { contentType: file.type });
  return path;
}
