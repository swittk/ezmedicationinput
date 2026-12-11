import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", eventClock: { MORN: "08:00", EVE: "17:00", HS: "22:00" },
  durationValue: 7, durationUnit: FhirPeriodUnit.Day };

function views(source: string) {
  const parsed = parseSig(source, { locale: "th" });
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
    JSON.parse(JSON.stringify(parsed.fhirNext))];
}

const prepared = "ละลาย 1 เม็ดในน้ำ แล้วดื่ม";
const calendar = " วันจันทร์และวันพุธ ";
const comparison = "ถ้าชีพจร < 60";

it.each([
  { lead: prepared, anchors: "ตอนเช้าและก่อนนอน", hold: "ก่อนนอน", retained: "08:00", later: "22:00", dose: 1 },
  { lead: "ละลาย 2 เม็ดในน้ำ แล้วดื่ม", anchors: "ตอนเช้าและก่อนนอน", hold: "ก่อนนอน",
    retained: "08:00", later: "22:00", dose: 2 },
  { lead: prepared, anchors: "ตอนเช้าและตอนเย็น", hold: "เย็น", retained: "08:00", later: "17:00", dose: 1 },
  { lead: prepared, anchors: "ตอนเช้าและก่อนนอน", hold: "เช้า", retained: "22:00", later: "22:00", dose: 1 },
  { lead: prepared, anchors: "ก่อนนอนและตอนเช้า", hold: "ก่อนนอน", retained: "08:00", later: "22:00", dose: 1 }
])("shares the calendar in $lead$anchors when only $hold is conditional", ({ lead, anchors, hold, retained, later, dose }) => {
  const source = lead + anchors + calendar + "งดยามื้อ" + hold + comparison;
  for (const input of views(source)) {
    const before = JSON.stringify(input);
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(2);
    for (const m of members) {
      expect(m.amounts?.[0].quantity).toMatchObject({ value: dose, unit: "tab" });
      expect(m.schedule?.recurrence?.dayOfWeek).toEqual(["mon", "wed"]);
      expect(m.syntax?.instructionGraph?.actions.slice(0, 2).map(a => a.predicate.lemma))
        .toEqual(["dissolve", "drink"]);
    }
    for (const pulse of [50, 80]) {
      const evaluateCondition = (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
        evaluateMedicationCondition(condition, { ชีพจร: pulse });
      const times = pulse === 50 ? [retained] : ["08:00", later];
      const due: string[] = [];
      for (const day of ["2027-01-04", "2027-01-06"]) {
        for (const time of times) due.push(day + "T" + time + ":00+00:00");
      }
      expect(nextDueDoses(input, { ...query, evaluateCondition, limit: due.length })).toEqual(due);
      expect(calculateTotalUnits({ ...query, dosage: input, evaluateCondition }))
        .toMatchObject({ totalUnits: due.length * dose, unit: "tab" });
    }
    expect(JSON.stringify(input)).toBe(before);
  }
});
