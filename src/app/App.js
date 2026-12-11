import React from "react";
import { useSession, signOut } from "../data/session";
import { DataProvider, useData } from "../data/store";
import { useRoute } from "./router";
import { Icon, ToastProvider } from "../ui/kit";
import SignIn from "../features/auth/SignIn";
import Inbox from "../features/invoices/Inbox";
import Builder from "../features/invoices/Builder";
import CustomersList from "../features/customers/CustomersList";
import Ledger from "../features/customers/Ledger";
import Money from "../features/money/Money";
import Settings from "../features/settings/Settings";

const TABS = [
  { key: "invoices", label: "Invoices", icon: Icon.invoices },
  { key: "customers", label: "Customers", icon: Icon.customers },
  { key: "money", label: "Money", icon: Icon.money },
  { key: "settings", label: "Settings", icon: Icon.settings },
];

function Screen({ route, session }) {
  const [top, id] = route.parts;
  if (top === "invoices" && id) return <Builder key={id} id={id} query={route.query} />;
  if (top === "customers" && id) return <Ledger key={id} id={id} />;
  if (top === "customers") return <CustomersList />;
  if (top === "money") return <Money />;
  if (top === "settings") return <Settings section={route.parts[1]} sub={route.parts[2]} session={session} />;
  return <Inbox query={route.query} />;
}

function Shell({ session }) {
  const route = useRoute();
  const data = useData();
  const top = route.parts[0] || "invoices";
  const inBuilder = top === "invoices" && route.parts[1];
  const failed = Object.values(data.errors);
  return (
    <div className={`shell ${inBuilder ? "" : "with-tabbar"}`}>
      <nav className="rail" aria-label="Main">
        <div className="brand">{data.profile.businessName || "Invoices"}</div>
        {TABS.map(t => <a key={t.key} href={`#/${t.key}`} className={top === t.key ? "on" : ""}><t.icon />{t.label}</a>)}
      </nav>
      <main className="main">
        {failed.length > 0 && <div className="page" style={{ paddingBottom: 0 }}><div className="banner bad">Couldn't load your data: {failed[0]}</div></div>}
        {data.ready ? <Screen route={route} session={session} /> : <div className="empty">Loading…</div>}
      </main>
      {!inBuilder && (
        <nav className="tabbar" aria-label="Main">
          {TABS.map(t => <a key={t.key} href={`#/${t.key}`} className={top === t.key ? "on" : ""}><t.icon />{t.label}</a>)}
        </nav>
      )}
    </div>
  );
}

export default function App() {
  const session = useSession();
  if (session.state === "loading") return <div className="empty">Loading…</div>;
  if (session.state !== "ready") return <SignIn session={session} />;
  return (
    <ToastProvider>
      <DataProvider companyId={session.companyId}>
        <Shell session={session} />
      </DataProvider>
    </ToastProvider>
  );
}

export { signOut };
