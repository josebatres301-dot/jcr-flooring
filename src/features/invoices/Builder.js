// One screen to build, edit, send and follow an invoice. Every change is
// saved as you go (on the device first, then to the server), so leaving the
// screen never loses work.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useData } from "../../data/store";
import { saveInvoice, deleteDraft, setStatus, saveDoc, uploadReceipt, deleteFile, createDraft } from "../../data/repo";
import { go } from "../../app/router";
import { Sheet, Field, Money, LazyInput, useToast, statusBadge } from "../../ui/kit";
import { invoiceTotalCents, invoiceRows, linesTotalCents, newId } from "../../shared/lines";
import { unitsFor, addUnit, unitLabelsFromAddress } from "../../shared/units";
import { formatShortDate } from "../../shared/dates";
import { predictNumber, balanceCents, ageDays, applyTemplate, clearTemplate, isEmptyDraft } from "../../logic/invoices";
import LineEditor from "./LineEditor";
import SendSheet, { PdfPreview } from "./SendSheet";
import RecordPayment from "./RecordPayment";
import CustomerForm from "../customers/CustomerForm";
import { getDownloadURL, ref } from "firebase/storage";
import { storage } from "../../data/firebase";

const cleanupTimers = {};

// Every unsaved change is also copied to this device's storage at once, so a
// reload or a closed tab in the same instant still can't lose it.
const backupKey = id => `invoice-backup:${id}`;
const readBackup = id => { try { return JSON.parse(localStorage.getItem(backupKey(id)) || "null"); } catch { return null; } };
const writeBackup = (id, patch) => { try { localStorage.setItem(backupKey(id), JSON.stringify({ at: new Date().toISOString(), patch })); } catch {} };
const clearBackup = id => { try { localStorage.removeItem(backupKey(id)); } catch {} };

const EDITABLE = ["customerId", "job", "units", "unitsAuto", "date", "lines", "notes", "receipts", "templateName", "templateId", "legacyTotalCents"];

// Local copy + debounced autosave.
function useAutosave(cid, id, remote) {
  const [inv, setInv] = useState(remote);
  const [state, setState] = useState("saved"); // saved | pending | saving | error
  const pending = useRef(null);
  const timer = useRef();
  const latest = useRef(remote);

  // Changes from another device show up when nothing is waiting to save here.
  useEffect(() => {
    if (!remote) return;
    if (!pending.current) { setInv(remote); latest.current = remote; }
    else latest.current = { ...remote, ...pending.current };
  }, [remote]);

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    const patch = pending.current;
    if (!patch) return;
    pending.current = null;
    setState("saving");
    try {
      await saveInvoice(cid, id, patch);
      if (!pending.current) clearBackup(id);
      setState(pending.current ? "pending" : "saved");
    } catch (e) {
      pending.current = { ...patch, ...(pending.current || {}) };
      setState("error");
      throw e;
    }
  }, [cid, id]);

  const change = useCallback(patchOrFn => {
    const cur = latest.current;
    if (!cur) return;
    const patch = typeof patchOrFn === "function" ? patchOrFn(cur) : patchOrFn;
    const next = { ...cur, ...patch };
    // Editing the lines of a copied old invoice: the total follows the lines from now on.
    if (cur.legacyTotalCents != null && ("lines" in patch || "units" in patch)) next.legacyTotalCents = null;
    const out = {};
    for (const k of EDITABLE) if (k in patch || (k === "legacyTotalCents" && next.legacyTotalCents !== cur.legacyTotalCents)) out[k] = next[k];
    out.totalCents = invoiceTotalCents(next);
    pending.current = { ...(pending.current || {}), ...out };
    writeBackup(id, { ...(readBackup(id)?.patch || {}), ...pending.current });
    latest.current = next;
    setInv(next);
    setState("pending");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => flush().catch(() => {}), 700);
  }, [flush, id]);

  // Put back changes that never reached the database (e.g. the page was
  // reloaded mid-save), unless the invoice was changed later somewhere else.
  const restored = useRef(false);
  useEffect(() => {
    if (!remote || restored.current) return;
    restored.current = true;
    const b = readBackup(id);
    if (!b) return;
    if (b.at > String(remote.updatedAt || "")) change(b.patch);
    else clearBackup(id);
  }, [remote, id, change]);

  // Save when the tab is hidden or closed, and when leaving the screen.
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === "hidden") flush().catch(() => {}); };
    const onUnload = e => { if (pending.current) { flush().catch(() => {}); e.preventDefault(); e.returnValue = ""; } };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("beforeunload", onUnload);
    return () => { document.removeEventListener("visibilitychange", onHide); window.removeEventListener("beforeunload", onUnload); };
  }, [flush]);

  return { inv, change, flush, state, latest };
}

