import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const at = "2027-01-04T00:00:00Z";
const query = { from: at, orderedAt: at, timeZone: "UTC", limit: 2,
  frequencyDefaults: { byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] } } };

it.each([
  "Mix 1 sachet twice daily in 30 mL water and milk and do not drink",
  "ผสมยา 1 ซอง วันละ 2 ครั้ง ในน้ำ 30 มิลลิลิตร และนม และห้ามดื่ม"
])("keeps a terminal signed Drink from consuming a preparation: %s", source => {
  for (const locale of ["en", "th"] as const) {
    let parsed = parseSig(source);
    for (let generation = 0; generation < 3; generation++) {
      expect(parsed.meta.leftoverText).toBeFalsy();
      const views = [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
        toFhirR5Dosages(parsed.fhirNext)].map(item => structuredClone(item));
      for (const dosage of views) {
        const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
        const [mix, drink, ...unwritten] = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
        expect(unwritten).toEqual([]);
        expect(mix?.predicate.lemma).toBe("mix");
        expect(mix?.args).toEqual(expect.arrayContaining([
          expect.objectContaining({ role: "theme", quantity: { value: 1, unit: "sachet" } }),
          expect.objectContaining({ role: "time", normalized: "BID" }),
          expect.objectContaining({ role: "substance", components: expect.arrayContaining([
            expect.objectContaining({ role: "amount" }),
            expect.objectContaining({ role: "head", coding: expect.objectContaining({ code: "11713004" }) }),
            expect.objectContaining({ role: "head", coding: expect.objectContaining({ code: "70813002" }) })
          ]) })
        ]));
        expect(drink).toMatchObject({ predicate: { lemma: "drink" }, polarity: "negate", args: [] });
        expect(rows.every(row => !row.amounts?.length && !row.method)).toBe(true);
        expect(nextDueDosesDetailed(dosage, query)).toEqual([]);
        expect(() => calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
          .toThrow(expect.objectContaining({ code: "missing-dose" }));
      }
      if (generation < 2)
        parsed = parseSig(formatSig(parsed.meta.canonical.course!, "long", { locale, realizationMode: "normalized" }), { locale });
    }
  }
});
