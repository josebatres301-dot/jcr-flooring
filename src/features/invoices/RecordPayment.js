// Record one payment (a check, a transfer) against one or more invoices.
import React, { useMemo, useState } from "react";
import { useData } from "../../data/store";
import { recordPayment } from "../../data/repo";
import { Sheet, Field, Money, Check, useToast } from "../../ui/kit";
import { balanceCents, allocate } from "../../logic/invoices";
import { toCents } from "../../shared/money";
import { todayISO, formatShortDate } from "../../shared/dates";

export default function RecordPayment({ customerId: initialCustomer, invoiceIds = [], onClose, onDone }) {
  const data = useData();
  const toast = useToast();
  const [customerId, setCustomerId] = useState(initialCustomer || "");
  const open = useMemo(() => data.invoices.filter(i => i.customerId === customerId && balanceCents(i) > 0)
    .sort((a, b) => String(a.date).localeCompare(String(b.date))), [data.invoices, customerId]);
  const [picked, setPicked] = useState(() => (invoiceIds.length ? invoiceIds : []));
  const pickedInvs = open.filter(i => picked.includes(i.id));
  const pickedOwed = pickedInvs.reduce((s, i) => s + balanceCents(i), 0);
  const [amount, setAmount] = useState(() => {
    const owed = data.invoices.filter(i => invoiceIds.includes(i.id)).reduce((s, i) => s + balanceCents(i), 0);
    return owed ? (owed / 100).toFixed(2) : "";
  });
  const [date, setDate] = useState(todayISO());
  const [method, setMethod] = useState("Check");
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const cents = toCents(amount);
  // Picked invoices are paid in the order shown (oldest first); with none
  // picked, the payment fills the oldest open invoices.
  const { allocations, unappliedCents } = allocate(cents, pickedInvs.length ? pickedInvs : open);
  const togglePick = inv => {
    const next = picked.includes(inv.id) ? picked.filter(x => x !== inv.id) : [...picked, inv.id];
    setPicked(next);
    const owed = open.filter(i => next.includes(i.id)).reduce((s, i) => s + balanceCents(i), 0);
    setAmount(owed ? (owed / 100).toFixed(2) : "");
  };

  const save = async () => {
    setErr("");
    if (!customerId) return setErr("Pick who paid.");
    if (cents <= 0) return setErr("Enter the amount received.");
    if (unappliedCents > 0) return setErr(`That's ${(unappliedCents / 100).toFixed(2)} more than the ${pickedInvs.length ? "picked invoices" : "open invoices"} owe. Pick more invoices or lower the amount.`);
    setBusy(true);
    try {
      await recordPayment(data.companyId, { customerId, date, amountCents: cents, method, reference, allocations }, data.invoicesById);
      const paidOff = allocations.filter(a => a.amountCents >= balanceCents(data.invoicesById[a.invoiceId])).length;
      toast(`Payment saved${paidOff ? ` · ${paidOff} invoice${paidOff === 1 ? "" : "s"} paid` : ""}`);
      onDone?.();
    } catch (e) { setErr(e.message); setBusy(false); }
  };

  return (
    <Sheet title="Record payment" onClose={onClose}>
      {!initialCustomer && (
        <Field label="From">
          <select className="input" value={customerId} onChange={e => { setCustomerId(e.target.value); setPicked([]); setAmount(""); }}>
            <option value="">Pick a customer…</option>
            {data.customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
      )}
      <div className="row" style={{ alignItems: "flex-end" }}>
        <div className="grow"><Field label="Amount received"><input className="input num" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0.00" /></Field></div>
        <div style={{ width: 160 }}><Field label="Date"><input className="input" type="date" value={date} onChange={e => setDate(e.target.value)} /></Field></div>
      </div>
      <div className="row">
        <div style={{ width: 140 }}><Field label="Method">
          <select className="input" value={method} onChange={e => setMethod(e.target.value)}>
            {["Check", "Transfer", "Card", "Cash", "Other"].map(m => <option key={m}>{m}</option>)}
          </select>
        </Field></div>
        <div className="grow"><Field label="Reference"><input className="input" value={reference} onChange={e => setReference(e.target.value)} placeholder="Check # or note" /></Field></div>
      </div>

      {customerId && (
        <div className="stack tight">
          <div className="tiny">Applies to {pickedInvs.length ? "the picked invoices" : "the oldest open invoices"}</div>
          {open.length ? (
            <div className="list">
              {open.map(inv => {
                const a = allocations.find(x => x.invoiceId === inv.id);
                return (
                  <button key={inv.id} className="item" onClick={() => togglePick(inv)} aria-pressed={picked.includes(inv.id)}>
                    <Check on={picked.includes(inv.id)} />
                    <div className="grow">
                      <div className="title">{inv.number}</div>
                      <div className="sub ellipsis">{inv.job?.address} · {formatShortDate(inv.date)}</div>
                    </div>
                    <div className="right">
                      <Money cents={balanceCents(inv)} className="strong" />
                      {a && <div className="small" style={{ color: "var(--ok)" }}>{a.amountCents >= balanceCents(inv) ? "paid in full" : <>pays <Money cents={a.amountCents} /></>}</div>}
                    </div>
                  </button>
                );
              })}
            </div>
          ) : <div className="card empty small">Nothing open for this customer.</div>}
          {pickedInvs.length > 0 && cents > 0 && cents < pickedOwed && <div className="hint">Short by <Money cents={pickedOwed - cents} />: the last invoice stays open for the rest.</div>}
        </div>
      )}

      {err && <div className="banner bad small">{err}</div>}
      <button className="btn primary block" disabled={busy} onClick={save}>{busy ? "Saving…" : cents > 0 ? <>Save payment of <Money cents={cents} /></> : "Save payment"}</button>
    </Sheet>
  );
}
