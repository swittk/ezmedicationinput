import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, projectCanonicalCourse } from "../src";

it("retains independently authored weekdays on the selected members of one paired site", () => {
  const text = "Apply to both elbows daily; skip the left-elbow dose on Fridays; skip the right-elbow dose on Mondays";
  const parsed = parseSig(text);
  expect(parsed.meta.leftoverText?.trim() || "").toBe("");
  for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const rows = projectCanonicalCourse(importCanonicalCourse(structuredClone(value))).fhir;
    expect(rows.map(row => [row.site?.text, row.timing?.repeat?.dayOfWeek])).toEqual([
      ["left elbow", ["mon", "tue", "wed", "thu", "sat", "sun"]],
      ["right elbow", ["tue", "wed", "thu", "fri", "sat", "sun"]]
    ]);
  }
});

it("preserves distinct and repeated signed calendar restrictions without sharing weekdays across sides", () => {
  const parsed = parseSig("Apply to both elbows daily; skip the left-elbow dose on Fridays; " +
    "skip the left-elbow dose on Fridays; skip the right-elbow dose on Mondays; skip the left-elbow dose on Sundays");
  expect(parsed.meta.leftoverText?.trim() || "").toBe("");
  for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const restored = importCanonicalCourse(structuredClone(value));
    const rows = projectCanonicalCourse(restored).fhir;
    expect(rows.map(row => [row.site?.text, row.timing?.repeat?.dayOfWeek])).toEqual([
      ["left elbow", ["mon", "tue", "wed", "thu", "sat"]],
      ["right elbow", ["tue", "wed", "thu", "fri", "sat", "sun"]]
    ]);
  }
});
