import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, projectCanonicalCourse } from "../src";

it.each([
  "1 tab morning 2 tab evening for 2 weeks",
  "1 เม็ดเช้า 2 เม็ดเย็นเป็นเวลา 2 สัปดาห์"
])("preserves each independently authored Amount under the shared Course: %s", text => {
  const parsed = parseSig(text);
  expect(parsed.meta.leftoverText ?? "").toBe("");
  for (const wire of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(2);
    expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["EVE"]]);
    for (let i = 0; i < members.length; i++) {
      expect(members[i].amounts?.[0]?.quantity).toMatchObject({ value: i + 1, unit: "tab" });
      expect(members[i].schedule?.recurrence?.courseLength?.value).toBe(2);
      expect(members[i].choice).toBeUndefined();
    }
    for (const row of projectCanonicalCourse(course).fhir)
      expect(row.timing?.repeat?.boundsDuration).toMatchObject({ value: 2, code: "wk" });
  }
});

it("keeps both scheduled occasions when the two identical Amounts can be represented by one row", () => {
  const parsed = parseSig("1 tab morning 1 tab evening for 2 weeks");
  expect(parsed.meta.leftoverText ?? "").toBe("");
  for (const wire of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(members[0].schedule?.recurrence?.anchors).toEqual(["MORN", "EVE"]);
    expect(projectCanonicalCourse(course).fhir[0].timing?.repeat?.boundsDuration)
      .toMatchObject({ value: 2, code: "wk" });
  }
});
