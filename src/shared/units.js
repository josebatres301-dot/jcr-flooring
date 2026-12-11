// A job has one or more units (a duplex is two). Each unit has a stable id and
// a label that prints on the invoice when a line applies to one unit only.

const expandPair = (a, b) => {
  // 1409/11 → 1409, 1411 ; 12181/83 → 12181, 12183
  if (/^\d+$/.test(a) && /^\d+$/.test(b) && b.length < a.length) b = a.slice(0, a.length - b.length) + b;
  return b;
};

// Read unit names from how an address is written. Returns [] when the address
// doesn't name more than one unit.
//   "1409/11 N Hornet Ln"            → ["1409", "1411"]
//   "2477 100/200 S Goebel Ct"       → ["Unit 100", "Unit 200"]
//   "707 N Rainbow Lake St 100/200"  → ["Unit 100", "Unit 200"]
function unitLabelsFromAddress(address = "") {
  const tokens = String(address).trim().split(/\s+/).filter(Boolean);
  const lead = [];
  for (const t of tokens) { if (/^[A-Za-z]/.test(t)) break; lead.push(t); }
  const isGroup = t => /^[0-9A-Za-z]+(\/[0-9A-Za-z]+)+$/.test(t);
  let group = lead.find(isGroup);
  let prefixed = lead.length > 1;
  if (!group && tokens.length > 1 && isGroup(tokens[tokens.length - 1]) && lead.length < tokens.length) {
    group = tokens[tokens.length - 1];
    prefixed = true;
  }
  if (!group) return [];
  const [first, ...rest] = group.split("/");
  const names = [first, ...rest.map(r => expandPair(first, r))];
  if (new Set(names).size !== names.length) return [];
  return names.map(n => (prefixed ? `Unit ${n}` : n));
}

const makeUnits = labels => labels.map((label, i) => ({ id: `u${i + 1}`, label }));

// Units for a job with `count` units, named from the address when it names
// exactly that many.
function unitsFor(address, count) {
  const fromAddr = unitLabelsFromAddress(address);
  const n = Math.max(1, count || fromAddr.length || 1);
  const labels = Array.from({ length: n }, (_, i) => (fromAddr.length === n ? fromAddr[i] : n === 1 ? "Unit 1" : `Unit ${i + 1}`));
  return makeUnits(labels);
}

function addUnit(units) {
  const used = new Set(units.map(u => u.id));
  let k = units.length + 1;
  while (used.has(`u${k}`)) k++;
  return [...units, { id: `u${k}`, label: `Unit ${units.length + 1}` }];
}

module.exports = { unitLabelsFromAddress, makeUnits, unitsFor, addUnit };
