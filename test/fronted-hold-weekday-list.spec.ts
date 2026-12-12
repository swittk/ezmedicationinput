import { expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";
import { AdviceArgumentRole, FhirPeriodUnit } from "../src/types";

const week = {
  from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC",
  eventClock: { MORN: "08:00", HS: "22:00" }, limit: 20, durationValue: 7, durationUnit: FhirPeriodUnit.Day
};

function views(source: string) {
  const p = parseSig(source);
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course), toFhirR5Dosages(p.fhirNext)]
    .map(x => JSON.parse(JSON.stringify(x)) as typeof x);
}

it("keeps the complete alternative calendar on the adjacent withholding directive", () => {
  const days = "วันจันทร์หรือวันพุธ";
  for (const [source, calendar] of [
    ["รับประทาน 1 เม็ด วันละ 2 ครั้ง เช้า และ ก่อนนอน เป็นเวลา 7 วัน " + days + " งดยามื้อก่อนนอน", days],
    ["รับประทาน 1 เม็ด วันละ 2 ครั้ง " + days + " งดยามื้อก่อนนอน", days],
    ["Take 1 tablet morning and at bedtime for 7 days; on Monday or Wednesday, hold the bedtime dose", "Monday or Wednesday"]
  ]) {
    for (const dosage of views(source)) {
      const course = importCanonicalCourse(dosage);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(course.instruction).toBe(source);
      expect(members).toHaveLength(1);
      expect(members[0].choice).toBeUndefined();
      expect(members[0].schedule?.recurrence?.dayOfWeek).toBeUndefined();
      const held = members[0].syntax?.instructionGraph?.actions.filter(a =>
        a.predicate.semanticClass === "withhold-administration");
      expect(held).toHaveLength(1);
      expect(held?.[0].args.filter(a => a.role === AdviceArgumentRole.Time).map(a => a.text)).toEqual([calendar]);
      expect(calculateTotalUnits({ dosage, ...week })).toMatchObject({ totalUnits: 14, unit: "tab" });
    }
  }
});

it("carries the stated course and both daily positions into each bare weekday alternative", () => {
  for (const source of [
    "รับประทาน 1 เม็ด วันละ 2 ครั้ง เช้า และ ก่อนนอน เป็นเวลา 7 วัน วันจันทร์หรือวันพุธ",
    "รับประทาน 1 เม็ด วันละ 2 ครั้ง เช้า และ ก่อนนอน วันจันทร์หรือวันพุธ เป็นเวลา 7 วัน",
    "Take 1 tablet morning and at bedtime for 7 days on Monday or Wednesday"
  ]) {
    for (const dosage of views(source)) {
      const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(() => nextDueDoses(dosage, week)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
      members.forEach((member, index) => {
        const { groupId, branchId } = member.choice!;
        const alternativeChoices = { [groupId]: branchId };
        const day = index ? "2027-01-06" : "2027-01-04";
        expect(nextDueDoses(dosage, { ...week, alternativeChoices })).toEqual([
          day + "T08:00:00+00:00", day + "T22:00:00+00:00"
        ]);
        expect(calculateTotalUnits({ dosage, ...week, alternativeChoices, durationValue: 21 }))
          .toMatchObject({ totalUnits: 2, unit: "tab" });
      });
    }
  }
});
