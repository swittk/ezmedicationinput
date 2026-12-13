import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const query = {
  orderedAt: "2026-01-02T00:00:00Z", from: "2026-01-02T00:00:00Z", timeZone: "UTC",
  durationUnit: FhirPeriodUnit.Day, durationValue: 7, limit: 32
};

for (const [source, amount, unit, clocks] of [
  ["กินครั้งละ 1 เม็ด วันละ 2 ครั้ง หลังอาหาร 7 วัน", "1 เม็ด", "tab", ["08:00", "20:00"]],
  ["หยอดตาขวา ครั้งละ 1 หยด วันละ 4 ครั้ง", "1 หยด", "drop", ["08:00", "12:00", "16:00", "20:00"]]
] as const) {
  it("preserves introducer evidence and the selected measured administration in " + source, () => {
    const p = parseSig(source, { locale: "th" });
    const clause = p.meta.canonical.clauses[0];
    expect(clause.evidence.filter(row => row.lexicalCategory === "connector")
      .map(row => row.spans.map(span => span.text))).toEqual([["ครั้งละ"]]);
    expect(clause.dose).toMatchObject({ value: 1, unit });
    expect(clause.evidence.filter(row => row.lexicalCategory === "dose")
      .map(row => row.spans.map(span => span.text))).toEqual([[amount]]);
    if (unit === "tab") {
      expect(clause.schedule).toMatchObject({ duration: 7, durationUnit: "d", when: ["PC"] });
      expect(clause.schedule?.offset).toBeUndefined();
    } else expect(clause.site?.coding?.code).toBe("1290032005");
    for (const view of [p.meta.canonical.course!, p.fhir, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const input = structuredClone(view);
      const times = nextDueDosesDetailed(input, query).map(d => d.time.slice(11, 16));
      expect(times.slice(0, clocks.length)).toEqual(clocks);
      if (unit === "tab") expect(times).toHaveLength(14);
      expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: 7 * clocks.length, unit });
    }
  });
}

it.each([
  ["รับประทานครั้งละ 1 เม็ด เวลา 08:00 น. ทุกวันจันทร์และศุกร์", 1,
    ["2026-01-02T08:00", "2026-01-05T08:00"], 2],
  ["กินครั้งละ 2 เม็ด เช้าและเย็น", 2,
    ["2026-01-02T07:15", "2026-01-02T18:20"], 28]
] as const)("keeps the marked amount and both scheduled positions in %s", (source, amount, first, totalUnits) => {
  const p = parseSig(source, { locale: "th" });
  const clause = p.meta.canonical.clauses[0];
  expect(clause.evidence.some(e => e.lexicalCategory === "connector" &&
    e.spans.some(span => span.text === "ครั้งละ"))).toBe(true);
  expect(clause.dose).toMatchObject({ value: amount, unit: "tab" });
  const options = { ...query, eventClock: { MORN: "07:15", EVE: "18:20" } };
  for (const view of [p.meta.canonical.course!, p.fhir, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    const dosage = structuredClone(view);
    const times = nextDueDosesDetailed(dosage, options).slice(0, 2).map(d => d.time.slice(0, 16));
    expect(times).toEqual(first);
    expect(calculateTotalUnits({ ...options, dosage })).toMatchObject({ totalUnits, unit: "tab" });
  }
});
