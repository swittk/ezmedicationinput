import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", durationValue: 2,
  durationUnit: FhirPeriodUnit.Day, eventClock: { HS: "21:00", ACM: "07:30" }, limit: 2 };

it.each([
  { count: "วันละครั้ง", frequency: 1 },
  { count: "วัน ละ ครั้ง", frequency: 1 },
  { count: "วันละ 1 ครั้ง", frequency: 1 },
  { count: "วันละหนึ่งครั้ง", frequency: 1 },
  { count: "ทุกวัน", frequency: 2 },
  { count: "วันละ 2 ครั้ง", frequency: 2 }
])("preserves the cadence selected by $count beside an independently named time", ({ count, frequency }) => {
  const event = "ก่อนนอน และ เวลา 22:00";
  for (const phrase of [count + " " + event, event + " " + count]) {
    const p = parseSig("รับประทาน 1 เม็ด " + phrase, { locale: "th" });
    expect(p.meta.leftoverText).toBeFalsy();
    for (const v of [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)]) {
      const before = JSON.stringify(v);
      expect(importCanonicalCourse(v).stages[0].administrations[0].schedule?.recurrence).toMatchObject({
        anchors: ["HS"], clocks: ["22:00:00"], frequency, period: 1, periodUnit: "d"
      });
      const due = nextDueDosesDetailed(v, query);
      expect(due.map(t => t.time)).toEqual(frequency === 1
        ? ["2027-01-04T22:00:00+00:00", "2027-01-05T22:00:00+00:00"]
        : ["2027-01-04T21:00:00+00:00", "2027-01-04T22:00:00+00:00"]);
      expect(due[0].origins).toHaveLength(frequency === 1 ? 2 : 1);
      expect(calculateTotalUnits({ ...query, dosage: v }).totalUnits).toBe(2 * frequency);
      expect(JSON.stringify(v)).toBe(before);
    }
  }
});

it("keeps a compatible breakfast clock within the authored single daily dose", () => {
  const p = parseSig("รับประทาน 1 เม็ด วันละครั้ง ก่อนอาหารเช้า และ เวลา 07:36");
  for (const v of [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)]) {
    expect(nextDueDosesDetailed(v, query).map(t => t.time)).toEqual(
      ["2027-01-04T07:36:00+00:00", "2027-01-05T07:36:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage: v }).totalUnits).toBe(2);
  }
});
