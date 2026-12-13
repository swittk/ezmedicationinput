import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const start = "2027-01-04T00:00:00Z";
const query = {
  orderedAt: start, from: start, timeZone: "UTC", limit: 2,
  durationValue: 7, durationUnit: FhirPeriodUnit.Day,
  frequencyDefaults: { byCode: { QD: ["07:45"] }, byFrequency: { "freq:1/d": ["07:45"] } }
};

function views(source: string, locale = "th") {
  const result = parseSig(source, { locale });
  expect(result.meta.leftoverText).toBeFalsy();
  return [result.meta.canonical.course!, result.fhir, result.fhirNext,
    toFhirR5Dosages(result.fhir), toFhirR5Dosages(result.fhirNext)].map(value => JSON.parse(JSON.stringify(value)));
}

it.each([
  ["วันละครั้ง", "07:45"],
  ["เวลา 08:00 น.", "08:00"]
])("keeps the need on the oral tablet before a separate measured eye instruction %s", (timing, clock) => {
  const source = "รับประทาน 1 เม็ด เมื่อมีอาการปวด หยอดตาทั้งสองข้าง ข้างละ 2 หยด " + timing;
  for (const dosage of views(source)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows.map(row => [row.amounts?.[0]?.quantity?.value, row.amounts?.[0]?.quantity?.unit,
      row.target?.text, !!row.asNeeded, !!row.choice])).toEqual([
      [1, "tab", undefined, true, false], [2, "drop", "both eyes", false, false]
    ]);
    expect(rows[1]).toMatchObject({ targetCount: 2, doseAllocation: "per-target" });
    expect(rows[0].schedule?.recurrence).toBeUndefined();
    expect(nextDueDosesDetailed(dosage, query).map(d => [d.time.slice(11, 16), d.administration.target?.text]))
      .toEqual([[clock, "both eyes"], [clock, "both eyes"]]);
    expect(() => calculateTotalUnits({ dosage, ...query })).toThrow(expect.objectContaining({ code: "timing-required" }));
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
      .toMatch(/Take 1 tablet orally as needed for pain.*Instill 2 drops.*in each eye/);
    expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
      .toMatch(/1 เม็ด.*เมื่อมีอาการปวด.*หยอดตาข้างละ 2 หยด/);
  }
});

it("counts only the written drops per eye in a standalone daily order", () => {
  for (const dosage of views("หยอดตาทั้งสองข้าง ข้างละ 2 หยด วันละครั้ง")) {
    expect(calculateTotalUnits({ dosage, ...query })).toMatchObject({
      unit: "drop", totalUnits: 28, quantityKind: "scheduled"
    });
  }
});

it("keeps the terminal tablet clock separate from the following daily eye dose", () => {
  for (const dosage of views("Take 1 tablet at 20:00 instill 2 drops in each eye once daily.", "en")) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows.map(m => [m.amounts?.[0]?.quantity?.unit, m.schedule?.recurrence?.clocks]))
      .toEqual([["tab", ["20:00:00"]], ["drop", undefined]]);
    expect(rows[1].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(nextDueDosesDetailed(dosage, query).map(d => [d.time.slice(11, 16), d.administration.amounts?.[0]?.quantity?.unit]))
      .toEqual([["07:45", "drop"], ["20:00", "tab"]]);
    expect(() => calculateTotalUnits({ dosage, ...query }))
      .toThrow(expect.objectContaining({ code: "incompatible-dose-units" }));
  }
});

it("keeps the final indication with the second independently clocked recipient", () => {
  const source = "รับประทาน 1 เม็ด เวลา 20:00 น. หยอดตาทั้งสองข้าง ข้างละ 2 หยด เวลา 08:00 น. เมื่อมีอาการปวด";
  for (const dosage of views(source)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages).toHaveLength(1);
    expect(stages[0].administrations.map(m => [m.amounts?.[0]?.quantity?.unit, m.schedule?.recurrence?.clocks, !!m.asNeeded]))
      .toEqual([["tab", ["20:00:00"], false], ["drop", ["08:00:00"], true]]);
    const label = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    expect(label.split("as needed for pain")).toHaveLength(2);
    expect(label).toContain("Instill 2 drops at 8:00 am as needed for pain in each eye");
  }
});

it("keeps the tablet due whichever eye-drop clock is selected", () => {
  const source = "Take 1 tablet at 20:00 instill 2 drops in each eye at 08:00 or 09:00.";
  for (const dosage of views(source, "en")) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows.map(m => [m.amounts?.[0]?.quantity?.unit, m.schedule?.recurrence?.clocks, !!m.choice]))
      .toEqual([["tab", ["20:00:00"], false], ["drop", ["08:00:00"], true], ["drop", ["09:00:00"], true]]);
    expect(rows[1].choice?.groupId).toBe(rows[2].choice?.groupId);
    expect(rows[1].choice?.branchId).not.toBe(rows[2].choice?.branchId);
    expect(() => calculateTotalUnits({ dosage, ...query }))
      .toThrow(expect.objectContaining({ code: "alternative-choice-required" }));
    for (const [i, time] of ["08:00", "09:00"].entries()) {
      const choice = rows[i + 1].choice!;
      const options = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(nextDueDosesDetailed(dosage, options).map(d => [d.time.slice(11, 16), d.administration.amounts?.[0]?.quantity?.unit]))
        .toEqual([[time, "drop"], ["20:00", "tab"]]);
      expect(() => calculateTotalUnits({ dosage, ...options }))
        .toThrow(expect.objectContaining({ code: "incompatible-dose-units" }));
    }
  }
});
