import { expect, it } from "vitest";
import { FhirPeriodUnit, calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const week = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2,
  durationValue: 7, durationUnit: FhirPeriodUnit.Day };
const actual = "Take 2 tablets at noon", preparation = "Dilute 1 mL at 08:00 or 20:00";
const thai = "รับประทานยา 2 เม็ด ตอนเที่ยง", thaiPreparation = "เจือจาง 1 มิลลิลิตร เวลา 08:00 หรือ 20:00";

it.each([actual + ". " + preparation, preparation + ". " + actual, thai + ". " + thaiPreparation,
  thaiPreparation + ". " + thai])("the independent noon medication and the preparation's alternatives keep their owners: %s", authored => {
  for (const locale of ["en", "th"] as const) {
    let source = authored + ".";
    for (let pass = 0; pass < 2; pass++) {
      const parsed = parseSig(source);
      for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
        const wire = JSON.parse(JSON.stringify(value));
        expect(nextDueDoses(wire, week)).toEqual(["2027-01-04T12:00:00+00:00","2027-01-05T12:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: wire, ...week })).toMatchObject({ totalUnits: 14, unit: "tab" });
        const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
        const graph = rows.map(row => row.syntax?.instructionGraph).find(g => g?.actions.some(a => a.predicate.lemma === "dilute"));
        const prep = graph?.actions.find(a => a.predicate.lemma === "dilute");
        expect(prep?.args).toContainEqual(expect.objectContaining({ role: "amount", quantity: { value: 1, unit: "mL" } }));
        const time = prep?.args.find(a => a.role === "time");
        expect(time?.text).toMatch(/08:00.*20:00/);
        const or = graph?.connectorSpans?.find(c => c.coordination === "disjunction");
        expect(or).toBeDefined();
        expect(or!.start).toBeGreaterThan(time!.span!.start);
        expect(or!.end).toBeLessThan(time!.span!.end);
      }
      source = formatSig(parsed.meta.canonical.course!, "long", { locale, realizationMode: "normalized" });
    }
  }
});
