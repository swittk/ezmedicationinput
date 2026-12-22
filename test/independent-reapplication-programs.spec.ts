import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, projectCanonicalCourse, toFhirR5Dosages } from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

it("keeps every independent reapplication on its own measured donor, Site and Activity", () => {
  const parsed = parseSig("Apply 1 g to the left knee every 2 hours and reapply to the right knee 30 minutes after swimming. " +
    "Apply 2 g to the left knee every 3 hours and reapply to the right knee 45 minutes after swimming.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  const r6 = fresh(parsed.fhirNext);
  for (const input of [parsed.meta.canonical.course!, fresh(parsed.meta.canonical.course!),
    fresh(parsed.fhir), r6, fresh(toFhirR5Dosages(r6))]) {
    const course = importCanonicalCourse(input);
    const members = course.stages.flatMap(stage => stage.administrations);
    const rows = projectCanonicalCourse(course).fhir;
    expect(members.map((member, i) => [member.amounts?.[0]?.quantity?.value, rows[i].site?.text])).toEqual([
      [1, "left knee"], [1, "right knee"], [2, "left knee"], [2, "right knee"]
    ]);
    expect(members.map(member => member.schedule?.recurrence?.period)).toEqual([2, undefined, 3, undefined]);
    expect(members.map(member => member.schedule?.recurrence?.activityTiming?.[0]?.offset)).toEqual([undefined, 30, undefined, 45]);
  }
});

it("retains the same two typed owners without a final period in Thai", () => {
  const parsed = parseSig("ทา 1 กรัม ที่เข่าซ้าย ทุก 2 ชั่วโมง และทาซ้ำที่เข่าขวา 30 นาทีหลังว่ายน้ำ");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
    const course = importCanonicalCourse(input);
    const rows = projectCanonicalCourse(course).fhir;
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => [row.site?.text, row.doseAndRate?.[0]?.doseQuantity?.value])).toEqual([
      ["เข่าซ้าย", 1], ["เข่าขวา", 1]
    ]);
    expect(members.map(member => member.schedule?.recurrence?.period)).toEqual([2, undefined]);
    expect(members[1].schedule?.recurrence?.activityTiming?.[0]?.offset).toBe(30);
  }
});
