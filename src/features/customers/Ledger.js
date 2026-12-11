// A customer's page: what they owe, how they pay, and everything in order.
import React, { useMemo, useState } from "react";
import { useData } from "../../data/store";
import { deletePayment } from "../../data/repo";
import { Money, Sheet, useToast } from "../../ui/kit";
import { ledger, predictNumber, totalOf, balanceCents } from "../../logic/invoices";
import { formatShortDate, formatDate } from "../../shared/dates";
import CustomerForm from "./CustomerForm";
import RecordPayment from "../invoices/RecordPayment";
import { newInvoice } from "../invoices/Inbox";

function PaymentSheet({ payment, onClose }) {
  const data = useData();
  const toast = useToast();
  const remove = async () => {
    if (!window.confirm("Delete this payment? The invoices it paid go back to open.")) return;
    await deletePayment(data.companyId, payment, data.invoicesById);
    toast("Payment deleted");
    onClose();
  };
  return (
    <Sheet title="Payment" onClose={onClose}>
      <div className="row between"><span className="muted">{formatDate(payment.date)}{payment.method ? ` · ${payment.method}` : ""}{payment.reference ? ` ${payment.reference}` : ""}</span><span className="total"><Money cents={payment.amountCents} /></span></div>
      {payment.note && <div className="small muted">{payment.note}</div>}
      <div className="list">
        {(payment.allocations || []).map(a => {
          const inv = data.invoicesById[a.invoiceId];
          return <a key={a.invoiceId} className="item" href={`#/invoices/${a.invoiceId}`}><div className="grow"><div className="title">{inv?.number || "Invoice"}</div><div className="sub">{inv?.job?.address}</div></div><Money cents={a.amountCents} className="strong" /></a>;
        })}
      </div>
      <button className="btn danger" onClick={remove}>Delete payment</button>
    </Sheet>
  );
}

export default function Ledger({ id }) {
  const data = useData();
  const c = data.customersById[id];
  const [sheet, setSheet] = useState(null);
  const year = new Date().getFullYear();
  const l = useMemo(() => ledger(id, data.invoices, data.payments, year), [id, data.invoices, data.payments, year]);
  const plans = data.templates.filter(t => t.customerId === id);
  if (!c) return <div className="page"><a className="back" href="#/customers">‹ Customers</a><div className="card empty">Customer not found.</div></div>;

  return (
    <div className="page">
      <div className="topbar"><a className="back" href="#/customers">‹ Customers</a><button className="btn ghost" onClick={() => setSheet({ kind: "edit" })}>Edit</button></div>
      <div className="stack tight" style={{ padding: "0 4px" }}>
        <div className="row"><span className="dot" style={{ background: c.color || "#8A8F98" }} /><h1>{c.name}</h1></div>
        <div className="small muted">{c.email || <span style={{ color: "var(--bad)" }}>No email on file</span>}{c.prefix ? ` · prefix ${c.prefix} · next ${predictNumber(c, data.counters[id])}` : ""}</div>
      </div>
      <div className="stats">
        <div className="card pad"><div className="tiny">Owes</div><div className="stat"><Money cents={l.owesCents} /></div></div>
        <div className="card pad"><div className="tiny">Paid {year}</div><div className="stat"><Money cents={l.paidYearCents} /></div></div>
        <div className="card pad"><div className="tiny">Pays in</div><div className="stat">{l.avgDaysToPay == null ? "—" : `~${l.avgDaysToPay}d`}</div></div>
      </div>
      <div className="row wrap">
        <button className="btn primary" onClick={() => newInvoice(data.companyId, { customerId: id })}>New invoice</button>
        <button className="btn" disabled={!l.owesCents} onClick={() => setSheet({ kind: "pay" })}>Record payment</button>
        <a className="btn" href={`#/settings/plans?customer=${id}`}>Floor plans{plans.length ? ` (${plans.length})` : ""}</a>
      </div>
      <div className="tiny section-label">Activity</div>
      {l.activity.length ? (
        <div className="list">
          {l.activity.map(a => a.kind === "invoice" ? (
            <a key={`i-${a.id}`} className="item" href={`#/invoices/${a.id}`}>
              <div className="faint small" style={{ width: 48 }}>{formatShortDate(a.date)}</div>
              <div className="grow"><div className="title">Invoice {a.invoice.number}</div>
                <div className="sub ellipsis">{a.invoice.job?.address} · {a.invoice.status === "paid" ? `paid ${formatShortDate(a.invoice.paidOn)}` : a.invoice.status === "unsent" ? "not sent" : balanceCents(a.invoice) < totalOf(a.invoice) ? "part paid" : "open"}</div></div>
              <Money cents={totalOf(a.invoice)} className="strong" />
            </a>
          ) : (
            <button key={`p-${a.id}`} className="item" onClick={() => setSheet({ kind: "payment", payment: a.payment })}>
              <div className="faint small" style={{ width: 48 }}>{formatShortDate(a.date)}</div>
              <div className="grow"><div className="title">Payment{a.payment.method ? ` · ${a.payment.method}` : ""}{a.payment.reference ? ` ${a.payment.reference}` : ""}</div>
                <div className="sub ellipsis">Paid {(a.payment.allocations || []).map(x => data.invoicesById[x.invoiceId]?.number).filter(Boolean).slice(0, 4).join(", ")}{(a.payment.allocations || []).length > 4 ? ` and ${a.payment.allocations.length - 4} more` : ""}</div></div>
              <span className="strong num" style={{ color: "var(--ok)" }}>−<Money cents={a.payment.amountCents} /></span>
            </button>
          ))}
        </div>
      ) : <div className="card empty">Nothing yet.</div>}
      {sheet?.kind === "edit" && <CustomerForm id={id} onClose={() => setSheet(null)} onSaved={() => setSheet(null)} />}
      {sheet?.kind === "pay" && <RecordPayment customerId={id} onClose={() => setSheet(null)} onDone={() => setSheet(null)} />}
      {sheet?.kind === "payment" && <PaymentSheet payment={sheet.payment} onClose={() => setSheet(null)} />}
    </div>
  );
}
