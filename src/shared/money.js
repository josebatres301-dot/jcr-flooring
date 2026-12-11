// Money helpers. Amounts are stored as whole cents (integers). Prices on a
// line may carry more precision (e.g. $0.875/SF); amounts never do.

const num = v => {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  const n = parseFloat(String(v ?? "").replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? n : 0;
};

// Round a cent value that may carry float noise (63249.99999 → 63250).
const roundCents = x => Math.round(Number(Number(x).toFixed(6)));

const toCents = dollars => roundCents(num(dollars) * 100);

const formatMoney = cents => {
  const n = Math.round(cents || 0);
  const sign = n < 0 ? "-" : "";
  const abs = Math.abs(n);
  return `${sign}$${Math.floor(abs / 100).toLocaleString("en-US")}.${String(abs % 100).padStart(2, "0")}`;
};

// How a rate reads inside a description: "$1.15", "$1.50" (never "$1.5"), "$10".
const priceText = price => {
  const p = num(price);
  const s = String(Number(p.toFixed(4)));
  return "$" + (/^\d+\.\d$/.test(s) ? p.toFixed(2) : s);
};

module.exports = { num, roundCents, toCents, formatMoney, priceText };
