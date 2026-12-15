import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it("keeps two independently specified meal offsets within one alternative group", () => {
  const parsed = parseSig("Take 1 tablet once daily 15 minutes before breakfast or immediately after dinner");
  expect(parsed.meta.leftoverText ?? "").toBe("");
  for (const wire of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(2);
    expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["ACM"], ["PCV"]]);
    expect(members.map(member => member.schedule?.recurrence?.offset)).toEqual([15, 0]);
    for (const member of members) {
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(member.choice?.groupId).toBeTruthy();
      expect(member.choice?.branchId).toBeTruthy();
    }
    expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
    expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
  }
});

it("keeps both zero-offset conjunction members without creating a stat occurrence", () => {
  const parsed = parseSig("Take 1 tablet twice daily immediately after breakfast and immediately after dinner");
  expect(parsed.meta.leftoverText ?? "").toBe("");
  for (const wire of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].choice).toBeUndefined();
    expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(members[0].schedule?.recurrence).toMatchObject({
      anchors: ["PCM", "PCV"], offset: 0, frequency: 2, period: 1, periodUnit: "d"
    });
  }
});
