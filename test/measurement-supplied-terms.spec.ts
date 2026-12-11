import { describe, expect, it } from "vitest";
import {
  FhirPeriodUnit, formatSig, hasUntranslatedText, importCanonicalCourse, withPrimitiveTranslation,
  type FhirR6DosageInstruction
} from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("translated observation and condition wording", () => {
  const en = { locale: "en", realizationMode: "normalized" } as const;
  const th = { ...en, locale: "th" };
  const daily = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
  const dose = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const morning = { ...dose, timing: { repeat: { ...daily, timeOfDay: ["08:00:00"] } } };
  type Field = import("../src").FhirExtension;
  const str = (url: string, valueString: string): Field => ({ url, valueString });
  const code = (url: string, valueCode: string): Field => ({ url, valueCode });
  const group = (url: string, ...extension: Field[]): Field => ({ url, extension });
  const translated = (locale: string, text: string) => group("translation", code("locale", locale), str("text", text));
  function call(time?: Field, condition?: Field, inherited?: Field) {
    const frame = group("action", code("force", "instruction"), str("predicateLemma", "call"),
      str("predicateDisplay", "Call"), str("semanticClass", "communication"),
      { url: "spanStart", valueInteger: 0 }, { url: "spanEnd", valueInteger: 15 }, str("sourceText", "Call the clinic"),
      group("argument", code("role", "object"), str("text", "the clinic"), translated("th", "คลินิก")),
      ...(inherited ? [inherited] : []), ...(time ? [time] : []));
    const relations = condition ? [group("graphRelation", code("kind", "if"), { url: "toActionIndex", valueInteger: 0 },
      condition)] : [];
    const row = { ...morning, extension: [group("urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
      code("sourceLocale", "en"), frame, ...relations)] };
    const wire: FhirR6DosageInstruction = fresh({ step: [{ component: [row] }] });
    return [fresh([row]), wire, importCanonicalCourse(wire)];
  }

  function inputs(label: string, enclosing?: string) {
    const text = "temperature > 38 C measured orally";
    const companion = withPrimitiveTranslation({ id: "oral-observation" }, "th", label);
    const term = group("measurement", str("name", "temperature"), code("operation", "gt"),
      { url: "value", valueDecimal: 38 }, str("unit", "C"), { ...str("text", text), _valueString: companion });
    const predicate = group("condition", code("role", "condition"), str("text", text), term,
      ...(enclosing ? [translated("th", enclosing)] : []));
    return call(undefined, predicate);
  }

  it("uses a complete translated observation without repeating its exact comparison", () => {
    for (const label of ["อุณหภูมิ > 38 C", "อุณหภูมิที่วัดทางปาก > 38 C"]) {
      for (const input of inputs(label)) {
        const before = structuredClone(input);
        const text = formatSig(input, "long", th);
        expect(text.split(label)).toHaveLength(2);
        expect(text.match(/>\s*38\s*C/gu)).toHaveLength(1);
        expect(hasUntranslatedText(input, "th")).toBe(false);
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("retains the threshold when the outer condition and the observation each supply wording", () => {
    for (const input of inputs("อุณหภูมิที่วัดทางปาก", "ผลตรวจ")) {
      const before = structuredClone(input);
      const text = formatSig(input, "long", th);
      expect(text.split("ผลตรวจ")).toHaveLength(2);
      expect(text.split("อุณหภูมิที่วัดทางปาก")).toHaveLength(2);
      expect(text.match(/>\s*38\s*C/gu)).toHaveLength(1);
      expect(text).not.toContain("measured orally");
      expect(hasUntranslatedText(input, "th")).toBe(false);
      expect(input).toStrictEqual(before);
    }
  });
});