function BillToSheet({ value, onPick, onClose }) {
  const data = useData();
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const list = data.customers.filter(c => `${c.name} ${c.billTo}`.toLowerCase().includes(q.toLowerCase()));
  if (adding) return <CustomerForm title="New customer" onClose={() => setAdding(false)} onSaved={id => onPick(id)} initial={{ name: q }} />;
  return (
    <Sheet title="Bill to" onClose={onClose}>
      {data.customers.length > 6 && <input className="input" autoFocus placeholder="Search customers" value={q} onChange={e => setQ(e.target.value)} />}
      <div className="list">
        {list.map(c => (
          <button key={c.id} className={`item ${c.id === value ? "hl" : ""}`} onClick={() => onPick(c.id)}>
            <span className="dot" style={{ background: c.color || "#8A8F98" }} />
            <div className="grow"><div className="title">{c.name}</div><div className="sub ellipsis">{c.billTo !== c.name ? `${c.billTo} · ` : ""}{c.email || "no email"}</div></div>
            {c.id === value && <span className="strong" style={{ color: "var(--accent)" }}>✓</span>}
          </button>
        ))}
      </div>
      <button className="btn block" onClick={() => setAdding(true)}>+ New customer</button>
    </Sheet>
  );
}

function UnitsSheet({ units, address, lines, onSave, onClose }) {
  const [list, setList] = useState(units);
  const fromAddr = unitLabelsFromAddress(address);
  const usedBy = id => lines.filter(l => l.appliesTo === id).length;
  return (
    <Sheet title="Units" onClose={() => onSave(list)}>
      <div className="hint" style={{ marginTop: -6 }}>Lines set to “Each” repeat for every unit. Unit names print in front of lines that apply to one unit.</div>
      {list.map((u, i) => (
        <div key={u.id} className="row">
          <input className="input grow" value={u.label} aria-label={`Unit ${i + 1} name`} onChange={e => setList(list.map(x => (x.id === u.id ? { ...x, label: e.target.value } : x)))} />
          <button className="btn danger small" disabled={list.length < 2} onClick={() => setList(list.filter(x => x.id !== u.id))}>Remove</button>
          {usedBy(u.id) > 0 && <span className="hint">{usedBy(u.id)} line{usedBy(u.id) > 1 ? "s" : ""}</span>}
        </div>
      ))}
      <div className="row wrap">
        <button className="btn" onClick={() => setList(addUnit(list))}>+ Add a unit</button>
        {fromAddr.length > 1 && <button className="btn" onClick={() => setList(unitsFor(address, fromAddr.length))}>Name from address ({fromAddr.join(", ")})</button>}
      </div>
      <div className="hint">Removing a unit moves its lines to “Whole job”.</div>
      <button className="btn primary block" onClick={() => onSave(list)}>Done</button>
    </Sheet>
  );
}

function Receipts({ inv, change, cid }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [urls, setUrls] = useState({});
  useEffect(() => {
    (inv.receipts || []).forEach(r => {
      if (r.url || urls[r.path]) return;
      getDownloadURL(ref(storage, r.path)).then(u => setUrls(x => ({ ...x, [r.path]: u })), () => {});
    });
  }, [inv.receipts]); // eslint-disable-line react-hooks/exhaustive-deps
  const add = async files => {
    setBusy(true);
    try {
      const added = [];
      for (const f of files) added.push(await uploadReceipt(cid, inv.id, f));
      change(cur => ({ receipts: [...(cur.receipts || []), ...added] }));
    } catch (e) { toast(e.message); } finally { setBusy(false); }
  };
  const remove = r => {
    change(cur => ({ receipts: (cur.receipts || []).filter(x => x !== r && (x.path ? x.path !== r.path : x.url !== r.url)) }));
    if (r.path) deleteFile(r.path);
  };
  return (
    <div className="stack tight">
      <div className="tiny">Receipts (attached to the email)</div>
      {(inv.receipts || []).map((r, i) => (
        <div key={r.path || r.url || i} className="row">
          <a className="grow ellipsis small" href={r.url || urls[r.path]} target="_blank" rel="noreferrer">{r.name || `Receipt ${i + 1}`}</a>
          <button className="btn ghost small danger" onClick={() => remove(r)}>Remove</button>
        </div>
      ))}
      <label className="btn small" style={{ alignSelf: "flex-start" }}>
        {busy ? "Uploading…" : "+ Add receipt"}
        <input type="file" accept="image/*,application/pdf" multiple hidden disabled={busy} onChange={e => { add([...e.target.files]); e.target.value = ""; }} />
      </label>
    </div>
  );
}

