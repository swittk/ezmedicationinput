import { expect, it } from "vitest";
import {
  FhirPeriodUnit, calculateTotalUnits, formatSig, getPrimitiveTranslation, importCanonicalCourse,
  nextDueDoses, parseSig, projectCanonicalCourse, toFhirR5Dosages, type FhirR6DosageInstruction
} from "../src";

const system = "http://snomed.info/sct";
const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };

it.each([["spray", true], ["spray", false], ["g", false]] as const)(
  "uses a paired anatomic display without losing the placement for %s (per site %s)", (unit, perSite) => {
    const site = { coding: [{ system, code: "731075006", display: "Both soles (avoiding broken skin)" }] };
    const row = { site, doseAndRate: [{ doseQuantity: { value: 1, unit } }],
      modifierExtension: perSite ? [{
        url: "urn:ezmedicationinput:StructureDefinition:medication-dose-allocation", valueCode: "per-target"
      }] : undefined,
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } } };
    const wire: FhirR6DosageInstruction = { step: [{ component: [{ ...row, site: { concept: site } }] }] };
    const course = importCanonicalCourse(wire);
    for (const input of [row, wire, course, toFhirR5Dosages(wire), projectCanonicalCourse(course).fhirNext]) {
      expect(importCanonicalCourse(input).stages[0].administrations[0].targetCount).toBe(2);
      for (const locale of ["en", "th"])
        expect(formatSig(input, "long", { locale }).match(/avoiding broken skin/giu)).toHaveLength(1);
      expect(nextDueDoses(input, query)).toHaveLength(2);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: perSite ? 4 : 2, unit });
    }
  });

it("does not infer a pair from a singular anatomy or a clinic code that resembles a stock code", () => {
  for (const coding of [
    { system, code: "731075006", display: "Sole (avoiding broken skin)" },
    { system: "urn:clinic:anatomy", code: "731075006", display: "Both soles (avoiding broken skin)" }
  ]) {
    const row = { site: { coding: [coding] }, doseAndRate: [{ doseQuantity: { value: 1, unit: "spray" } }] };
    expect(importCanonicalCourse(row).stages[0].administrations[0].targetCount).not.toBe(2);
  }
});

it.each([
  ["1290031003", "ตา", "ตาซ้าย"], ["1290032005", "ตา", "ตาขวา"],
  ["1290031003", "ตาซ้าย", "ตาซ้าย"], ["81745001", "ตา", "ตา"]
])("retains the resolver's selected eye in the whole Thai site for %s with %s", (code, supplied, expected) => {
  const parsed = parseSig("Instill 1 drop into the eye daily", {
    siteCodeResolvers: [() => ({ coding: { system, code }, i18n: { th: supplied } })]
  });
  for (const site of [parsed.fhir[0].site, parsed.fhirNext.step![0].component[0].site!.concept]) {
    expect(site?.coding?.[0].code).toBe(code);
    expect(getPrimitiveTranslation(site?._text, "th")).toBe(expected);
  }
  for (const input of [parsed.fhir, parsed.fhirNext, parsed.meta.canonical.course!]) {
    expect(formatSig(input, "long", { locale: "th" })).toContain(expected);
    expect(nextDueDoses(input, query)).toHaveLength(2);
  }
});
