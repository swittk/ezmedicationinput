import { expect, it } from "vitest";
import { AdviceArgumentRole } from "../src/types";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Take 1 tablet after use", "use", "after", "738990001"],
  ["Use after washing", "washing", "after", "738990001"],
  ["Apply to hand before use", "use", "before", "738991002"],
  ["Take 2 capsules after rinse", "clinic-rinse", "after", "738990001"]
] as const)("keeps the timed activity separate from the method in %s", (source, code, relation, method) => {
  const p = parseSig(source, code === "clinic-rinse" ? {
    instructionConceptMap: {
      rinse: { code, role: AdviceArgumentRole.Activity, display: "clinic rinse", i18n: { th: "การล้างของคลินิก" } }
    }
  } : { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const value of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir), toFhirR5Dosages(p.fhirNext)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(value))).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].method?.coding?.[0]?.code).toBe(method);
    expect(rows[0].schedule?.recurrence?.activityTiming).toMatchObject([
      { relation, activity: { coding: { code } } }
    ]);
  }
});

it("keeps the Thai method as an administration before bedtime", () => {
  const p = parseSig("ใช้ก่อนนอน", { locale: "th" });
  const members = p.meta.canonical.course!.stages.flatMap(s => s.administrations);
  expect(members).toHaveLength(1);
  expect(members[0].method?.coding?.[0]?.code).toBe("738990001");
  expect(members[0].schedule?.recurrence?.anchors).toEqual(["HS"]);
  expect(members[0].schedule?.recurrence?.activityTiming).toBeUndefined();
});
