import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages
} from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 2,
  eventClock: { MORN: "08:00", EVE: "18:00" },
  frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] } } };

function publicInputs(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext)), toFhirR5Dosages(JSON.parse(JSON.stringify(parsed.fhirNext)))] as const;
}

it.each([
  { source: "Pour 2 mL into the palm, rub to form foam; then apply twice daily to the affected area.",
    target: "affected area", value: 2, unit: "mL", evening: "20:00" },
  { source: "Pour 1 mL into the palm, rub to form foam; then apply in the morning and in the evening to the face.",
    target: "face", value: 1, unit: "mL", evening: "18:00" },
  { source: "Pour 1 mL into the palm, rub to form foam; then apply 2 g twice daily to the affected area.",
    target: "affected area", value: 2, unit: "g", evening: "20:00" }
])("keeps positional treatment and its exact authored Then for $target ($unit)", ({ source, target, value, unit, evening }) => {
  for (const locale of ["en", "th"] as const) {
    let parsed = parseSig(source);
    for (let generation = 0; generation < 3; generation++) {
      for (const input of publicInputs(parsed)) {
        const [member] = importCanonicalCourse(input).stages[0].administrations;
        expect(member.target?.text).toBe(target);
        expect(member.amounts?.[0]?.quantity).toMatchObject({ value, unit });
        const graph = member.syntax?.instructionGraph;
        const [pour, rub] = graph?.actions ?? [];
        expect(pour.predicate.lemma).toBe("pour");
        expect(pour.args).toContainEqual(expect.objectContaining({ role: "destination", coding: expect.objectContaining({
          code: expect.any(String)
        }) }));
        expect(pour.args).toContainEqual(expect.objectContaining({ role: "amount",
          text: expect.stringMatching(unit === "g" ? /^1 /u : value === 2 ? /^2 /u : /^1 /u) }));
        expect(rub.predicate.lemma).toBe("rub");
        expect(rub.args).toMatchObject([{ role: "result" }]);
        const edge = graph?.relations?.find(item => item.kind === "then" && !item.implicit &&
          (item.administrationTarget ? item.toActionIndex === 1 : item.fromActionIndex === 1));
        expect(edge?.span).toBeDefined();
        expect(edge).toMatchObject(unit === "g" ? { administrationTarget: true, toActionIndex: 1 }
          : { fromActionIndex: 1, toActionIndex: 2 });
        if (unit !== "g") expect(graph?.actions[2].predicate.lemma).toBe("apply");
        const due = nextDueDosesDetailed(input, query);
        expect(due.map(item => item.time)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T" + evening + ":00+00:00"]);
        for (const visit of due) expect(visit.administration.amounts?.[0]?.quantity).toMatchObject({ value, unit });
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: value * 14, unit, quantityKind: "scheduled" });
      }
      if (generation < 2) parsed = parseSig(formatSig(parsed.meta.canonical.course!, "long", { locale,
        realizationMode: "normalized" }), { locale });
    }
  }
});

it.each([
  "Pour 2 mL into waste; rub hands together; then apply twice daily to the affected area.",
  "Pour 2 mL into waste; rub to form foam; then apply twice daily to the affected area.",
  "Pour 2 mL into the left eye; rub to form foam; then apply twice daily to the left arm.",
  "Pour 2 mL into the palm; rub to form foam. Apply twice daily to the affected area.",
  "Pour 2 mL into the palm; rub to form foam; then do not apply twice daily to the affected area."
])("does not make a prepared amount executable in %s", input => {
  for (const wire of publicInputs(parseSig(input))) {
    expect(nextDueDosesDetailed(wire, query).every(item => !item.administration.amounts?.[0]?.quantity)).toBe(true);
    expect(() => calculateTotalUnits({ dosage: wire, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
      .toThrowError(expect.objectContaining({ code: "missing-dose" }));
  }
});
