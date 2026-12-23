import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each([
  "งดการให้ยายาหยอด 2 ชั่วโมง",
  "งดการให้ยายาหยอด เวลา 08:00",
  "งดการให้ยา ยาหยอด 2 ชั่วโมง",
  "งดการให้ยา ยาหยอด เวลา 08:00"
])("retains the negative administration of a medication product in %s", source => {
  const parsed = parseSig(source, { locale: "th" });
  expect(parsed.fhir).toHaveLength(1);
  expect(parsed.fhir[0].method).toBeUndefined();
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const rows = importCanonicalCourse(structuredClone(form)).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].syntax?.instructionGraph?.actions).toMatchObject([{
      predicate: { lemma: "administer" }, polarity: "negate", args: [{ role: "theme", conceptId: "product" }]
    }]);
  }
});
