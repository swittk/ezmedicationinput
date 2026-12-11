import { describe, expect, it } from "vitest";
import {
  AdviceRelation, FhirPeriodUnit, formatSig, hasUntranslatedText, importCanonicalCourse, parseSig,
  type FhirDosage, type FhirExtension, type FhirR6DosageInstruction
} from "../src";

describe("FULL6296828592 measured Call and Thai ranges", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const str = (url: string, valueString: string): FhirExtension => ({ url, valueString });
  const code = (url: string, valueCode: string): FhirExtension => ({ url, valueCode });
  const group = (url: string, ...extension: FhirExtension[]): FhirExtension => ({ url, extension });
  const label = (locale: string, text: string) =>
    group("translation", code("locale", locale), str("text", text));

  function checkCall(source: string, locale: "en" | "th", wording: string, expected: string) {
    for (const inherited of [true, false]) {
      const before = code("relation", "before");
      const time = group("argument", code("role", "time"), ...(inherited ? [] : [before]),
        str("text", source), str("normalized", "CM"),
        group("quantity", { url: "value", valueDecimal: 15 }, str("unit", "min")), label(locale, wording));
      const action = group("action", code("force", "instruction"), str("predicateLemma", "call"),
        str("predicateDisplay", "Call"), str("semanticClass", "communication"),
        { url: "spanStart", valueInteger: 0 }, { url: "spanEnd", valueInteger: 15 },
        str("sourceText", "Call the clinic"),
        group("argument", code("role", "object"), str("text", "the clinic"), label("th", "คลินิก")),
        ...(inherited ? [before] : []), time);
      const row = { timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        extension: [group("urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
          code("sourceLocale", "en"), action)] };
      const r5 = fresh<FhirDosage[]>([row]);
      const r6 = fresh<FhirR6DosageInstruction>({ step: [{ component: [row] }] });
      for (const input of [r5, r6]) {
        const original = structuredClone(input);
        const call = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!.actions[0];
        expect(call.predicate.lemma).toBe("call");
        const arg = call.args[1];
        expect(arg).toMatchObject({ role: "time", text: source, normalized: "CM",
          quantity: { value: 15, unit: "min" }, i18n: { [locale]: wording } });
        expect(arg.relation ?? call.relation).toBe(AdviceRelation.Before);
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text.split(expected)).toHaveLength(2);
        if (expected !== source) expect(text).not.toContain(source);
        if (expected === source) {
          const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
          expect(thai.split(source)).toHaveLength(2);
          expect(hasUntranslatedText(input, "th")).toBe(true);
        }
        expect(input).toEqual(original);
      }
    }
  }

  const beforeMeal = "15 minutes before breakfast on dialysis days";
  const eventFirst = "breakfast at home minus 15 minutes on dialysis days";

  it("I08 retains dialysis days when the meal label includes Before", () => {
    checkCall(beforeMeal, "en", "before breakfast", beforeMeal);
  });

  it("I09 retains the location and dialysis days around an event-first offset", () => {
    checkCall(eventFirst, "en", "breakfast", eventFirst);
  });

  it("keeps a complete supplied English or Thai translation authoritative", () => {
    checkCall(beforeMeal, "en", "15 minutes before breakfast on clinic days", "15 minutes before breakfast on clinic days");
    checkCall(eventFirst, "th", "15 นาทีก่อนอาหารเช้าที่บ้านในวันที่ฟอกไต", "15 นาทีก่อนอาหารเช้าที่บ้านในวันที่ฟอกไต");
  });

  it("requires agreement on meal, direction and displacement", () => {
    for (const source of ["lunch at home minus 15 minutes on dialysis days",
      "breakfast at home plus 15 minutes on dialysis days", "breakfast at home minus 30 minutes on dialysis days"]) {
      checkCall(source, "en", "breakfast", "15 minutes before breakfast");
    }
  });

  function checkWeeks(end: string, high: number, scalar = false) {
    const parsed = parseSig("รับประทาน 1 เม็ด วันละครั้ง เป็นเวลา " + end);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const saved = JSON.stringify(input);
      const administration = importCanonicalCourse(input).stages[0].administrations[0];
      expect(administration.amounts).toMatchObject([{ quantity: { value: 1 } }]);
      const repeat = administration.schedule!.recurrence!;
      expect(repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      if (scalar) expect(repeat.courseLength?.value).toBe(high);
      else expect(repeat.courseLengthRange).toMatchObject({ low: { value: 1 }, high: { value: high } });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain((scalar ? "" : "1 to ") + high + " weeks");
      expect(th).toContain((scalar ? "" : "1 ถึง ") + high + " สัปดาห์");
      expect(JSON.stringify(input)).toBe(saved);
    }
  }

  it("I10 keeps the post-unit half on the upper week only", () => {
    checkWeeks("1-2 สัปดาห์ ครึ่ง", 2.5);
    checkWeeks("1-2 สัปดาห์ครึ่ง", 2.5);
  });

  it("retains ordinary ranges and scalar half weeks", () => {
    checkWeeks("1-2 สัปดาห์", 2);
    checkWeeks("2 สัปดาห์ ครึ่ง", 2.5, true);
  });

  it("does not borrow a following half day for the upper week", () => {
    checkWeeks("1-2 สัปดาห์ ครึ่งวัน", 2);
  });
});
