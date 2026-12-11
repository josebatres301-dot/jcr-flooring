// The list of lines, the add bar, and the sheet for editing one line.
// Used by the invoice builder and by the floor plan editor.
import React, { useMemo, useRef, useState } from "react";
import { useData } from "../../data/store";
import { saveDoc } from "../../data/repo";
import { Sheet, Field, Money, Seg, useToast } from "../../ui/kit";
import { lineRow, lineIsPrinted, lineDescription, updateLine, oneOffLine, lineFromItem, multiplier } from "../../shared/lines";
import { formatMoney, num } from "../../shared/money";
import { itemMatches, itemFromLine } from "../../logic/invoices";

export function appliesText(line, units) {
  if (line.appliesTo === "each") return units.length > 1 ? `Every unit ×${units.length}` : "";
  if (line.appliesTo === "job") return units.length > 1 ? "Whole job" : "";
  const u = units.find(x => x.id === line.appliesTo);
  return u ? `${u.label} only` : "Whole job";
}

const needsInput = line => line.fixedAmountCents == null && (line.qty === "" || line.qty == null || (num(line.price) === 0 && line.price !== 0));

function LineRow({ line, units, onOpen, showSource = true }) {
  const row = lineRow(line, units);
  const printed = lineIsPrinted(line);
  const tags = line.fixedAmountCents != null ? ["as sent"] : [appliesText(line, units), line.edited && (line.templateId || line.itemId) ? "changed for this job" : "", showSource && !line.templateId && !line.itemId && line.fixedAmountCents == null ? "one-off" : ""];
  const shownTags = tags.filter(Boolean);
  const missing = needsInput(line);
  return (
    <button className={`item ${line.edited ? "hl" : ""}`} onClick={onOpen}>
      <div className="grow">
        <div className="title">{line.label || <span className="faint">No item name</span>}</div>
        <div className="sub">{lineDescription(line).trim() || <span className="faint">No description</span>}</div>
        {(shownTags.length > 0 || missing || !printed) && (
          <div className="row wrap" style={{ gap: 6, marginTop: 3 }}>
            {missing && <span className="tag accent">{line.qty === "" || line.qty == null ? "Enter quantity" : "Enter price"}</span>}
            {!printed && !missing && <span className="tag muted">Not printed (quantity 0)</span>}
            {shownTags.map(t => <span key={t} className={`tag ${t === "one-off" || t === "as sent" ? "muted" : t.startsWith("changed") ? "accent" : ""}`}>{t}</span>)}
          </div>
        )}
      </div>
      <div className="right">
        <div className="strong num">{printed ? formatMoney(row.amountCents) : "—"}</div>
        {printed && row.qty !== 1 && <div className="sub small num">{row.qty} × {formatMoney(row.priceCents)}</div>}
      </div>
    </button>
  );
}

