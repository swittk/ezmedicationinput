import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src/index";

describe("a timed undosed step before a dosed command", () => {
  it.each([
    "Wash for 10 minutes; take 1 tablet",
    "Wash for 10 minutes. Take 1 tablet",
    "Wash the area for 10 minutes; take 1 tablet",
    "Wash for 10 days; take 1 tablet"
  ])("keeps both the step and the later dose: %s", (input) => {
    const items = parseSig(input).items;
    expect(items.map(item => item.meta.leftoverText)).toEqual([undefined, undefined]);
    expect(items.map(item => item.fhir.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([undefined, 1]);
    expect(items[0].fhir.method?.text).toBe("Wash");
    // The step's duration stays with the step; it is no course of the tablet.
    expect(items[1].fhir.timing?.repeat).toBeUndefined();
  });

  it("keeps the later dose when each wire is read back", () => {
    const result = parseSig("Wash for 10 minutes; take 1 tablet");
    for (const wire of [result.meta.canonical.course!, toFhirR5Dosages(result.fhir, result.course), result.fhirNext]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
      const amounts = course.stages.flatMap(stage => stage.administrations)
        .map(member => member.amounts?.[0]?.quantity?.value);
      expect(amounts).toContain(1);
    }
  });

  it("leaves the later command its own schedule and course", () => {
    const items = parseSig("Wash for 10 minutes; take 1 tablet twice daily for 5 days").items;
    expect(items).toHaveLength(2);
    expect(items[1].fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(items[1].fhir.timing?.repeat).toMatchObject({
      frequency: 2, period: 1, periodUnit: "d", boundsDuration: { value: 5, unit: "days" }
    });
  });

  it("does not turn a prohibited wash into an administration", () => {
    const items = parseSig("Do not wash for 10 minutes; take 1 tablet").items;
    expect(items).toHaveLength(1);
    expect(items[0].fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
  });
});

it.each([
  ["Rinse for 10 minutes then take 1 tablet", "rinse", [1]],
  ["Rinse for 10 minutes, then take 1 tablet", "rinse", [1]],
  ["Rinse for 10 minutes. Then take 1 tablet.", "rinse", [1]],
  ["Wait for 10 minutes then take 1 tablet", "wait", [1]],
  ["Leave on for 10 minutes then take 1 tablet", "leave", [1]],
  ["Shake for 10 minutes then take 1 tablet", "shake", [1]],
  ["Wash for 10 minutes then take 1 tablet", "wash", [1]],
  ["ล้าง 10 นาที แล้วกิน 1 เม็ด", "wash", [1]],
  ["Take 2 tablets, then rinse for 10 minutes then take 1 tablet", "rinse", [2, 1]]
] as const)("retains the elapsed Action before the separately authored Dose: %s", (input, lemma, expected) => {
  const parsed = parseSig(input);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const view of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const members = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
    expect(members.flatMap(member => member.amounts?.flatMap(amount => amount.quantity ? [amount.quantity.value] : []) ?? []))
      .toEqual(expected);
    const steps = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? [])
      .filter(action => action.predicate.lemma === lemma);
    expect(steps).toHaveLength(1);
    expect(steps[0].args).toContainEqual(expect.objectContaining({ role: "duration", quantity: expect.objectContaining({ value: 10 }) }));
    expect(members.filter(member => member.amounts?.length).every(member => !member.schedule?.recurrence)).toBe(true);
  }
});

it("lets a registered provider's elapsed procedure enter the same Then relation", () => {
  const parsed = parseSig("Blot the area for 10 minutes then take 1 tablet", {
    instructionActionMap: { blot: { code: "clinic-blot", display: "Blot", semanticClass: "procedure",
      procedural: true, argumentParser: "object-duration" } }
  });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const dosage of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.flatMap(row => row.amounts ?? []).map(amount => amount.quantity?.value)).toEqual([1]);
    const procedures = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    expect(procedures).toContainEqual(expect.objectContaining({ predicate: expect.objectContaining({ lemma: "clinic-blot" }),
      args: expect.arrayContaining([expect.objectContaining({ role: "duration", quantity: expect.objectContaining({ value: 10 }) })]) }));
  }
});
