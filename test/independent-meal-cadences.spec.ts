import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses,
  nextDueDosesDetailed, parseSig
} from "../src";

const start = "2027-01-01T00:00:00Z";
const query = {
  from: start, orderedAt: start, timeZone: "UTC", limit: 3,
  eventClock: { CM: "08:00", CD: "12:00", CV: "18:00" }
};

function forms(source: string) {
  const parsed = parseSig(source);
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  return [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)];
}

function check(source: string) {
  const times = ["07:30", "13:00", "17:30"].map(t => "2027-01-01T" + t + ":00+00:00");
  for (const dosage of forms(source)) {
    const saved = structuredClone(dosage);
    const members = importCanonicalCourse(dosage).stages[0].administrations;
    expect(members.map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 1, 1]);
    expect(members.map(m => m.schedule?.recurrence?.frequency)).toEqual([1, 1, 1]);
    expect(members.map(m => m.schedule?.recurrence?.offset)).toEqual([30, 60, 30]);
    expect(nextDueDoses(dosage, query)).toEqual(times);
    expect(nextDueDosesDetailed(dosage, query).map(d => d.time)).toEqual(times);
    expect(calculateTotalUnits({ ...query, dosage, durationUnit: FhirPeriodUnit.Day, durationValue: 1 }))
      .toMatchObject({ totalUnits: 3, unit: "tab" });
    const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
    expect(en).not.toContain("twice daily");
    expect(en).toMatch(/before breakfast.*after lunch.*before dinner/i);
    expect(th).not.toContain("วันละ 2 ครั้ง");
    expect(th).toMatch(/ก่อนอาหารเช้า.*หลังอาหารกลางวัน.*ก่อนอาหารเย็น/);
    expect(dosage).toStrictEqual(saved);
  }
}

const pair = "Take 1 tablet twice daily 30 minutes before breakfast and 1 hour after lunch";
const evening = " and 30 minutes before dinner";

it("closes the shared daily count when dinner has its own recurrence", () => {
  check(pair + evening + " once daily");
});

it("preserves the same daily count across a comma before the dinner dose", () => {
  check(pair + "," + evening + " once daily");
});

it("keeps an unresolved count when three meal positions share only two doses", () => {
  for (const dosage of forms(pair + evening)) {
    const members = importCanonicalCourse(dosage).stages[0].administrations;
    expect(members.map(m => m.schedule?.recurrence?.frequency)).toEqual([2, 2, 2]);
    expect(() => calculateTotalUnits({ ...query, dosage, durationUnit: FhirPeriodUnit.Day, durationValue: 1 }))
      .toThrow();
  }
});
