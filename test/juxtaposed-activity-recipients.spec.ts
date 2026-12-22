import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4, durationValue: 1, durationUnit: FhirPeriodUnit.Day };

it.each([
  ["Apply 1 g to the left arm before use apply 2 g to the right arm after use", "left arm", "right arm"],
  ["ทา 1 กรัมที่แขนซ้ายก่อนใช้ ทา 2 กรัมที่แขนขวาหลังใช้", "left arm", "right arm"],
  ["Instill 1 drop in the left eye before use instill 2 drops in the right eye after use", "left eye", "right eye"],
  ["หยอดตาซ้าย 1 หยดก่อนใช้ หยอดตาขวา 2 หยดหลังใช้", "left eye", "right eye"]
])("keeps both locally timed doses without an overt connector in %s", (input, first, second) => {
  const p = parseSig(input);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const data of [p.meta.canonical.course!, p.fhir, p.fhirNext,
    toFhirR5Dosages(p.fhir, p.course), toFhirR5Dosages(p.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(data));
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(1);
    expect(stages[0].administrations.map(row => [
      row.target?.text, row.amounts?.[0]?.quantity?.value,
      row.schedule?.recurrence?.activityTiming?.map(event => [event.relation, event.activity.text])
    ])).toEqual([[first, 1, [["before", "use"]]], [second, 2, [["after", "use"]]]]);
    expect(nextDueDosesDetailed(dosage, query)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([
  ["Apply 2 g to the left arm before use apply 2 g to the right arm after use", "left arm", "right arm", "before", "after", 2, 2],
  ["ทา 2 กรัมที่แขนขวาหลังใช้ ทา 1 กรัมที่แขนซ้ายก่อนใช้", "right arm", "left arm", "after", "before", 2, 1],
] as const)("retains distinct original Sites and Event owners when value or order changes: %s", (source, first, second, firstEvent, secondEvent, initial, later) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const dosage = structuredClone(input);
    const course = importCanonicalCourse(dosage);
    expect(course.stages).toHaveLength(1);
    expect(course.stages[0].administrations.map(row => [
      row.target?.text, row.amounts?.[0]?.quantity?.value,
      row.schedule?.recurrence?.activityTiming?.map(event => [event.relation, event.activity.text]),
    ])).toEqual([[first, initial, [[firstEvent, "use"]]], [second, later, [[secondEvent, "use"]]]]);
    expect(nextDueDosesDetailed(dosage, query)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});
