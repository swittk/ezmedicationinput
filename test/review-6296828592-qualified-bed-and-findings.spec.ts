import { expect, it } from "vitest";
import {
  areDosagesEquivalent, combineMultilingualDosages, compareDosages, FhirPeriodUnit, formatSig,
  hasUntranslatedText, importCanonicalCourse, nextDueDosesDetailed, withPrimitiveTranslation,
  type FhirExtension, type FhirR6DosageInstruction
} from "../src";

const dose = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
const day = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };

it("keeps opposite clinical findings distinct across explicit and argument Coding carriers", () => {
  function input(side: "left" | "right", explicit: boolean): FhirR6DosageInstruction {
    const valueCoding = { system: "urn:clinic:eye-pain", code: side };
    const text = { url: "text", valueString: "eye pain" };
    const detail: FhirExtension = explicit ? { url: "finding", valueCoding } : {
      url: "wording", extension: [{ url: "role", valueCode: "condition" }, text,
        { url: "argumentCoding", valueCoding }]
    };
    return { step: [{ component: [{ ...dose, timing: { repeat: day }, condition: [{
      code: { coding: [{ system: "http://hl7.org/fhir/CodeSystem/dosage-condition-code", code: "problem-presents" }] },
      details: { text: "eye pain", ...(explicit ? { coding: [valueCoding] } : {}) },
      operation: "eq", valueBoolean: true, text: "eye pain",
      extension: [{ url: "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
        extension: [{ url: "predicate", extension: [
          { url: "kind", valueCode: "state" }, { url: "name", valueString: "eye pain" }, { ...text },
          { url: "expected", valueBoolean: true }, detail
        ] }]
      }]
    }] }] }] };
  }
  const explicit = input("left", true);
  for (const side of ["left", "right"] as const) {
    const wording = input(side, false);
    for (const [en, th] of [[explicit, wording], [wording, explicit]]) {
      const before = structuredClone({ en, th });
      expect(compareDosages(en, th).status).toBe(side === "left" ? "equivalent" : "different");
      expect(areDosagesEquivalent(en, th)).toBe(side === "left");
      expect(combineMultilingualDosages({ en, th }).ok).toBe(side === "left");
      expect({ en, th }).toStrictEqual(before);
    }
  }
});

const detail = "At bedtime after removing contact lenses";
const thai = "ก่อนนอนหลังถอดคอนแทคเลนส์";
function bedtime(label?: string, translation?: string, frequency = 1) {
  const display = label ? withPrimitiveTranslation(undefined, "en-GB", label) : undefined;
  const coding = { system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "BED",
    _display: translation ? withPrimitiveTranslation(display, "th", translation) : display };
  const component = { ...dose, timing: { code: { coding: [coding] },
    repeat: { ...day, frequency, timeOfDay: frequency === 1 ? ["22:00:00"] : ["08:00:00", "22:00:00"] } } };
  const r6: FhirR6DosageInstruction = { step: [{ component: [component] }] };
  return [r6, importCanonicalCourse(r6), structuredClone(component)] as const;
}

it("keeps qualified BED wording and its translation audit beside the supplied clocks", () => {
  for (const frequency of [1, 2]) for (const translation of [undefined, thai]) {
    for (const input of bedtime(detail, translation, frequency)) {
      const saved = structuredClone(input);
      for (const locale of ["en-GB", "th"]) {
        const expected = locale === "th" && translation ? translation : detail;
        for (const style of ["short", "long"] as const) {
          const text = formatSig(input, style, { locale, realizationMode: "normalized" });
          expect(text.split(expected)).toHaveLength(2);
          expect(text).toMatch(/22:00|10:00 pm/i);
          if (frequency === 2) expect(text).toMatch(/08:00|8:00 am/i);
        }
        expect(hasUntranslatedText(input, locale)).toBe(locale === "th" && !translation);
      }
      const from = "2027-01-01T00:00:00Z";
      const dues = nextDueDosesDetailed(input, { from, orderedAt: from, limit: 3, timeZone: "UTC" });
      expect(dues.map(item => item.time.slice(11, 16))).toEqual(
        frequency === 1 ? ["22:00", "22:00", "22:00"] : ["08:00", "22:00", "08:00"]);
      expect(input).toStrictEqual(saved);
    }
  }
});

it("keeps bare BED aliases on the stock path without adding a second instruction", () => {
  const baseline = bedtime();
  for (const alias of ["At bedtime", "bedtime", "HS", "BED", "ก่อนนอน"]) {
    const inputs = bedtime(alias);
    for (const locale of ["en-GB", "th"]) for (const style of ["long", "short"] as const) {
      const options = { locale, realizationMode: "normalized" as const };
      inputs.forEach((input, i) => {
        expect(formatSig(input, style, options)).toBe(formatSig(baseline[i], style, options));
        expect(hasUntranslatedText(input, locale)).toBe(false);
      });
    }
  }
});
