import { expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const week = {
  orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2,
  durationValue: 7, durationUnit: "d" as const,
  frequencyDefaults: { byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] }, byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } }
};

function views(result: ReturnType<typeof parseSig>) {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  return [fresh(result.meta.canonical.course!), fresh(result.fhir), fresh(result.fhirNext),
    fresh(toFhirR5Dosages(result.fhir, result.course))];
}

function expectPreparationOnly(result: ReturnType<typeof parseSig>, words: string) {
  for (const input of views(result)) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].amounts).toBeUndefined();
    expect(members[0].route).toBeUndefined();
    expect(members[0].choice).toBeUndefined();
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(words);
    expect(nextDueDoses(input, week)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage: input, ...week })).toThrowError(
      expect.objectContaining({ code: "missing-dose" }));
  }
}

it("keeps the uncoded measured vehicle together before unrecognized advice", () => {
  expectPreparationOnly(parseSig("Mix 1 sachet twice daily in 30 mL juice and health drink"), "30 mL juice");
});

it("leaves a separately registered site outside the measured medium without inventing a nasal dose", () => {
  expectPreparationOnly(parseSig("Mix 1 sachet twice daily in 30 mL water and sports drink", {
    instructionConceptMap: { water: {
      role: AdviceArgumentRole.Site, display: "Registered water", code: "mfr-3", i18n: { th: "ระบุ 3" }
    } }
  }), "water and sports drink");
});

it("supplies only the independent oral dose after mixing in an unregistered medium", () => {
  for (const input of views(parseSig("Mix 1 sachet twice daily in 30 mL juice and give 5 mL orally daily"))) {
    expect(calculateTotalUnits({ dosage: input, ...week })).toMatchObject({ totalUnits: 35, unit: "mL" });
    expect(nextDueDoses(input, week)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
  }
});

it("retains both quantities of an alternative medium without selecting an administration", () => {
  expectPreparationOnly(parseSig("Mix 1 sachet twice daily in 100 mL or 150 mL water"), "100 mL or 150 mL water");
});

it("shares a measured noun without adding the vehicle to the consumed amount", () => {
  for (const [marker, noun] of [["and", "water"], ["or", "water"], ["or", "juice"]]) {
    const source = `Mix 1 sachet twice daily in 30 mL ${marker} 60 mL ${noun} then drink`;
    for (const input of views(parseSig(source))) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].choice).toBeUndefined();
      const mix = members[0].syntax!.instructionGraph!.actions[0];
      expect(mix.args).toEqual(expect.arrayContaining([expect.objectContaining({
        role: AdviceArgumentRole.Substance,
        components: [
          { role: "amount", text: "30 mL" }, { role: "qualifier", text: marker },
          { role: "amount", text: "60 mL" }, expect.objectContaining({ role: "head", text: noun })
        ]
      })]));
      expect(calculateTotalUnits({ dosage: input, ...week })).toMatchObject({ totalUnits: 14, unit: "sachet" });
      expect(nextDueDoses(input, week)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"]);
    }
  }
});
