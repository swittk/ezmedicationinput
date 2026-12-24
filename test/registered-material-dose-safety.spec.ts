import { expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, importCanonicalCourse, FhirPeriodUnit, nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const start = "2027-01-01T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 2, durationValue: 7, durationUnit: FhirPeriodUnit.Day };
const material: ParseOptions = {
  instructionConceptMap: {
    "water and drink": { role: AdviceArgumentRole.Material, display: "clinic beverage mixture", code: "clinic-mixture", i18n: { th: "ส่วนผสมคลินิก" } }
  }
};

function fresh<T>(input: T): T { return JSON.parse(JSON.stringify(input)); }

function views(source: string, options?: ParseOptions) {
  const parsed = parseSig(source, options);
  const r6 = fresh(parsed.fhirNext);
  return [fresh(parsed.meta.canonical.course!), fresh(parsed.fhir), r6, fresh(toFhirR5Dosages(r6))];
}

it.each([
  "Mix 1 sachet once daily with 30 mL water and drink",
  "Mix 2 sachets twice daily in 30 mL Monday and Tuesday and drink. Mix 3 sachets twice daily with 50 mL water and drink."
])("does not administer a preparation volume or sachet through a registered whole material: %s", source => {
  for (const dosage of views(source, material)) {
    expect(nextDueDoses(dosage, query)).toEqual([]);
    const rows=importCanonicalCourse(dosage).stages.flatMap(s=>s.administrations);
    expect(rows.some(a=>a.amounts?.length)).toBe(false);
    if(source.startsWith("Mix 1 sachet")){
      const frames=rows.flatMap(a=>a.syntax?.instructionGraph?.actions??[]);
      expect(frames.map(f=>f.predicate.lemma)).toEqual(["mix"]);
      expect(frames[0].args.find(a=>a.conceptId==="clinic-mixture")?.quantity).toMatchObject({value:30,unit:"mL"});
      expect(calculateTotalUnits({dosage,...query}).totalUnits).toBe(0);
    }
  }
});

it("still administers the explicitly selected sachet independently of the vehicle", () => {
  for (const dosage of views("Mix 2 sachets with 90 mL of water then drink immediately")) {
    expect(nextDueDoses(dosage, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage, ...query })).toMatchObject({ totalUnits: 2, unit: "sachet" });
  }
});
