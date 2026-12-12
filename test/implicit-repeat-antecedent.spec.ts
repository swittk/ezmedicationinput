import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 3, durationValue: 1, durationUnit: FhirPeriodUnit.Day };

function views(source: string) {
  const p = parseSig(source);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  ["1 tablet now, repeat 2 tablets if needed", ""],
  ["1 tablet now, repeat 2 tablets if vomiting more than 3 times a day", ""],
  ["1 tablet now, repeat 2 tablets if dizzy or wash hands", "wash"],
  ["1 tablet now, repeat 2 tablets if needed or call the clinic", "call"],
  ["1 tablet now, repeat 2 tablets if vomiting more than 3 times a day or wash hands", "wash"],
  ["1 tablet now, repeat 2 tablets if vomiting more than 3 times a day or call the clinic", "call"]
])("retains the measured antecedent without introducing a method in %s", (source, other) => {
  for (const input of views(source)) {
    const c = importCanonicalCourse(input);
    expect(c.stages).toHaveLength(1);
    expect(c.stages[0].administrations).toHaveLength(1);
    const row = c.stages[0].administrations[0], g = row.syntax?.instructionGraph;
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(row.method).toBeUndefined();
    expect(row.asNeeded).not.toBe(true);
    expect(row.unresolvedFollowUpDose).toBe(true);
    expect(g?.actions.map(action => action.predicate.lemma)).toEqual(other ? ["repeat", other] : ["repeat"]);
    expect(g?.actions[0].args).toMatchObject([{ role: "amount", quantity: { value: 2, unit: "tab" } }]);
    expect(g?.relations?.find(r => r.kind === "if")?.toActionIndex).toBe(0);
    if (other) {
      expect(g?.connectorSpans).toContainEqual(expect.objectContaining({ coordination: "disjunction",
        actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 } }));
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(" or ");
    }
    expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
    expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each(["if needed", "if dizzy", "if vomiting more than 3 times a day"])(
  "requires a separate choice for the bedtime dose after %s", guard => {
    const source = "1 tablet now, repeat 2 tablets " + guard + " or take 3 tablets at bedtime";
    for (const input of views(source)) {
      const rows = importCanonicalCourse(input).stages[0].administrations;
      expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([1, 3]);
      expect(rows[0].syntax?.instructionGraph?.actions[0].args[0].quantity?.value).toBe(2);
      expect(() => nextDueDoses(input, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
      expect(() => calculateTotalUnits({ ...query, dosage: input }))
        .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    }
  });
