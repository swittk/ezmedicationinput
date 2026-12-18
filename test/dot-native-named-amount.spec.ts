import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Take metformin 1 tablet before breakfast", [[1, "tab", "ACM"]]],
  ["Inject insulin 5 units before breakfast and 8 units before dinner", [[5, "U", "ACM"], [8, "U", "ACV"]]],
  ["ฉีดอินซูลิน 5 ยูนิตก่อนอาหารเช้า และ 8 ยูนิตก่อนอาหารเย็น", [[5, "U", "ACM"], [8, "U", "ACV"]]],
  ["Inject insulin 5 units before breakfast and inject insulin 8 units before dinner",
    [[5, "U", "ACM"], [8, "U", "ACV"]]],
  ["Take metformin 1 tablet before breakfast and take metformin 2 tablets before dinner",
    [[1, "tab", "ACM"], [2, "tab", "ACV"]]],
  ["ฉีดอินซูลิน 5 ยูนิตก่อนอาหารเช้า และฉีดอินซูลิน 8 ยูนิตก่อนอาหารเย็น",
    [[5, "U", "ACM"], [8, "U", "ACV"]]],
  ["ฉีดอินซูลิน 5 ยูนิตก่อนอาหารเช้า และ 8 ยูนิตก่อนอาหารเย็น งดน้ำหากน้ำตาลต่ำกว่า 70",
    [[5, "U", "ACM"], [8, "U", "ACV"]]]
] as const)("keeps the named product and independently selected dose schedule: %s", (source, expected) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeUndefined();
  expect(parsed.fhirNext.renderedInstruction).toBe(source);
  const forms = [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext];
  for (const form of forms) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(form)));
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members.map(member => [member.amounts?.[0]?.quantity?.value, member.amounts?.[0]?.quantity?.unit,
      member.schedule?.recurrence?.anchors?.[0]])).toEqual(expected);
    for (const member of members) expect(member.conditionTarget).toBeUndefined();
  }
});
