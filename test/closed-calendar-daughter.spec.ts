import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src/index";

it("keeps a measured dose outside the ordinals of its complete finite calendar", () => {
  const p = parseSig("รับประทาน 1 เม็ด วันละ 1 ครั้ง วันที่ของรอบ 1,8 ทุก 28 วัน เริ่ม 28/9/2569 จำนวน 2 รอบ");
  expect(p.meta.leftoverText).toBeFalsy();
  for (const wire of [p.meta.canonical.course, p.fhir, p.fhirNext]) {
    const c = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const members = c.stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(members[0].schedule?.explicitEvents).toEqual([
      "2026-09-28", "2026-10-05", "2026-10-26", "2026-11-02"
    ]);
  }
});

it("does not seal a genuine disjunction of calendar positions", () => {
  const p = parseSig("Take 1 tablet on January 5, 2027 or January 7, 2027");
  for (const wire of [p.meta.canonical.course, p.fhir, p.fhirNext]) {
    const c = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const members = c.stages[0].administrations;
    expect(members.map(item => item.schedule?.explicitEvents)).toEqual([["2027-01-05"], ["2027-01-07"]]);
    expect(members[0].choice?.groupId).toBeTruthy();
    expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
    expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
  }
});