function StatusPanel({ inv, onPay, onResend, onSend, onPreview }) {
  const data = useData();
  const bal = balanceCents(inv);
  const last = [...(inv.events || [])].reverse().find(e => e.type === "sent" || e.type === "resent");
  const failed = [...(inv.events || [])].reverse().find(e => e.type === "send_failed");
  const pays = data.payments.filter(p => (p.allocations || []).some(a => a.invoiceId === inv.id));
  const linesCents = linesTotalCents(inv.lines, inv.units);
  return (
    <div className="card pad stack">
      <div className="row between">
        <div className="row">{statusBadge(inv, bal, ageDays(inv))}<span className="small muted">
          {inv.status === "unsent" && "Numbered, but the email didn't go out."}
          {inv.status === "sent" && (last ? `Sent ${formatShortDate(last.at.slice(0, 10))}${last.to ? ` to ${last.to.join(", ")}` : ""}` : inv.legacy ? "Copied from the old app" : "Sent")}
          {inv.status === "paid" && `Paid ${formatShortDate(inv.paidOn) || ""}`}
          {inv.status === "void" && "Void: not counted anywhere."}
        </span></div>
        {inv.status === "sent" && <Money cents={bal} className="strong" />}
      </div>
      {inv.status === "unsent" && failed && <div className="banner bad small">{failed.error}</div>}
      {inv.legacyTotalCents != null && inv.legacyTotalCents !== linesCents && invoiceRows(inv.lines, inv.units).length > 0 && (
        <div className="banner warn small">The total (<Money cents={inv.legacyTotalCents} />) was changed in the old app without changing the lines (<Money cents={linesCents} />). It keeps that total until you edit a line.</div>
      )}
      {pays.length > 0 && (
        <div className="stack tight">
          {pays.map(p => <div key={p.id} className="row between small"><span>{formatShortDate(p.date)} · {[p.method, p.reference].filter(Boolean).join(" ") || "Payment"}</span><Money cents={(p.allocations.find(a => a.invoiceId === inv.id) || {}).amountCents} /></div>)}
        </div>
      )}
      <div className="row wrap">
        {inv.status === "unsent" && <button className="btn primary small" onClick={onSend}>Send again</button>}
        {inv.status === "sent" && <button className="btn primary small" onClick={onPay}>Record payment</button>}
        {inv.number && inv.status !== "void" && <button className="btn small" onClick={onPreview}>View PDF</button>}
        {(inv.status === "sent" || inv.status === "paid") && <button className="btn small" onClick={onResend}>Resend</button>}
      </div>
    </div>
  );
}

