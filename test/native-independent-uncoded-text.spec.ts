import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig } from "../src";

it("retains independent uncoded advice as separate sentences without adding a dose", () => {
  const advice = ["Arrange a ride home", "Keep the envelope", "Bring the appointment card"];
  const source = "Take 1 tablet daily. Do not drive. " + advice.join(". ") + ".";
  const parsed = parseSig(source, { locale: "en" });
  expect(parsed.meta.leftoverText ?? "").toBe("");
  expect(parsed.meta.canonical.clauses[0].dose).toEqual({ value: 1, unit: "tab" });
  for (const wire of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
    const input = JSON.parse(JSON.stringify(wire));
    const course = importCanonicalCourse(input);
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members.filter(member => member.amounts?.length)).toHaveLength(1);
    const rendered = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    let previous = rendered.indexOf("Do not drive.");
    expect(previous).toBeGreaterThanOrEqual(0);
    for (const text of advice) {
      const next = rendered.indexOf(text + ".");
      expect(next).toBeGreaterThan(previous);
      expect(rendered.indexOf(text, next + 1)).toBe(-1);
      previous = next;
    }
  }
});
