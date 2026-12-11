// Money: what came in, what's owed, and where the work came from, by year.
// Bank transactions will land here later and match to these payments.
import React, { useMemo, useState } from "react";
import { useData } from "../../data/store";
import { Money as M } from "../../ui/kit";
import { moneySummary } from "../../logic/invoices";
import { formatShortDate, monthName } from "../../shared/dates";
import { formatMoney } from "../../shared/money";
import RecordPayment from "../invoices/RecordPayment";

export default function Money() {
  const data = useData();
  const thisYear = new Date().getFullYear();
  const years = useMemo(() => {
    const ys = new Set([thisYear]);
    data.payments.forEach(p => p.date && ys.add(Number(p.date.slice(0, 4))));
    data.invoices.forEach(i => i.date && ys.add(Number(i.date.slice(0, 4))));
    return [...ys].sort((a, b) => b - a);
  }, [data.payments, data.invoices, thisYear]);
  const [year, setYear] = useState(thisYear);
  const [hover, setHover] = useState(null);
  const [paying, setPaying] = useState(false);
  const [showTable, setShowTable] = useState(false);
  const s = useMemo(() => moneySummary(year, data.invoices, data.payments, data.categories), [year, data.invoices, data.payments, data.categories]);
  const max = Math.max(...s.byMonth, 1);
  const catMax = Math.max(...s.byCategory.map(c => c.cents), 1);

  return (
    <div className="page">
      <div className="topbar">
        <h1>Money</h1>
        <select className="input" style={{ width: 110, minHeight: 38 }} value={year} onChange={e => setYear(Number(e.target.value))} aria-label="Year">
          {years.map(y => <option key={y} value={y}>{y}</option>)}
        </select>
      </div>

      <div className="row" style={{ gap: 8, alignItems: "stretch" }}>
        <div className="card pad grow"><div className="tiny">Collected</div><div className="total"><M cents={s.inCents} /></div><div className="small muted">{s.paymentsCount} payment{s.paymentsCount === 1 ? "" : "s"}</div></div>
        <div className="card pad grow"><div className="tiny">Owed to you</div><div className="total"><M cents={s.owedCents} /></div><div className="small muted">{s.owedCount} invoice{s.owedCount === 1 ? "" : "s"}{s.over30 ? ` · ${s.over30} over 30 days` : ""}</div></div>
      </div>
      <div className="card pad row between"><span className="muted small">Invoiced in {year} ({s.invoicedCount})</span><M cents={s.invoicedCents} className="strong" /></div>

      <div className="card pad stack">
        <div className="row between"><h2>Collected by month</h2><button className="btn ghost small" onClick={() => setShowTable(t => !t)}>{showTable ? "Chart" : "Table"}</button></div>
        {showTable ? (
          <table className="small num" style={{ width: "100%", borderCollapse: "collapse" }}>
            <tbody>{s.byMonth.map((c, i) => <tr key={i} style={{ borderTop: "1px solid var(--line-soft)" }}><td style={{ padding: "6px 0" }}>{monthName(i + 1)}</td><td className="right">{formatMoney(c)}</td></tr>)}</tbody>
          </table>
        ) : (
          <>
            <div className="small muted" style={{ minHeight: 20 }} aria-live="polite">{hover != null ? <><b style={{ color: "var(--ink)" }}>{monthName(hover + 1)}</b> · {formatMoney(s.byMonth[hover])}</> : "Hover or tap a month"}</div>
            <div className="bars" onMouseLeave={() => setHover(null)}>
              {s.byMonth.map((c, i) => (
                <button key={i} aria-label={`${monthName(i + 1)}: ${formatMoney(c)}`} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onClick={() => setHover(i)}
                  style={{ all: "unset", height: "100%", display: "flex", alignItems: "flex-end", cursor: "pointer" }}>
                  <div className={`bar ${c ? "" : "zero"}`} style={{ width: "100%", height: `${Math.max(2, (c / max) * 100)}%`, opacity: hover == null || hover === i ? 1 : 0.45 }} />
                </button>
              ))}
            </div>
            <div className="bars-x">{s.byMonth.map((_, i) => <span key={i}>{monthName(i + 1)[0]}</span>)}</div>
          </>
        )}
      </div>

      {s.byCategory.length > 0 && (
        <div className="card pad stack">
          <h2>Invoiced by category</h2>
          {s.byCategory.map(c => (
            <div key={c.id || "none"} className="stack tight">
              <div className="row between small"><span className="row"><span className="dot" style={{ background: c.color }} />{c.name}</span><span className="num strong">{formatMoney(c.cents)}</span></div>
              <div className="meter"><div style={{ width: `${(c.cents / catMax) * 100}%`, background: c.color }} /></div>
            </div>
          ))}
          <div className="hint">From the category on each line. Set categories in Settings.</div>
        </div>
      )}

      <div className="row between"><div className="tiny section-label">Payments in {year}</div><button className="btn small" onClick={() => setPaying(true)}>+ Record payment</button></div>
      {s.payments.length ? (
        <div className="list">
          {s.payments.slice(0, 200).map(p => (
            <a key={p.id} className="item" href={`#/customers/${p.customerId}`}>
              <div className="faint small" style={{ width: 48 }}>{formatShortDate(p.date)}</div>
              <div className="grow"><div className="title">{data.customersById[p.customerId]?.name || "Payment"}</div><div className="sub ellipsis">{[p.method, p.reference].filter(Boolean).join(" ") || (String(p.note || "").startsWith("Copied") ? "From the old app" : p.note || "")}</div></div>
              <span className="strong num" style={{ color: "var(--ok)" }}>+<M cents={p.amountCents} /></span>
            </a>
          ))}
        </div>
      ) : <div className="card empty">No payments recorded in {year}.</div>}

      <div className="banner info small">Bank account: not connected. Later, bank transactions can land here and match to these payments.</div>
      {paying && <RecordPayment onClose={() => setPaying(false)} onDone={() => setPaying(false)} />}
    </div>
  );
}
