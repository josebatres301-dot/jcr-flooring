// Settings: everything trade-specific lives here, not in the code.
import React, { useEffect, useState } from "react";
import { getDownloadURL, ref } from "firebase/storage";
import { useData } from "../../data/store";
import { saveProfile, saveDoc, removeDoc, uploadLogo, newDocId } from "../../data/repo";
import { signOut } from "../../data/session";
import { storage } from "../../data/firebase";
import { go } from "../../app/router";
import { Sheet, Field, Seg, LazyInput, useToast } from "../../ui/kit";
import { unitsFor } from "../../shared/units";
import { formatMoney, num } from "../../shared/money";
import { linesTotalCents } from "../../shared/lines";
import { templateLineFromLine } from "../../logic/invoices";
import LineEditor from "../invoices/LineEditor";

const query = () => Object.fromEntries(new URLSearchParams(window.location.hash.split("?")[1] || ""));

function Business() {
  const data = useData();
  const toast = useToast();
  const p = data.profile;
  const [logoUrl, setLogoUrl] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (p.logoPath) getDownloadURL(ref(storage, p.logoPath)).then(setLogoUrl, () => setLogoUrl(null)); else setLogoUrl(null); }, [p.logoPath]);
  const set = k => v => saveProfile(data.companyId, { [k]: v }).then(() => toast("Saved"));
  const F = (k, label, ph, extra = {}) => <Field label={label}><LazyInput className="input" value={p[k] || ""} onCommit={set(k)} placeholder={ph} {...extra} /></Field>;
  return (
    <div className="card pad stack">
      <div className="hint">Printed at the top and bottom of every invoice.</div>
      {F("businessName", "Business name", "Your Business LLC")}
      {F("ownerName", "Your name", "Optional")}
      {F("addressLine", "Address", "123 Main St")}
      {F("cityLine", "City, state ZIP", "Wichita, KS 67204")}
      <div className="row">
        <div className="grow">{F("phone", "Phone", "Optional", { type: "tel" })}</div>
        <div className="grow">{F("email", "Email", "Shown on the invoice", { type: "email" })}</div>
      </div>
      <Field label="Footer"><LazyInput className="input" value={p.footer || ""} onCommit={set("footer")} placeholder="Thank you for your business." /></Field>
      <div className="field"><span>Logo (PNG or JPG)</span>
        <div className="row">
          {logoUrl && <img src={logoUrl} alt="Logo" style={{ maxHeight: 48, maxWidth: 140, objectFit: "contain" }} />}
          <label className="btn small">{busy ? "Uploading…" : logoUrl ? "Replace" : "Upload"}
            <input type="file" accept="image/png,image/jpeg" hidden onChange={async e => {
              const f = e.target.files[0]; e.target.value = "";
              if (!f) return;
              setBusy(true);
              try { await saveProfile(data.companyId, { logoPath: await uploadLogo(data.companyId, f) }); toast("Logo saved"); } catch (err) { toast(err.message); } finally { setBusy(false); }
            }} /></label>
          {logoUrl && <button className="btn ghost small danger" onClick={() => saveProfile(data.companyId, { logoPath: null })}>Remove</button>}
        </div>
      </div>
    </div>
  );
}

