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

function check(source: string, same = false) {
  const times = ["07:30", same ? "12:30" : "13:00", "17:30"].map(t => "2027-01-01T" + t + ":00+00:00");
  for (const dosage of forms(source)) {
    const saved = structuredClone(dosage);
    const members = importCanonicalCourse(dosage).stages[0].administrations;
    expect(members.map(m => m.amounts?.[0].quantity?.value)).toEqual(same ? [1] : [1, 1, 1]);
    expect(members.map(m => m.schedule?.recurrence?.offset)).toEqual(same ? [30] : [30, 60, 30]);
    expect(nextDueDoses(dosage, query)).toEqual(times);
    expect(nextDueDosesDetailed(dosage, query).map(d => d.time)).toEqual(times);
    expect(calculateTotalUnits({ ...query, dosage, durationUnit: FhirPeriodUnit.Day, durationValue: 1 }))
      .toMatchObject({ totalUnits: 3, unit: "tab" });
    for (const form of ["long", "short"] as const) {
      const en = formatSig(dosage, form, { locale: "en", realizationMode: "normalized" });
      const th = formatSig(dosage, form, { locale: "th", realizationMode: "normalized" });
      expect(en.match(/breakfast|lunch|dinner/gi)).toEqual(["breakfast", "lunch", "dinner"]);
      expect(en.match(/30 minutes|1 hour/g)).toEqual(["30 minutes", same ? "30 minutes" : "1 hour", "30 minutes"]);
      expect(en).toMatch(/30 minutes before breakfast.*after lunch.*30 minutes before dinner/);
      expect(en).not.toMatch(/[ก-๙]/);
      expect(th.match(/อาหารเช้า|อาหารกลางวัน|อาหารเย็น/g)).toEqual(["อาหารเช้า", "อาหารกลางวัน", "อาหารเย็น"]);
      expect(th.match(/30 นาที|1 ชั่วโมง/g)).toEqual(["30 นาที", same ? "30 นาที" : "1 ชั่วโมง", "30 นาที"]);
      expect(th).toMatch(/ก่อนอาหารเช้า.*หลังอาหารกลางวัน.*ก่อนอาหารเย็น/);
      expect(th).not.toMatch(/breakfast|lunch|dinner|minutes|hour/i);
    }
    expect(dosage).toStrictEqual(saved);
  }
}

const first = "Take 1 tablet 30 minutes before breakfast and ";
const last = " and 30 minutes before dinner";

it("assigns the offset of a middle meal to that meal alone", () => {
  check(first + "1 hour after lunch" + last);
});

it("preserves the selected offsets across a comma before the last meal", () => {
  check(first + "1 hour after lunch," + last + ".");
});

it("assigns a postposed measure to its Thai meal even when the governor changes", () => {
  check("รับประทาน 1 เม็ด ก่อนอาหารเช้า 30 นาที และหลังอาหารกลางวัน 1 ชั่วโมง และก่อนอาหารเย็น 30 นาที");
});

it("keeps a single shared offset without an extra elapsed duration", () => {
  check(first + "30 minutes after lunch" + last, true);
});
