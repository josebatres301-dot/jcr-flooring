// Small building blocks used across screens.
import React, { useEffect, useRef, useState, createContext, useContext, useCallback } from "react";
import { formatMoney } from "../shared/money";

export const Money = ({ cents, className = "" }) => <span className={`num ${className}`}>{formatMoney(cents || 0)}</span>;

export function Sheet({ title, onClose, children, actions, wide }) {
  useEffect(() => {
    const onKey = e => e.key === "Escape" && onClose?.();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [onClose]);
  return (
    <div className="scrim" onMouseDown={e => e.target === e.currentTarget && onClose?.()}>
      <div className={`sheet ${wide ? "wide" : ""}`} role="dialog" aria-modal="true" aria-label={typeof title === "string" ? title : undefined}>
        <div className="grab" />
        <div className="sheet-head">
          <h2>{title}</h2>
          <div className="row">{actions}<button className="btn ghost" onClick={onClose}>Close</button></div>
        </div>
        {children}
      </div>
    </div>
  );
}

export const Field = ({ label, hint, children }) => (
  <label className="field"><span>{label}</span>{children}{hint && <div className="hint">{hint}</div>}</label>
);

// A text input that only reports its value when you finish (blur / Enter),
// so typing doesn't trigger a save per keystroke.
export function LazyInput({ value, onCommit, ...rest }) {
  const [v, setV] = useState(value ?? "");
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setV(value ?? ""); }, [value]);
  const commit = () => { if (String(v) !== String(value ?? "")) onCommit(v); };
  return <input {...rest} value={v} onFocus={() => (focused.current = true)} onChange={e => setV(e.target.value)}
    onBlur={() => { focused.current = false; commit(); }} onKeyDown={e => { if (e.key === "Enter" && rest.type !== "textarea") e.currentTarget.blur(); rest.onKeyDown?.(e); }} />;
}

export function Seg({ value, options, onChange, label }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(o => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={value === o.value ? "on" : ""} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

export const Check = ({ on }) => <span className={`check ${on ? "on" : ""}`} aria-hidden>{on ? "✓" : ""}</span>;

// Toasts with an optional Undo.
const ToastCtx = createContext(() => {});
export function ToastProvider({ children }) {
  const [t, setT] = useState(null);
  const timer = useRef();
  const show = useCallback((text, action) => {
    clearTimeout(timer.current);
    setT({ text, action });
    timer.current = setTimeout(() => setT(null), action ? 6000 : 3000);
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {t && <div className="toast" role="status">{t.text}{t.action && <button onClick={() => { t.action.run(); setT(null); }}>{t.action.label}</button>}</div>}
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

export function statusBadge(inv, balanceCents, age) {
  if (inv.status === "draft") return <span className="badge">Draft</span>;
  if (inv.status === "unsent") return <span className="badge bad">Not sent</span>;
  if (inv.status === "void") return <span className="badge">Void</span>;
  if (inv.status === "paid") return <span className="badge ok">Paid</span>;
  if (inv.paidCents > 0 && balanceCents > 0) return <span className="badge accent">Part paid</span>;
  if (age != null && age > 30) return <span className="badge warn">{age} days</span>;
  return <span className="badge">{age == null ? "Open" : `${age} day${age === 1 ? "" : "s"}`}</span>;
}

const P = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" };
export const Icon = {
  invoices: () => <svg viewBox="0 0 24 24" {...P}><path d="M6 3h9l3 3v15H6z" /><path d="M9 9h6M9 13h6M9 17h4" /></svg>,
  customers: () => <svg viewBox="0 0 24 24" {...P}><circle cx="9" cy="8" r="3.2" /><path d="M3.5 19c.8-3.2 3-5 5.5-5s4.7 1.8 5.5 5" /><path d="M16 5.5a3 3 0 0 1 0 5.6M18 14.5c1.3.7 2.1 2.2 2.5 4.5" /></svg>,
  money: () => <svg viewBox="0 0 24 24" {...P}><rect x="3" y="6" width="18" height="12" rx="2" /><circle cx="12" cy="12" r="2.6" /><path d="M7 9.5v5M17 9.5v5" /></svg>,
  settings: () => <svg viewBox="0 0 24 24" {...P}><circle cx="12" cy="12" r="3" /><path d="M12 2.8v2.4M12 18.8v2.4M4.2 7.5l2 1.2M17.8 15.3l2 1.2M4.2 16.5l2-1.2M17.8 8.7l2-1.2" /></svg>,
};
