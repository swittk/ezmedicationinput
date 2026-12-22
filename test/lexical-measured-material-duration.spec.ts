import { expect, it } from "vitest";
import { AdviceArgumentRole, FhirPeriodUnit, calculateTotalUnits, formatSig, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const original = "Rinse mouth with 15 mL water 30 seconds then spit.";
const query = { from: "2027-01-01", orderedAt: "2027-01-01", timeZone: "UTC",
  durationValue: 1, durationUnit: FhirPeriodUnit.Day, limit: 5 };
const wires = (parsed: ReturnType<typeof parseSig>) => {
  const r6 = structuredClone(parsed.fhirNext);
  return [structuredClone(parsed.meta.canonical.course!), structuredClone(parsed.fhir), r6, structuredClone(toFhirR5Dosages(r6))];
};
it.each(["en", "th"] as const)("retains the same measured Material, duration and Then after generated %s wording", locale => {
  const parsed = parseSig(original, { locale: "en" });
  const literal = formatSig(parsed.meta.canonical.course!, "long", { locale, realizationMode: "normalized" });
  const reparsed = parseSig(literal, { locale });
  expect(reparsed.meta.leftoverText).toBeFalsy();
  for (const input of wires(reparsed)) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const [row] = rows, graph = row.syntax?.instructionGraph;
    expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["rinse_mouth", "spit"]);
    expect(graph?.relations).toMatchObject([{ kind: "then", fromActionIndex: 0, toActionIndex: 1 }]);
    expect(graph?.actions[0].args.find(arg => arg.role === AdviceArgumentRole.Substance)?.quantity)
      .toMatchObject({ value: 15, unit: "mL" });
    expect(graph?.actions[0].args.find(arg => arg.role === AdviceArgumentRole.Duration)?.quantity)
      .toMatchObject({ value: 30, unit: "s" });
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 15, unit: "mL" });
    expect(row.schedule).toBeUndefined();
    expect(nextDueDoses(input, query)).toEqual([]);
    expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("does not follow a connective inside a longer declared Material", () => {
  const parsed = parseSig(original, { instructionConceptMap: {
    "water 30 seconds then spit": { code: "clinic-material", display: "Whole selected Material", role: AdviceArgumentRole.Material },
  } });
  for (const input of wires(parsed)) {
    const [row] = importCanonicalCourse(input).stages[0].administrations;
    expect(row.syntax?.instructionGraph?.actions.map(action => action.predicate.lemma)).toEqual(["rinse_mouth"]);
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 15, unit: "mL" });
    expect(nextDueDoses(input, query)).toEqual([]);
  }
});
