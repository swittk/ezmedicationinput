
import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it.each(["", " at 08:00"])("retains the selected tablet, cadence, and as-needed qualification%s", suffix => {
  const result = parseSig("Take 1 tablet once daily as needed" + suffix);
  expect(result.meta.leftoverText).toBeUndefined();
  for (const form of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const stages = importCanonicalCourse(JSON.parse(JSON.stringify(form))).stages;
    expect(stages).toHaveLength(1);
    const [member] = stages[0].administrations;
    expect(stages[0].administrations).toHaveLength(1);
    expect(member.asNeeded).toBe(true);
    expect(member.amounts[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    if (suffix) expect(member.schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
  }
});
