// Dates are stored as ISO calendar dates ("2026-03-31"), never free text.

const pad = n => String(n).padStart(2, "0");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const isoFromDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayISO = () => isoFromDate(new Date());

const isISO = s => /^\d{4}-\d{2}-\d{2}$/.test(s || "") && !Number.isNaN(Date.parse(s + "T00:00:00Z"));

// The old app stored "3/31/26" (sometimes "3/31/2026"). Returns null when the
// text isn't a real date, so the copy can flag it instead of guessing.
function parseLegacyDate(text) {
  const m = String(text || "").trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (!m) return isISO(String(text || "").trim()) ? String(text).trim() : null;
  const month = +m[1], day = +m[2];
  const year = m[3].length === 2 ? 2000 + +m[3] : +m[3];
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return `${year}-${pad(month)}-${pad(day)}`;
}

const parts = iso => iso.split("-").map(Number);
const formatDate = iso => { if (!isISO(iso)) return ""; const [y, m, d] = parts(iso); return `${MONTHS[m - 1]} ${d}, ${y}`; };
const formatShortDate = iso => { if (!isISO(iso)) return ""; const [, m, d] = parts(iso); return `${MONTHS[m - 1]} ${d}`; };
// As printed on the PDF, same as before: 3/31/26.
const formatNumericDate = iso => { if (!isISO(iso)) return ""; const [y, m, d] = parts(iso); return `${m}/${d}/${String(y).slice(2)}`; };

const daysBetween = (fromISO, toISO = todayISO()) => {
  if (!isISO(fromISO) || !isISO(toISO)) return 0;
  return Math.round((Date.parse(toISO + "T00:00:00Z") - Date.parse(fromISO + "T00:00:00Z")) / 86400000);
};

const monthName = m => MONTHS[m - 1];

module.exports = { todayISO, isISO, isoFromDate, parseLegacyDate, formatDate, formatShortDate, formatNumericDate, daysBetween, monthName };
