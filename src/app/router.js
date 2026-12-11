// Tiny hash router: #/invoices/abc?x=1 → { parts: ["invoices","abc"], query: {x:"1"} }.
// Hash routes work on any static host and survive a refresh.
import { useEffect, useState } from "react";

const parse = () => {
  const [path, qs = ""] = window.location.hash.replace(/^#\/?/, "").split("?");
  return { parts: path.split("/").filter(Boolean).map(decodeURIComponent), query: Object.fromEntries(new URLSearchParams(qs)) };
};

export function useRoute() {
  const [r, setR] = useState(parse);
  useEffect(() => {
    const on = () => { setR(parse()); window.scrollTo(0, 0); };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return r;
}

export const go = (path, { replace = false } = {}) => {
  const h = `#/${String(path).replace(/^[#/]+/, "")}`;
  if (replace) window.location.replace(h); else window.location.hash = h;
};

export const back = fallback => (window.history.length > 1 ? window.history.back() : go(fallback));
