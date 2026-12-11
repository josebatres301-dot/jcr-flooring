import { toCents, formatMoney, priceText, roundCents } from "./money";
import { parseLegacyDate, formatDate, formatNumericDate, daysBetween, isISO } from "./dates";
import { unitLabelsFromAddress, unitsFor, addUnit } from "./units";
import { formatNumber, numberSeq, nextSeq } from "./numbering";

test("money is whole cents and prints like an invoice", () => {
  expect(toCents("1,265.5")).toBe(126550);
  expect(toCents(0.1 + 0.2)).toBe(30);
  expect(roundCents(63249.9999999)).toBe(63250);
  expect(formatMoney(126550)).toBe("$1,265.50");
  expect(formatMoney(-500)).toBe("-$5.00");
  expect(priceText(1.5)).toBe("$1.50");
  expect(priceText(1.15)).toBe("$1.15");
  expect(priceText(10)).toBe("$10");
  expect(priceText(0.875)).toBe("$0.875");
});

test("old free-text dates become real dates, or null when they aren't dates", () => {
  expect(parseLegacyDate("3/31/26")).toBe("2026-03-31");
  expect(parseLegacyDate("12/1/2026")).toBe("2026-12-01");
  expect(parseLegacyDate("2/30/26")).toBeNull();
  expect(parseLegacyDate("sometime in March")).toBeNull();
  expect(parseLegacyDate("2026-04-02")).toBe("2026-04-02");
  expect(formatDate("2026-12-11")).toBe("Dec 11, 2026");
  expect(formatNumericDate("2026-03-31")).toBe("3/31/26");
  expect(daysBetween("2026-11-30", "2026-12-11")).toBe(11);
  expect(isISO("3/31/26")).toBe(false);
});

test.each([
  ["1409/11 N Hornet Ln", ["1409", "1411"]],
  ["12181/83 Rosemary St", ["12181", "12183"]],
  ["2477 100/200 S Goebel Ct", ["Unit 100", "Unit 200"]],
  ["707 N Rainbow Lake St 100/200", ["Unit 100", "Unit 200"]],
  ["301/303/305 Elm St", ["301", "303", "305"]],
  ["218 N Tomahawk St", []],
  ["", []],
])("units named from %s", (addr, expected) => {
  expect(unitLabelsFromAddress(addr)).toEqual(expected);
});

test("units default sensibly and can be added", () => {
  expect(unitsFor("1409/11 N Hornet Ln", 2)).toEqual([{ id: "u1", label: "1409" }, { id: "u2", label: "1411" }]);
  expect(unitsFor("218 N Tomahawk St")).toEqual([{ id: "u1", label: "Unit 1" }]);
  expect(unitsFor("218 N Tomahawk St", 2).map(u => u.label)).toEqual(["Unit 1", "Unit 2"]);
  expect(addUnit([{ id: "u1", label: "A" }, { id: "u3", label: "C" }]).map(u => u.id)).toEqual(["u1", "u3", "u4"]);
});

test("invoice numbers continue from the higher of counter and first number", () => {
  expect(formatNumber("BL", 2177)).toBe("BL2177");
  expect(formatNumber("KK", 22)).toBe("KK022");
  expect(numberSeq("MPK6018", "MPK")).toBe(6018);
  expect(numberSeq("BL2177", "MPK")).toBeNull();
  expect(nextSeq(2176, 1)).toBe(2177);
  expect(nextSeq(0, 100)).toBe(100);
  expect(nextSeq(undefined, undefined)).toBe(1);
});
