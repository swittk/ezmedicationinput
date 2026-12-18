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

it.each(["for up to 3 doses", "for at most 3 doses"])("keeps an upper count distinct from the dose with %s", (extent) => {
  const parsed = parseSig(`Take 1 tablet at 08:00 and 20:00 ${extent}.`);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const administrations = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(administrations).toHaveLength(1);
    expect(administrations[0]).toMatchObject({
      amounts: [{ quantity: { value: 1 } }],
      schedule: { recurrence: { countMax: 3, clocks: ["08:00:00", "20:00:00"] } }
    });
    expect(administrations[0].schedule?.recurrence?.count).toBeUndefined();
  }
});

it("keeps a course total and an independent daily cap on the same timed recipient", () => {
  const source = "Take 1 tablet at 08:00 and 20:00 for 3 doses, maximum 1 dose per day.";
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const administrations = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(administrations).toHaveLength(1);
    expect(administrations[0]).toMatchObject({
      amounts: [{ quantity: { value: 1 } }],
      schedule: {
        recurrence: {
          count: 3, clocks: ["08:00:00", "20:00:00"], occurrenceCap: { max: 1, period: 1, periodUnit: "d" }
        }
      }
    });
  }
});
