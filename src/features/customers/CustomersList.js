import React, { useState } from "react";
import { useData } from "../../data/store";
import { Money } from "../../ui/kit";
import { balanceCents } from "../../logic/invoices";
import CustomerForm from "./CustomerForm";
import { go } from "../../app/router";

export default function CustomersList() {
  const data = useData();
  const [adding, setAdding] = useState(false);
  const owed = id => data.invoices.filter(i => i.customerId === id).reduce((s, i) => s + balanceCents(i), 0);
  const open = id => data.invoices.filter(i => i.customerId === id && balanceCents(i) > 0).length;
  return (
    <div className="page">
      <div className="topbar"><h1>Customers</h1><button className="btn primary small" onClick={() => setAdding(true)}>+ New</button></div>
      {data.customers.length ? (
        <div className="list">
          {data.customers.map(c => (
            <a key={c.id} className="item" href={`#/customers/${c.id}`}>
              <span className="dot" style={{ background: c.color || "#8A8F98" }} />
              <div className="grow"><div className="title">{c.name}</div><div className="sub ellipsis">{c.email || "No email on file"}{c.prefix ? ` · ${c.prefix}` : ""}</div></div>
              <div className="right"><Money cents={owed(c.id)} className="strong" /><div className="sub small">{open(c.id) ? `${open(c.id)} open` : "paid up"}</div></div>
            </a>
          ))}
        </div>
      ) : <div className="card empty">No customers yet.</div>}
      {adding && <CustomerForm onClose={() => setAdding(false)} onSaved={id => { setAdding(false); go(`customers/${id}`); }} />}
    </div>
  );
}
