import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdviceRelation, FhirPeriodUnit, formatSig, hasUntranslatedText,
  importCanonicalCourse, nextDueDoses, parseSig, projectCanonicalCourse, withPrimitiveTranslation,
  type CanonicalInstructionGraph, type FhirR6DosageInstruction
} from "../src";
import { buildInstructionGraphExtension } from "../src/instruction-graph-fhir";
import { getPrimitiveTranslation } from "../src/fhir-translations";

const SNOMED = "http://snomed.info/sct";
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("FULL6296828592 selected timing and instruction evidence", () => {
  const en = { locale: "en", realizationMode: "normalized" } as const;
  const th = { ...en, locale: "th" };
  const daily = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
  const dose = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const morning = { ...dose, timing: { repeat: { ...daily, timeOfDay: ["08:00:00"] } } };
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4 };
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

  it("B02 keeps the translated temperature observation and its live comparison", () => {
    const source = "temperature > 38 C measured orally", target = "อุณหภูมิที่วัดทางปาก";
    const companion = withPrimitiveTranslation({ id: "temperature-note" }, "th", target);
    const measurement = group("measurement", str("name", "temperature"), code("operation", "gt"),
      { url: "value", valueDecimal: 38 }, str("unit", "C"), { ...str("text", source), _valueString: companion });
    const condition = group("condition", code("role", "condition"), str("text", source), measurement);
    for (const input of call(undefined, condition)) {
      const original = structuredClone(input), course = importCanonicalCourse(input);
      const leaf = course.stages[0].administrations[0].syntax!.instructionGraph!.relations![0].condition!;
      expect(leaf).toMatchObject({ measurement: { operation: "gt", name: "temperature", value: 38, unit: "C", text: source } });
      const text = formatSig(input, "long", th);
      expect(text.split(target)).toHaveLength(2);
      expect(text.match(/>\s*38\s*C/gu)).toHaveLength(1);
      expect(text).not.toContain("measured orally");
      expect(hasUntranslatedText(input, "th")).toBe(false);
      const projected = projectCanonicalCourse(course);
      for (const row of [projected.fhir[0], projected.fhirNext.step![0].component[0]]) {
        const graph = row.extension?.find(field => field.url.endsWith("medication-instruction-graph"));
        const predicate = graph?.extension?.find(field => field.url === "graphRelation")?.extension
          ?.find(field => field.url === "condition");
        const wording = predicate?.extension?.find(field => field.url === "measurement")?.extension
          ?.find(field => field.url === "text");
        expect(wording).toMatchObject({ valueString: source, _valueString: companion });
      }
      expect(input).toStrictEqual(original);
    }
  });

  it("B05 preserves the separate after-breakfast trigger on a stock driving warning", async () => {
    const { AdviceModality, AdvicePolarity } = await import("../src");
    const effect = "May cause drowsiness", guard = "If affected", drive = "do not drive or operate machinery";
    const sourceText = effect + ". " + guard + ", " + drive;
    const start = sourceText.indexOf(guard);
    for (const timed of [true, false]) {
      const graph: CanonicalInstructionGraph = { sourceLocale: "en", sourceText, actions: [{
        force: AdviceForce.Warning, modality: AdviceModality.May, polarity: AdvicePolarity.Affirm,
        predicate: { lemma: "cause", semanticClass: "effect" },
        args: [{ role: AdviceArgumentRole.Object, text: "drowsiness", conceptId: "drowsiness" }],
        sourceText: effect, span: { start: 0, end: effect.length }
      }, {
        force: AdviceForce.Warning, polarity: AdvicePolarity.Negate,
        predicate: { lemma: "drive", semanticClass: "activity" },
        args: [{ role: AdviceArgumentRole.Object, text: "or operate machinery", normalized: "or operate machinery" }],
        sourceText: drive, span: { start: sourceText.indexOf(drive), end: sourceText.length }
      }], relations: [{ kind: AdviceRelation.If, toActionIndex: 1, text: guard,
        span: { start, end: start + guard.length },
        condition: { role: AdviceArgumentRole.Condition, text: "affected" },
        conditionTiming: timed ? { role: AdviceArgumentRole.Time, relation: AdviceRelation.After,
          text: "breakfast", normalized: "CM", i18n: { en: "breakfast", th: "อาหารเช้า" } } : undefined }] };
      const row = { ...morning, additionalInstruction: [{ coding: [{ system: SNOMED, code: "418954008" }] }], extension: [buildInstructionGraphExtension(graph)!] };
      const wire: FhirR6DosageInstruction = fresh({ step: [{ component: [row] }] });
      for (const input of [fresh([row]), wire, importCanonicalCourse(wire)]) {
        const before = structuredClone(input);
        const selected = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
        expect(selected.actions[1].predicate.lemma).toBe("drive");
        expect(selected.relations![0].conditionTiming?.normalized).toBe(timed ? "CM" : undefined);
        const english = formatSig(input, "long", en).toLowerCase(), thai = formatSig(input, "long", th);
        expect(english.match(/drowsiness/gu)).toHaveLength(1);
        expect(english.match(/do not drive/gu)).toHaveLength(1);
        expect(english.match(/if affected/gu)).toHaveLength(1);
        expect(english.split("after breakfast")).toHaveLength(timed ? 2 : 1);
        expect(thai.match(/ง่วงซึม/gu)).toHaveLength(1);
        expect(thai.match(/ห้ามขับ/gu)).toHaveLength(1);
        expect(thai.match(/มีอาการ/gu)).toHaveLength(1);
        expect(thai.split("หลังอาหารเช้า")).toHaveLength(timed ? 2 : 1);
        if (timed) {
          expect(english).toContain("if affected after breakfast");
          expect(thai).toContain("มีอาการหลังอาหารเช้า");
        }
        expect(nextDueDoses(input, { ...query, limit: 1 })).toEqual(["2027-01-01T08:00:00+00:00"]);
        expect(input).toStrictEqual(before);
      }
    }
  });
});

describe("FULL6294756902 selected directions and translation coverage", () => {
  it("FULL6296828592 B07 keeps only on the selected whole left eye without changing the clinic code", () => {
    const coding = { system: "urn:clinic:sites", code: "left-eye" };
    for (const text of ["left eye", "left eye only", "affected area"]) {
      const parsed = parseSig("Instill 1 drop into the left eye only daily", {
        siteCodeSelections: { canonical: "left eye", resolution: { coding, i18n: { en: text } } }
      });
      const projection = projectCanonicalCourse(parsed.meta.canonical.course!);
      for (const site of [projection.fhir[0].site, projection.fhirNext.step![0].component![0].site?.concept]) {
        expect(site?.coding?.[0]).toMatchObject(coding);
        expect(site?.text).toBe("left eye only");
        expect(getPrimitiveTranslation(site?._text, "en")).toBe(text === "left eye" ? "left eye only" : text);
      }
    }
  });
});