export default function Builder({ id, query }) {
  const data = useData();
  const toast = useToast();
  const remote = data.invoicesById[id];
  const cid = data.companyId;
  const { inv, change, flush, state, latest } = useAutosave(cid, id, remote);
  const [sheet, setSheet] = useState(null); // billto | units | send | resend | pay | preview | more
  const leaving = useRef(false);

  // Leaving: save, and throw away a draft that was never filled in. The
  // clean-up waits a moment and is cancelled if the screen comes straight back.
  useEffect(() => {
    clearTimeout(cleanupTimers[id]);
    const latestRef = latest; // read at clean-up time on purpose: the newest copy
    return () => {
      if (leaving.current) return;
      flush().catch(() => {});
      cleanupTimers[id] = setTimeout(() => {
        const cur = latestRef.current;
        if (cur && isEmptyDraft(cur) && !window.location.hash.includes(id)) deleteDraft(cid, id).catch(() => {});
      }, 1500);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // A new invoice started from a customer's page.
  useEffect(() => {
    if (query.customer && inv && !inv.customerId && inv.status === "draft") change({ customerId: query.customer });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const customer = data.customersById[inv?.customerId];
  const plans = useMemo(() => data.templates.filter(t => !t.customerId || t.customerId === inv?.customerId)
    .sort((a, b) => (a.customerId ? 0 : 1) - (b.customerId ? 0 : 1) || String(a.name).localeCompare(String(b.name))), [data.templates, inv?.customerId]);

  if (!inv) {
    return <div className="page"><div className="topbar"><a className="back" href="#/invoices">‹ Invoices</a></div><div className="card empty">This invoice doesn't exist (it may have been an empty draft that was cleaned up).</div></div>;
  }

  const isDraft = inv.status === "draft" || inv.status === "unsent";
  const total = invoiceTotalCents(inv);
  const units = inv.units?.length ? inv.units : [{ id: "u1", label: "Unit 1" }];
  const printedCount = invoiceRows(inv.lines, units).length;
  const savedAddr = data.addresses.find(a => a.street.trim().toLowerCase() === (inv.job?.address || "").trim().toLowerCase());

  const setAddress = street => change(cur => {
    const job = { ...cur.job, address: street };
    const known = data.addresses.find(a => a.street.trim().toLowerCase() === street.trim().toLowerCase());
    if (known && !job.city) job.city = known.city;
    const patch = { job };
    if (cur.unitsAuto !== false) {
      const n = unitLabelsFromAddress(street).length;
      patch.units = unitsFor(street, n > 1 ? n : (cur.units || []).length || 1);
    }
    return patch;
  });

  const pickPlan = t => {
    if (inv.templateId === t.id) return change(cur => clearTemplate(cur));
    const before = { lines: inv.lines, units: inv.units, templateName: inv.templateName, templateId: inv.templateId };
    change(cur => ({ ...applyTemplate(cur, t), unitsAuto: true }));
    toast(`Filled from ${t.name}`, { label: "Undo", run: () => change(before) });
  };

  const openSend = async kind => {
    try { await flush(); } catch (e) { return toast(`Couldn't save: ${e.message}`); }
    setSheet(kind);
  };

  const duplicate = async () => {
    await flush().catch(() => {});
    const copyLines = (inv.lines || []).filter(l => l.fixedAmountCents == null).map(l => ({ ...l, id: newId() }));
    const newIdv = await createDraft(cid, { customerId: inv.customerId, units: units.map(u => ({ ...u })), lines: copyLines, templateName: inv.templateName || null, templateId: inv.templateId || null });
    go(`invoices/${newIdv}`);
  };

  const removeDraft = async () => {
    leaving.current = true;
    await deleteDraft(cid, inv.id);
    toast("Draft deleted");
    go("invoices", { replace: true });
  };

  const voidIt = async () => {
    if (!window.confirm(`Void ${inv.number}? It stays in your records, marked void, and stops counting as owed.`)) return;
    await flush().catch(() => {});
    await setStatus(cid, inv, "void");
    setSheet(null);
  };

  const saveBadge = state === "error" ? <span className="badge bad">Not saved · retrying</span>
    : state !== "pending" && !navigator.onLine ? <span className="badge warn">Saved on this device</span>
    : state === "saved" ? <span className="badge ok">{isDraft ? "Draft saved" : "Saved"}</span>
    : <span className="badge">Saving…</span>;

  return (
    <div className="page with-footer">
      <div className="topbar">
        <a className="back" href="#/invoices">‹ Invoices</a>
        <div className="strong">{inv.number || "New invoice"}</div>
        {saveBadge}
      </div>

      {!isDraft || inv.status === "unsent" ? (
        <StatusPanel inv={inv} onPay={() => setSheet("pay")} onResend={() => openSend("resend")} onSend={() => openSend("send")} onPreview={() => openSend("preview")} />
      ) : null}

      <div className="card pad stack">
        <div className="row between" style={{ alignItems: "flex-start" }}>
          <div className="grow">
            <div className="tiny">Bill to</div>
            <button className="btn ghost" style={{ padding: 0, minHeight: 32, color: "var(--ink)", fontSize: 15 }} onClick={() => setSheet("billto")} disabled={!!inv.number}>
              {customer ? customer.name : <span style={{ color: "var(--link)" }}>Pick a customer</span>}{!inv.number && " ▾"}
            </button>
          </div>
          <div className="right">
            <div className="tiny">Number</div>
            <div className="small strong" style={{ color: inv.number ? "var(--ink)" : "var(--muted)", paddingTop: 6 }}>
              {inv.number || (customer ? `${predictNumber(customer, data.counters[customer.id])} when sent` : "Given when sent")}
            </div>
          </div>
        </div>
        <div className="stack tight">
          <div className="tiny">Job site</div>
          <LazyInput className="input" list="saved-addresses" placeholder="Street address" value={inv.job?.address || ""} onCommit={setAddress} aria-label="Street address" />
          <datalist id="saved-addresses">{data.addresses.map(a => <option key={a.id} value={a.street}>{a.city}</option>)}</datalist>
          <div className="row">
            <LazyInput className="input grow" placeholder="City, state ZIP" value={inv.job?.city || ""} onCommit={city => change(cur => ({ job: { ...cur.job, city } }))} aria-label="City" />
            {inv.job?.address && !savedAddr && (
              <button className="btn small" onClick={async () => { await saveDoc(cid, "addresses", null, { street: inv.job.address.trim(), city: inv.job.city || "" }); toast("Address saved"); }}>Save address</button>
            )}
          </div>
        </div>
        <div className="row between wrap">
          <div className="row wrap" style={{ gap: 6 }}>
            <span className="tiny">Units</span>
            {units.map(u => <button key={u.id} className="chip soft" onClick={() => setSheet("units")}>{u.label}</button>)}
            <button className="chip soft dashed" aria-label="Add or rename units" onClick={() => setSheet("units")}>{units.length > 1 ? "Edit" : "+"}</button>
          </div>
          <input className="input" type="date" style={{ width: 160, minHeight: 36, padding: "4px 8px", fontSize: 14 }} value={inv.date || ""} onChange={e => change({ date: e.target.value })} aria-label="Invoice date" />
        </div>
      </div>

      {plans.length > 0 && (
        <div className="stack tight">
          <div className="tiny section-label">{customer ? `${customer.name}'s floor plans` : "Floor plans"}: tap to fill</div>
          <div className="row wrap" style={{ gap: 6 }}>
            {plans.map(t => (
              <button key={t.id} className={`chip ${inv.templateId === t.id ? "on" : ""}`} onClick={() => pickPlan(t)}>
                {inv.templateId === t.id ? "✓ " : ""}{t.name}{t.unitCount > 1 ? <span className="faint small"> ×{t.unitCount}</span> : null}
              </button>
            ))}
          </div>
        </div>
      )}

      <LineEditor lines={inv.lines || []} units={units} sourceName={inv.templateName} onChange={lines => change({ lines })}
        emptyText={plans.length ? "Tap a floor plan above, or add lines below." : "Add lines below: type anything, or pick a saved item."} />

      <details className="card pad">
        <summary className="strong" style={{ cursor: "pointer" }}>Notes & receipts{(inv.receipts || []).length ? ` · ${inv.receipts.length}` : ""}{inv.notes ? " · note" : ""}</summary>
        <div className="stack" style={{ marginTop: 10 }}>
          <Field label="Notes (printed on the invoice)">
            <LazyInput className="input" value={inv.notes || ""} onCommit={notes => change({ notes })} placeholder="Optional" />
          </Field>
          <Receipts inv={inv} change={change} cid={cid} />
        </div>
      </details>

      <div className="row wrap">
        <button className="btn small" onClick={duplicate}>Duplicate as new draft</button>
        {inv.status === "draft" && <button className="btn small danger" onClick={removeDraft}>Delete draft</button>}
        {inv.number && inv.status !== "void" && <button className="btn small danger" onClick={voidIt}>Void</button>}
        {inv.status === "void" && <button className="btn small" onClick={() => setStatus(cid, inv, "sent")}>Restore</button>}
      </div>

      <div className="footer-bar"><div className="inner">
        <div>
          <div className="tiny">Total · {printedCount} line{printedCount === 1 ? "" : "s"}</div>
          <div className="total"><Money cents={total} /></div>
        </div>
        {isDraft ? (
          <button className="btn primary" disabled={!customer || !printedCount} onClick={() => openSend("send")}>Preview &amp; send</button>
        ) : inv.status === "sent" ? (
          <button className="btn primary" onClick={() => setSheet("pay")}>Record payment</button>
        ) : <a className="btn" href="#/invoices">Done</a>}
      </div></div>

      {sheet === "billto" && <BillToSheet value={inv.customerId} onClose={() => setSheet(null)} onPick={customerId => { change({ customerId }); setSheet(null); }} />}
      {sheet === "units" && <UnitsSheet units={units} address={inv.job?.address} lines={inv.lines || []} onClose={() => setSheet(null)}
        onSave={list => {
          const ids = new Set(list.map(u => u.id));
          change(cur => ({ units: list, unitsAuto: false, lines: (cur.lines || []).map(l => (l.appliesTo !== "each" && l.appliesTo !== "job" && !ids.has(l.appliesTo) ? { ...l, appliesTo: "job" } : l)) }));
          setSheet(null);
        }} />}
      {(sheet === "send" || sheet === "resend") && <SendSheet ids={[inv.id]} resend={sheet === "resend"} beforeSend={flush} onClose={() => setSheet(null)} onSent={() => { setSheet(null); if (sheet === "send") go("invoices", { replace: true }); }} />}
      {sheet === "pay" && <RecordPayment customerId={inv.customerId} invoiceIds={[inv.id]} onClose={() => setSheet(null)} onDone={() => setSheet(null)} />}
      {sheet === "preview" && <PdfPreview invoiceId={inv.id} title={inv.number} onClose={() => setSheet(null)} />}
    </div>
  );
}

