import { expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

function views(parsed: ReturnType<typeof parseSig>) {
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))];
}

it("keeps the provider's measured volume on its own Action, not on the dosing schedule", () => {
  const result = parseSig("Calibrate 5 mL with oral syringe. Take 2.5 mL twice daily.", {
    instructionActionMap: { calibrate: { code: "clinic-measure", display: "Calibrate", semanticClass: "measure",
      procedural: true, acceptsAmount: true, definesDose: true,
      argumentParser: "object-amount-material", realizer: "object-amount-material" } }
  });
  const from = "2027-01-01T00:00:00Z";
  const query = { orderedAt: from, from, timeZone: "UTC", limit: 2, durationValue: 1, durationUnit: "d" as const };
  for (const dosage of views(result)) {
    const members = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 2.5, unit: "mL" });
    const prepare = members[0].syntax?.instructionGraph?.actions[0];
    expect(prepare?.predicate.lemma).toBe("clinic-measure");
    expect(prepare?.args).toEqual(expect.arrayContaining([expect.objectContaining({
      role: "amount", quantity: { value: 5, unit: "mL" }
    }), expect.objectContaining({ role: "material", text: "oral syringe" })]));
    expect(nextDueDoses(dosage, query)).toHaveLength(2);
    expect(calculateTotalUnits({ dosage, ...query })).toMatchObject({ totalUnits: 5, unit: "mL" });
  }
});

it.each([
  ["Measure 5 mL of compound A. Take 2.5 mL of compound B twice daily.", [5, 2.5]],
  ["Measure 5 mL. Take 2 tablets daily.", [5, 2]]
] as const)("does not infer common product identity from quantities or adjacency: %s", (s, expected) => {
  for (const input of views(parseSig(s))) {
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members.map(m => m.amounts?.[0]?.quantity?.value)).toEqual(expected);
    expect(members[0].schedule?.recurrence).toBeUndefined();
    expect(members[1].syntax?.instructionGraph?.actions.some(a => a.predicate.lemma === "measure") ?? false).toBe(false);
  }
});
