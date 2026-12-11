// Live company data. One listener per collection, shared by every screen.
import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import { collection, doc, onSnapshot } from "firebase/firestore";
import { db } from "./firebase";

const COLLECTIONS = ["customers", "invoices", "items", "templates", "addresses", "moneyIn", "counters"];
const Ctx = createContext(null);

export function DataProvider({ companyId, children }) {
  const [data, setData] = useState(() => ({ loaded: {}, profile: null, errors: {} }));
  useEffect(() => {
    const offs = COLLECTIONS.map(name =>
      onSnapshot(collection(db, "companies", companyId, name), snap => {
        const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        setData(prev => ({ ...prev, [name]: list, loaded: { ...prev.loaded, [name]: true } }));
      }, err => setData(prev => ({ ...prev, errors: { ...prev.errors, [name]: err.message } })))
    );
    offs.push(onSnapshot(doc(db, "companies", companyId, "settings", "profile"), s => {
      setData(prev => ({ ...prev, profile: s.exists() ? s.data() : {}, loaded: { ...prev.loaded, profile: true } }));
    }, err => setData(prev => ({ ...prev, errors: { ...prev.errors, profile: err.message } }))));
    return () => offs.forEach(off => off());
  }, [companyId]);

  const value = useMemo(() => {
    const byId = list => Object.fromEntries((list || []).map(x => [x.id, x]));
    return {
      companyId,
      ready: COLLECTIONS.every(n => data.loaded[n]) && data.loaded.profile,
      errors: data.errors,
      profile: data.profile || {},
      categories: data.profile?.categories || [],
      customers: (data.customers || []).slice().sort((a, b) => String(a.name).localeCompare(String(b.name))),
      customersById: byId(data.customers),
      invoices: data.invoices || [],
      invoicesById: byId(data.invoices),
      items: data.items || [],
      templates: data.templates || [],
      addresses: data.addresses || [],
      payments: data.moneyIn || [],
      counters: Object.fromEntries((data.counters || []).map(c => [c.id, c.last || 0])),
    };
  }, [companyId, data]);

  return React.createElement(Ctx.Provider, { value }, children);
}

export const useData = () => useContext(Ctx);
