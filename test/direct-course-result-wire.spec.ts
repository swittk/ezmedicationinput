import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, projectCanonicalCourse } from "../src";

it.each([
  ["next appointment", "1287351008"],
  ["next visit", "1287351008"],
  ["symptoms improve", "1287353006"]
] as const)("retains the selected non-calendar stop at %s", (ending, code) => {
  const parsed = parseSig("Take 1 tablet daily until " + ending, { locale: "en" });
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const doses = projectCanonicalCourse(course).fhir;
    expect(doses).toHaveLength(1);
    const [row] = doses;
    expect(row.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    expect(row.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(row.timing?.repeat?.boundsPeriod?.end).toBeUndefined();
    expect(row.asNeeded).not.toBe(true);
    expect(row.additionalInstruction?.some(instruction =>
      instruction.coding?.some(coding => coding.system === "http://snomed.info/sct" && coding.code === code)
    )).toBe(true);
  }
});
