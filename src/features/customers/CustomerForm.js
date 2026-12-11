import React, { useState } from "react";
import { useData } from "../../data/store";
import { saveDoc, removeDoc } from "../../data/repo";
import { Sheet, Field, useToast } from "../../ui/kit";
import { predictNumber } from "../../logic/invoices";

const COLORS = ["#2F5D8A", "#1F6B3A", "#B4530A", "#7A3E9D", "#A12A1B", "#0E7C86", "#5E6470"];
const validEmails = s => String(s || "").split(/[,;]\s*/).map(x => x.trim()).filter(Boolean).every(e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));

export default function CustomerForm({ id, initial = {}, title, onClose, onSaved }) {
  const data = useData();
  const toast = useToast();
  const existing = id ? data.customersById[id] : null;
  const [c, setC] = useState(() => ({ name: "", billTo: "", email: "", prefix: "", firstNumber: 1, numberPad: 3, color: COLORS[data.customers.length % COLORS.length], ...existing, ...initial }));
  const [err, setErr] = useState("");
  const set = (k, v) => setC(x => ({ ...x, [k]: v }));
  const counter = id ? data.counters[id] || 0 : 0;
  const hasInvoices = id && data.invoices.some(i => i.customerId === id);
  const prefixTaken = data.customers.some(x => x.id !== id && x.prefix && x.prefix.toUpperCase() === String(c.prefix).toUpperCase());

  const save = async () => {
    if (!c.name.trim()) return setErr("Enter a name.");
    if (c.email && !validEmails(c.email)) return setErr("Check the email address. Separate several with commas.");
    if (prefixTaken) return setErr("Another customer already uses that prefix.");
    const doc = { name: c.name.trim(), billTo: (c.billTo || c.name).trim(), email: c.email.trim(), prefix: c.prefix.trim().toUpperCase(), firstNumber: Math.max(1, parseInt(c.firstNumber, 10) || 1), numberPad: c.numberPad || 3, color: c.color };
    const newId = await saveDoc(data.companyId, "customers", id || null, doc);
    toast(id ? "Customer saved" : `Added ${doc.name}`);
    onSaved?.(newId);
  };
  const remove = async () => {
    if (!window.confirm(`Delete ${existing.name}? Their floor plans stay but won't show for anyone.`)) return;
    await removeDoc(data.companyId, "customers", id);
    onClose?.();
    window.location.hash = "#/customers";
  };

  return (
    <Sheet title={title || (id ? "Edit customer" : "New customer")} onClose={onClose}>
      <Field label="Name"><input className="input" autoFocus={!id} value={c.name} onChange={e => set("name", e.target.value)} placeholder="Who you deal with" /></Field>
      <Field label="Bill to (printed on the invoice)"><input className="input" value={c.billTo} onChange={e => set("billTo", e.target.value)} placeholder={c.name || "Company name"} /></Field>
      <Field label="Invoice email" hint="Invoices are only ever sent here. Separate several addresses with commas.">
        <input className="input" type="email" multiple value={c.email} onChange={e => set("email", e.target.value)} placeholder="billing@example.com" />
      </Field>
      <div className="row" style={{ alignItems: "flex-start" }}>
        <div style={{ width: 120 }}><Field label="Prefix"><input className="input" value={c.prefix} onChange={e => set("prefix", e.target.value)} placeholder="AB" maxLength={6} /></Field></div>
        <div className="grow"><Field label="Start numbering at" hint={id ? `Next: ${predictNumber({ ...c, firstNumber: parseInt(c.firstNumber, 10) || 1 }, counter)}. Numbers only go up.` : `First: ${predictNumber({ ...c, firstNumber: parseInt(c.firstNumber, 10) || 1 }, 0)}`}>
          <input className="input num" inputMode="numeric" value={c.firstNumber} onChange={e => set("firstNumber", e.target.value)} />
        </Field></div>
      </div>
      <div className="field"><span>Color</span>
        <div className="row wrap">{COLORS.map(col => <button key={col} aria-label={`Color ${col}`} aria-pressed={c.color === col} onClick={() => set("color", col)} style={{ width: 32, height: 32, borderRadius: 99, background: col, border: c.color === col ? "3px solid var(--ink)" : "3px solid transparent", cursor: "pointer" }} />)}</div>
      </div>
      {err && <div className="banner bad small">{err}</div>}
      <div className="row">
        {id && !hasInvoices && <button className="btn danger" onClick={remove}>Delete</button>}
        <div className="grow" />
        <button className="btn primary" onClick={save}>Save</button>
      </div>
    </Sheet>
  );
}
