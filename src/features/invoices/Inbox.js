// Invoices: drafts to finish, what's owed grouped by customer, and paid.
import React, { useMemo, useState } from "react";
import { useData } from "../../data/store";
import { createDraft } from "../../data/repo";
import { go } from "../../app/router";
import { Money, Check, statusBadge } from "../../ui/kit";
import { balanceCents, ageDays, groupOutstanding, matches, isDraftLike, totalOf } from "../../logic/invoices";
import { formatShortDate } from "../../shared/dates";
import RecordPayment from "./RecordPayment";
import SendSheet from "./SendSheet";

const TABS = [["drafts", "Drafts"], ["owed", "Owed"], ["paid", "Paid"], ["all", "All"]];

export async function newInvoice(cid, init) {
  const id = await createDraft(cid, init);
  go(`invoices/${id}`);
}

function InvoiceRow({ inv, customer, selectable, selected, onToggle, showCustomer }) {
  const bal = balanceCents(inv);
  const age = ageDays(inv);
  const place = [inv.job?.address, inv.date && formatShortDate(inv.date)].filter(Boolean).join(" · ");
  return (
    <div className="item" style={{ padding: 0 }}>
      {selectable && (
        <button className="item" style={{ width: 52, minWidth: 52, justifyContent: "center", paddingRight: 0 }} aria-label={selected ? "Unselect" : "Select"} aria-pressed={selected} onClick={onToggle}>
          <Check on={selected} />
        </button>
      )}
      <a className="item" href={`#/invoices/${inv.id}`} style={selectable ? { paddingLeft: 4 } : undefined}>
        <div className="grow">
          <div className="row" style={{ gap: 6 }}>
            <span className="title">{inv.number || (showCustomer ? customer?.name : null) || "New invoice"}</span>
            {statusBadge(inv, bal, age)}
          </div>
          <div className="sub ellipsis">{showCustomer && inv.number ? `${customer?.name || "No customer"} · ` : ""}{place || "No job site yet"}</div>
        </div>
        <div className="right">
          <Money cents={inv.status === "sent" ? bal : totalOf(inv)} className="strong" />
          {inv.status === "sent" && inv.paidCents > 0 && <div className="sub small">of <Money cents={totalOf(inv)} /></div>}
          {inv.status === "paid" && inv.paidOn && <div className="sub small">paid {formatShortDate(inv.paidOn)}</div>}
        </div>
      </a>
    </div>
  );
}

