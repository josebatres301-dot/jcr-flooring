// Invoice numbers: a customer's prefix plus a running number ("BL2177").
const formatNumber = (prefix, n, pad = 3) => `${prefix || ""}${String(n).padStart(pad, "0")}`;

// The running number inside an invoice number, or null when it doesn't use this prefix.
const numberSeq = (invoiceNum, prefix) => {
  const s = String(invoiceNum || "");
  if (!prefix || !s.startsWith(prefix)) return null;
  const n = parseInt(s.slice(prefix.length), 10);
  return Number.isFinite(n) ? n : null;
};

// The next number to issue: one past the higher of the counter and the
// customer's "first number" setting.
const nextSeq = (counterLast, firstNumber) => Math.max(counterLast || 0, (firstNumber || 1) - 1) + 1;

module.exports = { formatNumber, numberSeq, nextSeq };