function ItemForm({ item, onClose }) {
  const data = useData();
  const toast = useToast();
  const [it, setIt] = useState({ name: "", label: "", template: "", unit: "", price: "", qtyMode: "count", appliesTo: "each", category: "", order: 999, ...item });
  const set = (k, v) => setIt(x => ({ ...x, [k]: v }));
  const save = async () => {
    if (!it.name.trim()) return toast("Give the item a name.");
    const { id, companyId, updatedAt, ...rest } = it;
    await saveDoc(data.companyId, "items", item?.id || null, { ...rest, name: it.name.trim(), price: num(it.price), defaultQty: it.qtyMode === "measure" ? "" : 1 });
    toast("Item saved"); onClose();
  };
  return (
    <Sheet title={item?.id ? "Edit saved item" : "New saved item"} onClose={onClose}>
      <Field label="Name (what you search for)"><input className="input" value={it.name} onChange={e => set("name", e.target.value)} placeholder="Tile over shower" /></Field>
      <Field label="Item (printed in the Items column)"><input className="input" value={it.label} onChange={e => set("label", e.target.value)} placeholder="Tile" /></Field>
      <Field label="Description pattern (optional)" hint="{qty}, {price}, {unit} and {s} fill in. Example: {qty} SQ FT @ {price}/SF. Leave empty to print the name.">
        <input className="input" value={it.template} onChange={e => set("template", e.target.value)} />
      </Field>
      <div className="row">
        <div className="grow"><Field label="Price"><input className="input num" inputMode="decimal" value={it.price} onChange={e => set("price", e.target.value)} /></Field></div>
        <div style={{ width: 100 }}><Field label="Unit"><input className="input" value={it.unit} onChange={e => set("unit", e.target.value)} placeholder="SF" /></Field></div>
      </div>
      <Field label="Quantity prints"><Seg value={it.qtyMode} onChange={v => set("qtyMode", v)} options={[{ value: "measure", label: "In the description" }, { value: "count", label: "In the Qty column" }]} /></Field>
      <Field label="On jobs with several units"><Seg value={it.appliesTo} onChange={v => set("appliesTo", v)} options={[{ value: "each", label: "Repeat for each unit" }, { value: "job", label: "Once per job" }]} /></Field>
      {data.categories.length > 0 && <Field label="Category"><select className="input" value={it.category} onChange={e => set("category", e.target.value)}><option value="">None</option>{data.categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
      <div className="row">
        {item?.id && <button className="btn danger" onClick={async () => { await removeDoc(data.companyId, "items", item.id); toast("Item deleted"); onClose(); }}>Delete</button>}
        <div className="grow" /><button className="btn primary" onClick={save}>Save</button>
      </div>
    </Sheet>
  );
}

function Items() {
  const data = useData();
  const [edit, setEdit] = useState(null);
  const [q, setQ] = useState("");
  const list = data.items.filter(i => `${i.name} ${i.label}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || String(a.name).localeCompare(String(b.name)));
  const cat = id => data.categories.find(c => c.id === id);
  return (
    <>
      <div className="hint">Shortcuts for the add bar. Any line can still say anything.</div>
      <div className="row"><input className="input grow" type="search" placeholder="Search items" value={q} onChange={e => setQ(e.target.value)} /><button className="btn primary" onClick={() => setEdit({})}>+ New</button></div>
      {list.length ? <div className="list">{list.map(i => (
        <button key={i.id} className="item" onClick={() => setEdit(i)}>
          {cat(i.category) && <span className="dot" style={{ background: cat(i.category).color }} />}
          <div className="grow"><div className="title">{i.name}</div><div className="sub ellipsis">{i.label}{i.template ? ` · ${i.template}` : ""}</div></div>
          <span className="num muted">{formatMoney(Math.round(num(i.price) * 100))}{i.unit ? `/${i.unit}` : ""}</span>
        </button>
      ))}</div> : <div className="card empty">No saved items.</div>}
      {edit && <ItemForm item={edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function PlanEditor({ id, onClose }) {
  const data = useData();
  const toast = useToast();
  const existing = data.templates.find(t => t.id === id);
  const [t, setT] = useState(() => existing || { name: "", customerId: query().customer || "", unitCount: 1, lines: [] });
  const units = unitsFor("", t.unitCount || 1);
  // Template lines store "unit:<n>"; show them with this preview's unit ids.
  const shown = (t.lines || []).map(l => { const m = /^unit:(\d+)$/.exec(l.appliesTo || ""); return m ? { ...l, appliesTo: units[+m[1]]?.id || "job" } : l; });
  const save = async () => {
    if (!t.name.trim()) return toast("Give the floor plan a name.");
    const { id: _, companyId, updatedAt, ...rest } = t;
    await saveDoc(data.companyId, "templates", id === "new" ? newDocId(data.companyId, "templates") : id, { ...rest, name: t.name.trim() });
    toast("Floor plan saved"); onClose();
  };
  return (
    <div className="stack">
      <div className="card pad stack">
        <Field label="Name"><input className="input" value={t.name} onChange={e => setT({ ...t, name: e.target.value })} placeholder="2 Story Plan A" /></Field>
        <div className="row">
          <div className="grow"><Field label="Customer"><select className="input" value={t.customerId} onChange={e => setT({ ...t, customerId: e.target.value })}><option value="">Any customer</option>{data.customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field></div>
          <div style={{ width: 120 }}><Field label="Units"><select className="input" value={t.unitCount} onChange={e => setT({ ...t, unitCount: Number(e.target.value) })}>{[1, 2, 3, 4, 6, 8].map(n => <option key={n} value={n}>{n}</option>)}</select></Field></div>
        </div>
      </div>
      <LineEditor lines={shown} units={units} allowSaveItem={false} onChange={lines => setT({ ...t, lines: lines.map(l => templateLineFromLine(l, units)) })} emptyText="Add the lines this plan always has." />
      <div className="row between"><span className="muted small">Plan total</span><span className="strong num">{formatMoney(linesTotalCents(shown, units))}</span></div>
      <div className="row">
        {existing && <button className="btn danger" onClick={async () => { if (!window.confirm(`Delete ${t.name}?`)) return; await removeDoc(data.companyId, "templates", id); onClose(); }}>Delete</button>}
        <div className="grow" /><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button>
      </div>
    </div>
  );
}

function Plans({ sub }) {
  const data = useData();
  const filter = query().customer || "";
  if (sub) return <PlanEditor key={sub} id={sub} onClose={() => go(`settings/plans${filter ? `?customer=${filter}` : ""}`)} />;
  const groups = [...data.customers.filter(c => !filter || c.id === filter).map(c => ({ c, list: data.templates.filter(t => t.customerId === c.id) })),
    ...(!filter ? [{ c: { id: "", name: "Any customer" }, list: data.templates.filter(t => !t.customerId || !data.customersById[t.customerId]) }] : [])].filter(g => g.list.length || filter);
  return (
    <>
      <div className="hint">A floor plan fills an invoice in one tap. Every line stays editable on the invoice.</div>
      <div className="row">{filter && <a className="btn small" href="#/settings/plans">Show all</a>}<div className="grow" /><a className="btn primary" href={`#/settings/plans/new${filter ? `?customer=${filter}` : ""}`}>+ New floor plan</a></div>
      {groups.length ? groups.map(g => (
        <div key={g.c.id} className="list">
          <div className="group-head"><b>{g.c.name}</b></div>
          {g.list.length ? g.list.sort((a, b) => String(a.name).localeCompare(String(b.name))).map(t => (
            <a key={t.id} className="item" href={`#/settings/plans/${t.id}${filter ? `?customer=${filter}` : ""}`}>
              <div className="grow"><div className="title">{t.name}</div><div className="sub">{(t.lines || []).length} lines · {t.unitCount > 1 ? `${t.unitCount} units` : "1 unit"}</div></div>
              <span className="num muted">{formatMoney(linesTotalCents((t.lines || []).map(l => ({ ...l, appliesTo: /^unit:/.test(l.appliesTo) ? "job" : l.appliesTo })), unitsFor("", t.unitCount || 1)))}</span>
            </a>
          )) : <div className="empty small">No floor plans yet.</div>}
        </div>
      )) : <div className="card empty">No floor plans yet.</div>}
    </>
  );
}

function Categories() {
  const data = useData();
  const cats = data.categories;
  const save = list => saveProfile(data.companyId, { categories: list });
  return (
    <div className="card pad stack">
      <div className="hint">Categories group lines for the Money report.</div>
      {cats.map(c => (
        <div key={c.id} className="row">
          <input type="color" value={c.color || "#5E6470"} onChange={e => save(cats.map(x => (x.id === c.id ? { ...x, color: e.target.value } : x)))} aria-label="Color" style={{ width: 40, height: 40, border: 0, background: "none" }} />
          <LazyInput className="input grow" value={c.name} onCommit={name => save(cats.map(x => (x.id === c.id ? { ...x, name } : x)))} />
          <button className="btn ghost small danger" onClick={() => save(cats.filter(x => x.id !== c.id))}>Remove</button>
        </div>
      ))}
      <button className="btn small" style={{ alignSelf: "flex-start" }} onClick={() => save([...cats, { id: `cat_${Date.now().toString(36)}`, name: "New category", color: "#5E6470" }])}>+ Add category</button>
    </div>
  );
}

function Addresses() {
  const data = useData();
  const list = [...data.addresses].sort((a, b) => String(a.street).localeCompare(String(b.street)));
  return list.length ? (
    <div className="list">{list.map(a => (
      <div key={a.id} className="item static">
        <div className="grow"><div className="title">{a.street}</div><div className="sub">{a.city}</div></div>
        <button className="btn ghost small danger" onClick={() => removeDoc(data.companyId, "addresses", a.id)}>Remove</button>
      </div>
    ))}</div>
  ) : <div className="card empty">No saved addresses. Use “Save address” on an invoice.</div>;
}

const SECTIONS = [
  ["business", "Business", "Name, logo, contact on the invoice"],
  ["items", "Saved items", "Shortcuts in the add bar"],
  ["plans", "Floor plans", "Fill an invoice in one tap"],
  ["categories", "Categories", "For the Money report"],
  ["addresses", "Saved addresses", "Job sites you reuse"],
  ["account", "Account", "Who's signed in"],
];

export default function Settings({ section, sub, session }) {
  const data = useData();
  const current = SECTIONS.find(s => s[0] === section);
  if (!current) {
    return (
      <div className="page">
        <div className="topbar"><h1>Settings</h1></div>
        <div className="list">
          {SECTIONS.map(([k, label, sub2]) => (
            <a key={k} className="item" href={`#/settings/${k}`}>
              <div className="grow"><div className="title">{label}</div><div className="sub">{k === "items" ? `${data.items.length} items` : k === "plans" ? `${data.templates.length} floor plans` : sub2}</div></div>
              <span className="faint">›</span>
            </a>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="page">
      <div className="topbar"><a className="back" href={sub ? "#/settings/plans" : "#/settings"}>‹ {sub ? "Floor plans" : "Settings"}</a><div className="strong">{sub ? (sub === "new" ? "New floor plan" : "Floor plan") : current[1]}</div><span style={{ width: 60 }} /></div>
      {section === "business" && <Business />}
      {section === "items" && <Items />}
      {section === "plans" && <Plans sub={sub} />}
      {section === "categories" && <Categories />}
      {section === "addresses" && <Addresses />}
      {section === "account" && (
        <div className="card pad stack">
          <div>Signed in as <b>{session.user.email}</b> ({session.role}).</div>
          <div className="hint">To let someone else in, the owner adds their Google email to the business. Ask for help with that step; it's done once.</div>
          <button className="btn" style={{ alignSelf: "flex-start" }} onClick={() => signOut()}>Sign out</button>
        </div>
      )}
    </div>
  );
}
