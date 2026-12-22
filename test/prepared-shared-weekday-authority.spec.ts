import { expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";
import { FhirPeriodUnit } from "../src/types";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", eventClock: { MORN: "08:00", HS: "22:00" },
  durationValue: 7, durationUnit: FhirPeriodUnit.Day };
const lead = "ละลาย 1 เม็ดในน้ำ แล้วดื่มตอนเช้าและก่อนนอน";
function views(source: string) {
  const result = parseSig(source, { locale: "th" });
  expect(result.meta.leftoverText).toBeFalsy();
  return [result.meta.canonical.course, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhirNext)]
    .map(v => JSON.parse(JSON.stringify(v)));
}

it.each([[lead, undefined, 14], [lead + " วันจันทร์และวันพุธ", ["mon", "wed"], 4]] as const)(
  "retains the original dissolved dose and both authored positions in %s", (source, days, total) => {
    for (const input of views(source)) {
      const course = importCanonicalCourse(input);
      const rows = course.stages.flatMap(stage => stage.administrations);
      expect(course.instruction).toBe(source);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[0].schedule?.recurrence?.anchors).toEqual(["MORN", "HS"]);
      expect(rows[0].schedule?.recurrence?.dayOfWeek).toEqual(days);
      expect(rows[0].syntax?.instructionGraph?.primaryOwnership).toMatchObject({
        dose: { actionIndex: 0 }, administrationActionIndex: 1
      });
      expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([
        "2027-01-04T08:00:00+00:00", "2027-01-04T22:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(total);
    }
  }
);
