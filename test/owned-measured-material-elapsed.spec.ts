import { expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceRelation, calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 8 };
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
function forms(source: string) {
  const read = parseSig(source, { locale: "en" });
  return [read.meta.canonical.course!, clone(read.fhir), clone(read.fhirNext), clone(toFhirR5Dosages(read.fhirNext))];
}

it.each([
  ["Rinse with 12 mL of warm water for 20 seconds.", 12, 20, false],
  ["Rinse with 10 mL water 15 seconds then spit", 10, 15, true],
  ["Rinse with 10 mL water for 15 seconds then spit.", 10, 15, true],
  ["Rinse with 10 mL water 15 seconds then spit.", 10, 15, true]
])("keeps measured material and physical elapsed time on the exact local procedure: %s", (source, ml, seconds, sequel) => {
  for (const wire of forms(source)) {
    const course = importCanonicalCourse(wire), rows = course.stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].schedule).toBeUndefined();
    expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: ml, unit: "mL" });
    const graph = rows[0].syntax?.instructionGraph;
    expect(graph?.actions.map(frame => frame.predicate.lemma)).toEqual(sequel ? ["rinse", "spit"] : ["rinse"]);
    expect(graph?.actions[0].args).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: AdviceArgumentRole.Substance, relation: AdviceRelation.With }),
      expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: ml, unit: "mL" } }),
      expect.objectContaining({ role: AdviceArgumentRole.Duration, quantity: { value: seconds, unit: "s" } })
    ]));
    if (sequel) {
      expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: AdviceRelation.Then }));
      expect(graph?.actions[1].args).toHaveLength(0);
      for (const locale of ["en", "th"] as const) {
        const wording = formatSig(wire, "long", { locale, realizationMode: "roundtrip" });
        expect(wording).toMatch(locale === "th" ? /ล้างออก.*บ้วนทิ้ง/u : /rinse.*spit/iu);
        const generated = parseSig(wording, { locale });
        expect(generated.meta.leftoverText).toBeFalsy();
        const generatedRows = generated.meta.canonical.course!.stages.flatMap(stage => stage.administrations);
        const generatedGraph = generatedRows[0].syntax?.instructionGraph;
        expect(generatedGraph?.actions.map(frame => frame.predicate.lemma)).toEqual(["rinse", "spit"]);
        expect(generatedGraph?.actions[0].args).toEqual(expect.arrayContaining([
          expect.objectContaining({ role: AdviceArgumentRole.Substance, relation: AdviceRelation.With, conceptId: "water" }),
          expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: ml, unit: "mL" } }),
          expect.objectContaining({ role: AdviceArgumentRole.Duration, quantity: { value: seconds, unit: "s" } })
        ]));
        expect(generatedGraph?.relations).toContainEqual(expect.objectContaining({
          kind: AdviceRelation.Then, fromActionIndex: 0, toActionIndex: 1,
        }));
        expect(nextDueDosesDetailed(generated.meta.canonical.course!, query)).toEqual([]);
      }
    }
    expect(nextDueDosesDetailed(wire, query)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage: wire, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toThrow(expect.objectContaining({ code: "timing-required" }));
  }
});

it("does not donate a rinse's measured material to an independently timed tablet program", () => {
  for (const wire of forms("Rinse with 15 mL of warm water for 30 seconds. Take 2 tablets daily at 22:00.")) {
    const due = nextDueDosesDetailed(wire, query).filter(dose => dose.time < "2027-01-03");
    expect(due.map(dose => dose.time.slice(11, 19))).toEqual(["22:00:00", "22:00:00"]);
    expect(calculateTotalUnits({ dosage: wire, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 4, unit: "tab" });
  }
});
