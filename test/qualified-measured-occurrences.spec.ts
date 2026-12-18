import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, parseSigAsync } from "../src";

it.each([
  ["at 08:00", ["08:00:00"]],
  ["at 08:00 and 20:00", ["08:00:00", "20:00:00"]]
])("keeps the prescribed amount and occurrence count with %s", async (time, clocks) => {
  const source = `Take 1 tablet ${time} for 4 doses.`;
  const parsed = parseSig(source);
  expect(await parseSigAsync(source)).toEqual(parsed);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const administrations = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(administrations).toHaveLength(1);
    expect(administrations[0]).toMatchObject({
      amounts: [{ quantity: { value: 1 } }],
      schedule: { recurrence: { count: 4, clocks } }
    });
  }
});

it("keeps the two clocks and occurrence count when a separate withholding rule qualifies the administration", () => {
  const parsed = parseSig("Take 1 tablet at 08:00 and 20:00 for 4 doses. Do not take if dizzy");
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const administrations = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(administrations).toHaveLength(1);
    expect(administrations[0]).toMatchObject({
      amounts: [{ quantity: { value: 1 } }],
      schedule: { recurrence: { count: 4, clocks: ["08:00:00", "20:00:00"] } },
      predicate: { kind: "not", condition: { kind: "state", name: "dizzy" } }
    });
  }
});
