import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, projectCanonicalCourse } from "../src";

it.each([
  ["Apply 1 g to scalp and forehead BID, then 2 g BID",
    [[1, "scalp"], [1, "forehead"], [2, "scalp"], [2, "forehead"]]],
  ["Apply 2 mL to left forearm where itchy and right forearm where irritated in the morning",
    [[2, "left forearm"], [2, "right forearm"]]],
  ["Apply 1 mL to left knee where painful and right knee where there is rash at bedtime",
    [[1, "left knee"], [1, "right knee"]]]
] as const)("retains authored grouped Sites, quantities and positional timing: %s", (source, expected) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const c = parsed.meta.canonical.course!;
  const wire = projectCanonicalCourse(c);
  for (const value of [c, wire.fhir, wire.fhirNext]) {
    const input = JSON.parse(JSON.stringify(value));
    const stages = importCanonicalCourse(input).stages;
    const rows = stages.flatMap(stage => stage.administrations);
    expect(rows.map(a => [a.amounts?.[0]?.quantity?.value, a.target?.text])).toEqual(expected);
    expect(rows.every(a => a.schedule?.recurrence?.frequency || a.schedule?.recurrence?.anchors?.length)).toBe(true);
    if (expected.length === 4) expect(stages.map(s => s.administrations.length)).toEqual([2, 2]);
  }
});

it("never uses an earlier unrelated group instead of the explicitly named administration Site", () => {
  const parsed = parseSig("Avoid eyes and lips and apply 1 g to the cheek");
  const c = parsed.meta.canonical.course!;
  const wire = projectCanonicalCourse(c);
  for (const value of [c, wire.fhir, wire.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(value))).stages.flatMap(stage => stage.administrations);
    const measured = rows.filter(a => a.amounts?.some(amount => amount.quantity?.value === 1));
    expect(measured.map(a => a.target?.text?.toLowerCase())).toEqual(["cheek"]);
  }
  expect(parsed.meta.leftoverText ?? parsed.longText).toMatch(/avoid eyes and lips/i);
});
