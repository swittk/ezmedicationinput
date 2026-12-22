import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 2, durationUnit: FhirPeriodUnit.Day, limit: 2 };

it.each([
  ["en", "Take 1 tablet daily at 20:00; Mix with water at 8 AM if instructed", "water", "instructed", 1],
  ["en", "Take 2 tablets daily at 20:00; Mix with cold water at 08:00 if dizzy", "cold water", "dizzy", 2],
  ["th", "ผสมกับน้ำ เวลา 08:00 หากได้รับคำแนะนำ", "น้ำ", "ได้รับคำแนะนำ", 0]
] as const)("keeps the original Mix condition on its own procedure clock in %s: %s",
  (locale, source, material, predicate, units) => {
    const parsed = parseSig(source, { locale });
    for (const wire of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext),
      structuredClone(toFhirR5Dosages(parsed.fhirNext))]) {
      const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
      const graph = rows.find(row => row.syntax?.instructionGraph?.actions.some(action =>
        action.predicate.lemma === "mix"))?.syntax?.instructionGraph;
      const own = graph?.actions.findIndex(action => action.predicate.lemma === "mix");
      expect(graph?.actions[own!]?.args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: "substance", text: material, relation: "with" }),
        expect.objectContaining({ role: "time", normalized: "08:00:00" })
      ]));
      expect(graph?.relations).toContainEqual(expect.objectContaining({
        kind: "if", toActionIndex: own, condition: expect.objectContaining({ text: predicate })
      }));
      const visits = nextDueDosesDetailed(wire, query).filter(dose => dose.administration.amounts?.length);
      expect(visits.map(dose => [dose.time, dose.administration.amounts?.[0].quantity.value])).toEqual(units
        ? [["2027-01-04T20:00:00+00:00", units], ["2027-01-05T20:00:00+00:00", units]] : []);
      if (units) {
        expect(rows.find(row => row.amounts?.length)?.asNeeded).toBeFalsy();
        expect(calculateTotalUnits({ ...query, dosage: wire }).totalUnits).toBe(units * 2);
      } else {
        expect(() => calculateTotalUnits({ ...query, dosage: wire }))
          .toThrowError(expect.objectContaining({ code: "missing-dose" }));
      }
    }
  });

it.each(["dizzy", "instructed"])("does not absorb a later actual medication under an opaque %s scope",
  predicate => {
    const parsed = parseSig("Mix with water at 08:00 if " + predicate + " take 1 tablet daily at 20:00");
    for (const wire of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext),
      structuredClone(toFhirR5Dosages(parsed.fhirNext))]) {
      const due = nextDueDosesDetailed(wire, { ...query, limit: 4 });
      expect(due.some(dose => dose.time === "2027-01-04T20:00:00+00:00" &&
        dose.administration.amounts?.[0].quantity.value === 1)).toBe(true);
    }
  });