function AddBar({ items, onAddItem, onAddText }) {
  const [q, setQ] = useState("");
  const [focus, setFocus] = useState(false);
  const [hi, setHi] = useState(0);
  const inputRef = useRef();
  const found = useMemo(() => itemMatches(items, q, q ? 6 : 8), [items, q]);
  const options = [...(q.trim() ? [{ kind: "text" }] : []), ...found.map(it => ({ kind: "item", it }))];
  const choose = o => {
    if (!o) return;
    if (o.kind === "text") onAddText(q.trim()); else onAddItem(o.it);
    setQ(""); setHi(0);
  };
  return (
    <div className="addbar">
      <label>
        <b aria-hidden>+</b>
        <input ref={inputRef} value={q} placeholder="Add a line…" aria-label="Add a line"
          onChange={e => { setQ(e.target.value); setHi(0); }} onFocus={() => setFocus(true)} onBlur={() => setTimeout(() => setFocus(false), 150)}
          onKeyDown={e => {
            if (e.key === "ArrowDown") { e.preventDefault(); setHi(h => Math.min(h + 1, options.length - 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setHi(h => Math.max(h - 1, 0)); }
            if (e.key === "Enter") { e.preventDefault(); choose(options[hi]); }
            if (e.key === "Escape") { setQ(""); inputRef.current.blur(); }
          }} />
      </label>
      {(focus || q) && options.map((o, i) => (
        <button key={o.kind === "text" ? "_t" : o.it.id} className={`opt ${i === hi ? "on" : ""}`} onMouseDown={e => e.preventDefault()} onClick={() => choose(o)}>
          {o.kind === "text"
            ? <><span><b>Add “{q.trim()}”</b> as a new line</span><span className="faint">↵</span></>
            : <><span>{o.it.name}{o.it.label && o.it.label !== o.it.name ? <span className="faint"> · {o.it.label}</span> : null}</span><span className="muted num">{formatMoney(Math.round(num(o.it.price) * 100)).replace(/\.00$/, "")}{o.it.unit ? `/${o.it.unit}` : ""}</span></>}
        </button>
      ))}
    </div>
  );
}

export function LineSheet({ line: initial, units, sourceName, onDone, onRemove, onMove, canMoveUp, canMoveDown, allowSaveItem = true }) {
  const data = useData();
  const toast = useToast();
  const [line, setLine] = useState(initial);
  const [saveItem, setSaveItem] = useState(false);
  const set = (field, value) => setLine(l => ({ ...updateLine(l, field, value), edited: true }));
  const row = lineRow(line, units);
  const m = multiplier(line, units);
  const finish = async () => {
    const changed = JSON.stringify(line) !== JSON.stringify(initial);
    if (saveItem) {
      const id = await saveDoc(data.companyId, "items", null, itemFromLine(line));
      toast("Saved as a reusable item");
      onDone({ ...line, itemId: id });
    } else onDone(changed ? line : initial);
  };
  const applies = [
    ...(units.length > 1 ? [{ value: "each", label: `Each ×${units.length}` }] : [{ value: "each", label: "This job" }]),
    ...(units.length > 1 ? units.map(u => ({ value: u.id, label: u.label })) : []),
    ...(units.length > 1 ? [{ value: "job", label: "Whole job" }] : []),
  ];
  const appliesValue = units.length > 1 ? line.appliesTo : "each";
  const source = line.fixedAmountCents != null ? "copied from the old app" : line.templateId ? `from floor plan “${sourceName || "plan"}”` : line.itemId ? `from saved item “${data.items.find(i => i.id === line.itemId)?.name || "item"}”` : "one-off line";

  return (
    <Sheet title="Edit line" onClose={finish}>
      <div className="hint" style={{ marginTop: -8 }}>{source}</div>
      <Field label="Item (printed in the Items column)">
        <input className="input" value={line.label || ""} onChange={e => set("label", e.target.value)} placeholder="e.g. Tile" />
      </Field>
      <Field label="Description (printed as typed)" hint={line.autoDescription && line.template ? "Filled in from quantity and price until you type over it." : null}>
        <textarea className="input" rows={2} value={lineDescription(line)} onChange={e => set("description", e.target.value)} placeholder="What was done" />
      </Field>
      {!line.autoDescription && line.template && (
        <button className="btn ghost small" style={{ alignSelf: "flex-start", marginTop: -6 }} onClick={() => setLine(l => ({ ...l, autoDescription: true, description: "" }))}>Go back to automatic (“{line.template}”)</button>
      )}
      <div className="row" style={{ alignItems: "flex-end" }}>
        <div className="grow"><Field label="Qty"><input className="input num" inputMode="decimal" autoFocus={line.qty === "" || line.qty == null} value={line.qty ?? ""} onChange={e => set("qty", e.target.value)} /></Field></div>
        <div style={{ width: 84 }}><Field label="Unit"><input className="input" value={line.unit || ""} onChange={e => set("unit", e.target.value)} placeholder="SF" /></Field></div>
        <div className="grow"><Field label="Price"><input className="input num" inputMode="decimal" autoFocus={line.qty !== "" && line.qty != null && !line.price && line.price !== 0} value={line.price ?? ""} onChange={e => set("price", e.target.value)} placeholder="0.00" /></Field></div>
      </div>
      <Field label="Quantity prints" hint={line.qtyMode === "measure" ? `Description shows the quantity; the row prints ${m} × ${formatMoney(row.priceCents)}.` : "The Qty column shows the quantity; Price shows the price each."}>
        <Seg label="Quantity prints" value={line.qtyMode || "count"} onChange={v => set("qtyMode", v)} options={[{ value: "measure", label: "In the description" }, { value: "count", label: "In the Qty column" }]} />
      </Field>
      {units.length > 1 && (
        <Field label="Applies to" hint={appliesValue !== "each" && appliesValue !== "job" ? `Prints as “${lineDescription(line, units)}”` : null}>
          <Seg label="Applies to" value={appliesValue} onChange={v => set("appliesTo", v)} options={applies} />
        </Field>
      )}
      {data.categories.length > 0 && (
        <Field label="Category (for Money reports)">
          <select className="input" value={line.category || ""} onChange={e => set("category", e.target.value)}>
            <option value="">None</option>
            {data.categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
      )}
      <div className="card pad row between">
        <span className="muted num">{row.qty} × {formatMoney(row.priceCents)}</span>
        <span className="total"><Money cents={row.amountCents} /></span>
      </div>
      {line.fixedAmountCents != null && <div className="hint">This line prints exactly as it did in the old app. Changing the quantity or price recalculates it.</div>}
      {allowSaveItem && !line.itemId && (
        <label className="row small" style={{ cursor: "pointer" }}>
          <input type="checkbox" checked={saveItem} onChange={e => setSaveItem(e.target.checked)} /> Save as a reusable item
        </label>
      )}
      <div className="row wrap">
        <button className="btn danger" onClick={onRemove}>Remove</button>
        {onMove && <button className="btn small" disabled={!canMoveUp} onClick={() => onMove(-1, line)} aria-label="Move up">↑</button>}
        {onMove && <button className="btn small" disabled={!canMoveDown} onClick={() => onMove(1, line)} aria-label="Move down">↓</button>}
        <div className="grow" />
        <button className="btn primary" onClick={finish}>Done</button>
      </div>
    </Sheet>
  );
}

export default function LineEditor({ lines, units, onChange, sourceName, allowSaveItem = true, emptyText }) {
  const data = useData();
  const toast = useToast();
  const [openId, setOpenId] = useState(null);
  const open = lines.find(l => l.id === openId);
  const idx = lines.findIndex(l => l.id === openId);

  const add = (line, edit) => {
    onChange([...lines, line]);
    if (edit) setOpenId(line.id);
    else toast(`Added ${line.label || line.description}`, { label: "Undo", run: () => onChange(lines) });
  };
  const replace = l => { onChange(lines.map(x => (x.id === l.id ? l : x))); setOpenId(null); };
  const remove = () => {
    const before = lines;
    onChange(lines.filter(l => l.id !== openId));
    setOpenId(null);
    toast("Line removed", { label: "Undo", run: () => onChange(before) });
  };
  const move = (d, current) => {
    const next = lines.map(x => (x.id === current.id ? current : x));
    const j = idx + d;
    [next[idx], next[j]] = [next[j], next[idx]];
    onChange(next);
  };

  return (
    <>
      {lines.length > 0 ? (
        <div className="list">{lines.map(l => <LineRow key={l.id} line={l} units={units} onOpen={() => setOpenId(l.id)} showSource={allowSaveItem} />)}</div>
      ) : emptyText ? <div className="card empty small">{emptyText}</div> : null}
      <AddBar items={data.items}
        onAddItem={it => { const l = lineFromItem(it); add(l, l.qty === "" || l.qty == null || !num(l.price)); }}
        onAddText={t => add({ ...oneOffLine(t), label: "", appliesTo: units.length > 1 ? "job" : "each" }, true)} />
      {open && (
        <LineSheet key={open.id} line={open} units={units} sourceName={sourceName} allowSaveItem={allowSaveItem}
          onDone={replace} onRemove={remove} onMove={move} canMoveUp={idx > 0} canMoveDown={idx < lines.length - 1} />
      )}
    </>
  );
}