export default function Inbox({ query }) {
  const data = useData();
  const { invoices, customersById, companyId } = data;
  const drafts = invoices.filter(isDraftLike);
  const [tab, setTab] = useState(query.tab || (drafts.length && !invoices.some(i => balanceCents(i) > 0) ? "drafts" : "owed"));
  const [q, setQ] = useState("");
  const [sel, setSel] = useState([]);
  const [paying, setPaying] = useState(null);
  const [sending, setSending] = useState(null);
  const [year, setYear] = useState(String(new Date().getFullYear()));

  const visible = useMemo(() => invoices.filter(i => matches(i, customersById[i.customerId], q)), [invoices, customersById, q]);
  const groups = useMemo(() => groupOutstanding(visible, customersById), [visible, customersById]);
  const owedCents = groups.reduce((s, g) => s + g.owedCents, 0);
  const owedList = groups.flatMap(g => g.invoices);
  const over30 = owedList.filter(i => (ageDays(i) ?? 0) > 30).length;
  const paid = visible.filter(i => i.status === "paid" && String(i.paidOn || i.date || "").startsWith(year)).sort((a, b) => String(b.paidOn || "").localeCompare(String(a.paidOn || "")));
  const paidYears = [...new Set(invoices.filter(i => i.status === "paid").map(i => String(i.paidOn || i.date || "").slice(0, 4)).filter(Boolean))].sort().reverse();
  const all = [...visible].sort((a, b) => String(b.date || b.createdAt).localeCompare(String(a.date || a.createdAt)));
  const draftList = visible.filter(isDraftLike).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));

  const selected = sel.map(id => data.invoicesById[id]).filter(Boolean);
  const selCustomer = selected[0]?.customerId;
  const sameCustomer = selected.every(i => i.customerId === selCustomer);
  const toggle = inv => setSel(s => (s.includes(inv.id) ? s.filter(x => x !== inv.id) : [...s, inv.id]));
  const switchTab = t => { setTab(t); setSel([]); };

  return (
    <div className="page with-footer">
      <div className="topbar">
        <h1>Invoices</h1>
        <button className="btn primary small" onClick={() => newInvoice(companyId)}>+ New</button>
      </div>

      <div className="seg" role="tablist">
        {TABS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => switchTab(k)}>
            {label}{k === "drafts" && drafts.length ? ` ${drafts.length}` : ""}{k === "owed" && owedList.length ? ` ${owedList.length}` : ""}
          </button>
        ))}
      </div>

      {tab === "owed" && (
        <div className="row between" style={{ padding: "2px 4px" }}>
          <div className="total"><Money cents={owedCents} /></div>
          <div className="small muted">{over30 ? `${over30} over 30 days` : owedList.length ? "None over 30 days" : ""}</div>
        </div>
      )}

      <input className="input" type="search" placeholder="Search number, address, customer, amount" value={q} onChange={e => setQ(e.target.value)} aria-label="Search invoices" />

      {tab === "drafts" && (draftList.length ? (
        <div className="list">{draftList.map(inv => <InvoiceRow key={inv.id} inv={inv} customer={customersById[inv.customerId]} showCustomer selectable selected={sel.includes(inv.id)} onToggle={() => toggle(inv)} />)}</div>
      ) : <div className="card empty">No drafts. Tap <b>+ New</b> to start an invoice.</div>)}

      {tab === "owed" && (groups.length ? groups.map(g => (
        <div className="list" key={g.customerId}>
          <a className="group-head" href={`#/customers/${g.customerId}`} style={{ textDecoration: "none", color: "inherit" }}>
            <span className="row"><span className="dot" style={{ background: g.customer?.color || "#8A8F98" }} /><b>{g.customer?.name || "No customer"}</b></span>
            <Money cents={g.owedCents} className="strong" />
          </a>
          {g.invoices.map(inv => <InvoiceRow key={inv.id} inv={inv} customer={g.customer} selectable selected={sel.includes(inv.id)} onToggle={() => toggle(inv)} />)}
        </div>
      )) : <div className="card empty">{q ? "Nothing matches." : "Nothing outstanding. Everyone's paid up."}</div>)}

      {tab === "paid" && (
        <>
          {paidYears.length > 1 && <div className="row wrap">{paidYears.map(y => <button key={y} className={`chip ${y === year ? "on" : ""}`} onClick={() => setYear(y)}>{y}</button>)}</div>}
          {paid.length ? <div className="list">{paid.map(inv => <InvoiceRow key={inv.id} inv={inv} customer={customersById[inv.customerId]} showCustomer />)}</div>
            : <div className="card empty">No paid invoices in {year}.</div>}
        </>
      )}

      {tab === "all" && (all.length ? <div className="list">{all.slice(0, 300).map(inv => <InvoiceRow key={inv.id} inv={inv} customer={customersById[inv.customerId]} showCustomer />)}</div>
        : <div className="card empty">No invoices yet.</div>)}

      {selected.length > 0 && (
        <div className="footer-bar"><div className="inner">
          <div>
            <div className="tiny">{selected.length} selected</div>
            <div className="strong"><Money cents={selected.reduce((s, i) => s + (i.status === "sent" ? balanceCents(i) : totalOf(i)), 0)} /></div>
          </div>
          <div className="row">
            <button className="btn small ghost" onClick={() => setSel([])}>Clear</button>
            {tab === "drafts" ? (
              <button className="btn primary" disabled={!sameCustomer || !selCustomer} title={!sameCustomer ? "Pick invoices for one customer" : ""} onClick={() => setSending({ ids: sel })}>
                {sameCustomer ? "Send together" : "One customer at a time"}
              </button>
            ) : (
              <>
                <button className="btn" disabled={!sameCustomer} onClick={() => setSending({ ids: sel, resend: true })}>Resend</button>
                <button className="btn primary" disabled={!sameCustomer} onClick={() => setPaying({ customerId: selCustomer, invoiceIds: sel })}>Record payment</button>
              </>
            )}
          </div>
        </div></div>
      )}

      {paying && <RecordPayment {...paying} onClose={() => setPaying(null)} onDone={() => { setPaying(null); setSel([]); }} />}
      {sending && <SendSheet ids={sending.ids} resend={sending.resend} onClose={() => setSending(null)} onSent={() => { setSending(null); setSel([]); }} />}
    </div>
  );
}
