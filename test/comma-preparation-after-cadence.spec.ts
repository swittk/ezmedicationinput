import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src/index";

describe("a preparation instruction after a comma", () => {
  it.each([
    ["Take 1 tablet daily", "shake well", 1],
    ["Take 5 ml daily", "shake well", 5],
    ["Take 1 tablet daily", "stir well", 1],
    ["Take 1 tablet daily", "mix well", 1]
  ])("keeps the dose, cadence and instruction: %s, %s", (order, advice, dose) => {
    const batch = parseSig(`${order}, ${advice}`);
    const fhir = batch.fhir[0];
    expect(batch.count).toBe(1);
    expect(batch.items[0].meta.leftoverText).toBeUndefined();
    expect(fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(dose);
    expect(fhir.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(fhir.text).toContain(`then ${advice.split(" ")[0]} thoroughly`);
  });

  it("does not throw without an opening verb", () => {
    const p = parseSig("5 ml bid, shake well before use");
    expect(p.meta.canonical.course?.instruction).toBe("5 ml bid, shake well before use");
    expect(p.fhir[0].patientInstruction).toBe("shake well before use");
    expect(p.fhir[0].text).toBe("Use 5 mL twice daily; then shake thoroughly before use.");
  });
});

describe("a preparation instruction after a verbless regimen", () => {
  it.each([", ", " and "])("keeps the dose, cadence and instruction across %j", connector => {
    const batch = parseSig(`5 ml bid${connector}shake well`);
    const fhir = batch.fhir[0];
    expect(batch.count).toBe(1);
    expect(batch.items[0].meta.leftoverText).toBeUndefined();
    expect(fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(5);
    expect(fhir.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(fhir.text).toContain("shake thoroughly");
  });
});

describe("modal handling advice after a conjunction", () => {
  it.each([
    ["may crush the tablet", "may", undefined],
    ["you may crush the tablet", "may", undefined],
    ["you should not crush the tablet", "should", "negate"]
  ] as const)("keeps the scheduled dose and force of %s", (advice, modality, polarity) => {
    const batch = parseSig(`1 tab bid and ${advice}`);
    expect(batch.count).toBe(1);
    const item = batch.items[0];
    expect(item.meta.leftoverText).toBeUndefined();
    expect(item.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(item.fhir.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(item.fhir.text?.toLowerCase()).toContain(polarity ? "should not crush tablet" : "may crush tablet");
    const actions = item.meta.canonical.clauses[0]?.instructionGraph?.actions;
    expect(actions?.map(action => [action.predicate.lemma, action.modality, action.polarity]))
      .toEqual([["crush", modality, polarity]]);
  });
});

it.each(["5 ml bid, shake well before use", "5 ml bid and shake well before use.",
  "5 ml po bid, shake well before use."])("keeps the activity local to the preparation in %s", source => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeUndefined();
  expect(p.meta.canonical.course?.instruction).toBe(source);
  expect(p.fhir[0].patientInstruction).toBe("shake well before use");
  for (const input of [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)),
    structuredClone(p.fhirNext)]) {
    const { stages } = importCanonicalCourse(input);
    expect(stages).toHaveLength(1);
    expect(stages[0].administrations).toHaveLength(1);
    const dose = stages[0].administrations[0];
    expect(dose.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
    expect(dose.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(dose.syntax?.instructionGraph?.actions).toMatchObject([{ predicate: { lemma: "shake" },
      args: [{ role: "manner", conceptId: "thoroughly" }, { role: "activity", relation: "before", conceptId: "use" }] }]);
  }
});
