import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const at = "2027-01-04T00:00:00Z";
const query = { from: at, orderedAt: at, timeZone: "UTC", limit: 2,
  frequencyDefaults: { byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] }, byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } } };

it.each([
  ["Mix 1 sachet twice daily in 30 mL water or 15 mL milk. Give 1 spray IN daily", "spray", 1, "46713006"],
  ["Mix 1 sachet in 30 mL water or 15 mL milk twice daily. Take 2 tablets orally once daily", "tab", 2, "26643006"]
] as const)("keeps the independently authored regimen after a prepared vehicle: %s", (source, unit, amount, route) => {
  for (const locale of ["en", "th"] as const) {
    let parsed = parseSig(source);
    for (let generation = 0; generation < 3; generation++) {
      expect(parsed.meta.leftoverText).toBeFalsy();
      const fresh = [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]
        .map(wire => structuredClone(wire));
      for (const wire of fresh) {
        const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
        const preparation = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? [])
          .find(action => action.predicate.lemma === "mix");
        expect(preparation?.args).toEqual(expect.arrayContaining([
          expect.objectContaining({ role: "theme", quantity: { value: 1, unit: "sachet" } }),
          expect.objectContaining({ role: "time", normalized: "BID" }),
          expect.objectContaining({ role: "substance", components: expect.arrayContaining([
            { role: "amount", text: "30 mL" }, { role: "amount", text: "15 mL" }
          ]) })
        ]));
        expect(rows.filter(row => row.amounts?.length).map(row => row.amounts?.[0]?.quantity))
          .toMatchObject([{ value: amount, unit }]);
        expect(rows.find(row => row.amounts?.length)?.route?.coding).toContainEqual(expect.objectContaining({ code: route }));
        expect(nextDueDosesDetailed(wire, query).map(d => [d.time, d.administration.amounts?.[0]?.quantity?.value]))
          .toEqual([["2027-01-04T08:00:00+00:00", amount], ["2027-01-05T08:00:00+00:00", amount]]);
        expect(calculateTotalUnits({ dosage: wire, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: amount * 7, unit });
      }
      if (generation < 2)
        parsed = parseSig(formatSig(parsed.meta.canonical.course!, "long", { locale, realizationMode: "normalized" }), { locale });
    }
  }
});
