// Preview and send. The invoices are already saved; the server gives them
// their numbers and emails the customer's address on file.
import React, { useEffect, useState } from "react";
import { useData } from "../../data/store";
import { sendInvoices, previewPdf } from "../../data/api";
import { Sheet, Field, Money, Check, useToast } from "../../ui/kit";
import { predictNumber, totalOf, isDraftLike } from "../../logic/invoices";
import { invoiceRows } from "../../shared/lines";
import { formatShortDate } from "../../shared/dates";

export function PdfPreview({ invoiceId, offset = 0, title, onClose }) {
  const [url, setUrl] = useState(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let u, live = true;
    previewPdf(invoiceId, offset).then(x => { u = x; if (live) setUrl(x); }, e => live && setErr(e.message));
    return () => { live = false; if (u) URL.revokeObjectURL(u); };
  }, [invoiceId, offset]);
  return (
    <Sheet title={title || "Preview"} onClose={onClose} wide actions={url && <a className="btn small" href={url} target="_blank" rel="noreferrer">Open</a>}>
      {err ? <div className="banner bad">{err}</div> : url ? <iframe className="pdf" title="Invoice PDF" src={url} /> : <div className="empty">Building the PDF…</div>}
    </Sheet>
  );
}

export default function SendSheet({ ids, resend = false, onClose, onSent, beforeSend }) {
  const data = useData();
  const toast = useToast();
  const first = data.invoicesById[ids[0]];
  const customer = data.customersById[first?.customerId];
  // Other drafts for the same customer can go in the same email.
  const others = resend ? [] : data.invoices.filter(i => isDraftLike(i) && i.customerId === first?.customerId && !ids.includes(i.id) && invoiceRows(i.lines, i.units).length);
  const [picked, setPicked] = useState(ids);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [preview, setPreview] = useState(null);

  const list = [...ids, ...others.map(o => o.id)].map(id => data.invoicesById[id]).filter(Boolean);
  const chosen = list.filter(i => picked.includes(i.id));
  // Predicted numbers, in the order they'll be given.
  let n = 0;
  const numberFor = inv => inv.number || predictNumber(customer, data.counters[inv.customerId], n++);
  const numbers = Object.fromEntries(chosen.map(i => [i.id, numberFor(i)]));
  const offsets = {}; let k = 0;
  chosen.forEach(i => { if (!i.number) offsets[i.id] = k++; });
  const emails = String(customer?.email || "").split(/[,;]\s*/).filter(Boolean);
  const total = chosen.reduce((s, i) => s + totalOf(i), 0);

  const send = async () => {
    setErr(""); setBusy(true);
    try {
      await beforeSend?.();
      const r = await sendInvoices(chosen.map(i => i.id), { message, resend });
      toast(`Sent ${r.numbers.join(", ")} to ${r.to.join(", ")}`);
      onSent?.(r);
    } catch (e) { setErr(e.message); setBusy(false); }
  };

  if (!first) return null;
  return (
    <Sheet title={resend ? "Resend" : "Preview & send"} onClose={onClose}>
      <div className="card pad stack tight">
        <div className="tiny">To</div>
        {customer ? (
          emails.length ? <div className="strong">{customer.name} · {emails.join(", ")}</div>
            : <div className="banner warn small">{customer.name} has no email on file. Add one on their customer page first.</div>
        ) : <div className="banner warn small">Pick who the invoice is for first.</div>}
        <div className="hint">Invoices only go to the email saved on the customer.</div>
      </div>

      <div className="stack tight">
        <div className="tiny">{list.length > 1 ? "In this email" : "Invoice"}</div>
        <div className="list">
          {list.map(inv => (
            <div key={inv.id} className="item static">
              {list.length > 1 && <button className="btn ghost" style={{ padding: 0, minHeight: 32 }} onClick={() => setPicked(p => (p.includes(inv.id) ? p.filter(x => x !== inv.id) : [...p, inv.id]))} aria-label="Include in this email" aria-pressed={picked.includes(inv.id)}><Check on={picked.includes(inv.id)} /></button>}
              <div className="grow">
                <div className="title">{numbers[inv.id] || inv.number || "Draft"}{!picked.includes(inv.id) && <span className="faint small"> · not in this email</span>}{!inv.number && numbers[inv.id] && <span className="faint small"> when sent</span>}</div>
                <div className="sub ellipsis">{inv.job?.address || "No job site"} · {formatShortDate(inv.date)}{(inv.receipts || []).length ? ` · ${inv.receipts.length} receipt${inv.receipts.length === 1 ? "" : "s"}` : ""}</div>
              </div>
              <div className="right">
                <Money cents={totalOf(inv)} className="strong" />
                <div><button className="btn ghost small" style={{ padding: 0, minHeight: 30 }} disabled={!picked.includes(inv.id)} onClick={() => setPreview(inv)}>Preview PDF</button></div>
              </div>
            </div>
          ))}
        </div>
      </div>

      <Field label="Message (optional)">
        <textarea className="input" value={message} onChange={e => setMessage(e.target.value)} placeholder="Added above the invoice list in the email" />
      </Field>

      {err && <div className="banner bad small">{err}</div>}
      <button className="btn primary block" disabled={busy || !chosen.length || !emails.length} onClick={send}>
        {busy ? "Sending…" : <>Send {chosen.length > 1 ? `${chosen.length} invoices` : numbers[chosen[0]?.id] || ""} · <Money cents={total} /></>}
      </button>
      {preview && <PdfPreview invoiceId={preview.id} offset={offsets[preview.id] || 0} title={numbers[preview.id]} onClose={() => setPreview(null)} />}
    </Sheet>
  );
}
