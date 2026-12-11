import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, FhirPeriodUnit, buildInstructionGraphExtension,
  formatSig, importCanonicalCourse, projectCanonicalCourse, hasUntranslatedText,
  type CanonicalInstructionGraph, type FhirDosage, type FhirR6DosageInstruction, type FhirExtension
} from "../src";

describe("FULL6290763737 independent actions and condition fields", () => {
  type Field = FhirExtension;
  const fresh = <T>(input: unknown): T => JSON.parse(JSON.stringify(input));
  const str = (url: string, valueString: string): Field => ({ url, valueString });
  const code = (url: string, valueCode: string): Field => ({ url, valueCode });
  const group = (url: string, ...extension: Field[]): Field => ({ url, extension });
  const translation = (label: string) => group("translation", code("locale", "en"), str("text", label));
  const guard = (...fields: Field[]) => group("graphRelation", code("kind", "if"),
    { url: "toActionIndex", valueInteger: 0 }, ...fields);
  const dose = () => ({ timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] });
  const thaiLabel = (label: string) => group("translation", code("locale", "th"), str("text", label));
  function thaiCallViews(time?: Field, condition?: Field, relation?: Field) {
    const action = group("action", code("force", "instruction"), str("predicateLemma", "call"),
      str("predicateDisplay", "Call"), str("semanticClass", "communication"),
      { url: "spanStart", valueInteger: 0 }, { url: "spanEnd", valueInteger: 15 },
      str("sourceText", "Call the clinic"),
      group("argument", code("role", "object"), str("text", "the clinic"), thaiLabel("คลินิก")),
      ...(relation ? [relation] : []), ...(time ? [time] : []));
    const row = { ...dose(), extension: [group("urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
      code("sourceLocale", "en"), action, ...(condition ? [guard(condition)] : []))] };
    return [fresh<FhirDosage[]>([row]), fresh<FhirR6DosageInstruction>({ step: [{ component: [row] }] })];
  }

  for (const [id, normalized, anchor, supplied] of [
    ["I11", "08:00", "08:00", thaiLabel("08:00")],
    ["I12", "CM", "breakfast", translation("breakfast")]
  ] as const) {
    it("FULL6294756902 " + id + " retains the dialysis restriction on a measured call before " + anchor, () => {
      const source = "15 minutes before " + anchor + " on dialysis days";
      const before = code("relation", "before");
      for (const inherited of [true, false]) {
        const time = group("argument", code("role", "time"), ...(inherited ? [] : [before]),
          str("text", source), str("normalized", normalized), group("quantity",
            { url: "value", valueDecimal: 15 }, str("unit", "min")), supplied);
        for (const input of thaiCallViews(time, undefined, inherited ? before : undefined)) {
          const original = structuredClone(input);
          const action = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!.actions[0];
          expect(action.predicate.lemma).toBe("call");
          const arg = action.args[1];
          expect(arg).toMatchObject({ role: "time", text: source, normalized, quantity: { value: 15, unit: "min" } });
          expect(arg.relation ?? action.relation).toBe(AdviceRelation.Before);
          const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
          expect(th.split(source)).toHaveLength(2);
          expect(th.match(/15/gu)).toHaveLength(1);
          expect(hasUntranslatedText(input, "th")).toBe(true);
          expect(input).toStrictEqual(original);
        }
      }
    });
  }
});

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const translation = (locale: string, text: string) => ({
  extension: [{ url: "http://hl7.org/fhir/StructureDefinition/translation",
    extension: [{ url: "lang", valueCode: locale }, { url: "content", valueString: text }] }]
});
const doseRow = (graph?: CanonicalInstructionGraph): FhirDosage => ({
  timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } },
  doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
  ...(graph ? { extension: [buildInstructionGraphExtension(graph)!] } : {})
});
describe("FULL6293349824 direct and measured call guards", () => {
  function callGraph(sourceText: string): CanonicalInstructionGraph {
    const start = sourceText.indexOf("call");
    return { sourceText, sourceLocale: "en", actions: [{
      force: AdviceForce.Instruction, sourceText: sourceText.slice(start), span: { start, end: sourceText.length },
      predicate: { lemma: "call", display: "Call", semanticClass: "communication", i18n: { th: "โทร" } },
      args: [{ role: AdviceArgumentRole.Object, text: "the clinic", i18n: { th: "คลินิก" } }]
    }] };
  }

  function checkCall(row: FhirDosage, locale: string, check: (preview: string) => void) {
    const source = copy([row]), before = structuredClone(source);
    const native = importCanonicalCourse(source);
    for (const input of [native, copy(source), copy(projectCanonicalCourse(native).fhirNext)]) {
      const saved = structuredClone(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, clocks: ["08:00:00"] });
      check(formatSig(input, "long", { locale, realizationMode: "normalized" }));
      expect(input).toStrictEqual(saved);
    }
    expect(source).toStrictEqual(before);
  }

  it("FULL6300431421 I11 I13 requires the complete display on a singular or repeated coded trigger", () => {
    const source = "If symptoms occur, call the clinic";
    const coding = { system: "http://snomed.info/sct", code: "404640003", display: "Dizziness on standing" };
    for (const leaf of [{ coding }, { codings: ["a", "b"].map(id => ({ id, ...coding })) }]) {
      for (const selected of [source, "If dizziness, call the clinic", "If dizziness on standing, call the clinic"]) {
        const graph = callGraph(source);
        graph.relations = [{ kind: AdviceRelation.If, toActionIndex: 0, span: { start: 0, end: source.indexOf(",") },
          condition: { role: AdviceArgumentRole.Condition, text: "", ...leaf } }];
        const row = doseRow(graph);
        row.additionalInstruction = [{ text: source, _text: translation("en", selected) }];
        checkCall(row, "en", preview => {
          expect.soft(preview.toLowerCase()).toContain(selected.toLowerCase());
          expect.soft(preview.match(/\bcall the clinic\b/giu)).toHaveLength(1);
          expect.soft(preview.match(/\bif dizziness on standing\b/giu) ?? [], preview).toHaveLength(1);
        });
      }
    }
  });

  it("FULL6300431421 I12 retains the aspect through source replay and a direct action row", () => {
    for (const direct of [false, true]) for (const aspect of ["persists", "worsens"] as const) {
      for (const complete of [false, true]) {
        const guard = complete ? "if dizziness " + aspect : "if dizzy";
        const sourceText = "Do not drive " + guard;
        const span = { start: 0, end: sourceText.length };
        const graph: CanonicalInstructionGraph = { sourceText, sourceLocale: "en", actions: [{
          force: AdviceForce.Warning, polarity: AdvicePolarity.Negate, span, sourceText,
          predicate: { lemma: "drive", display: "Drive", semanticClass: "activity", i18n: { th: "ขับรถ" } }, args: []
        }], relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: guard,
          span: { start: sourceText.indexOf("if "), end: sourceText.length },
          condition: { role: AdviceArgumentRole.Condition, text: complete ? "dizziness" : "dizzy",
            normalized: "Dizziness", coding: { system: "http://snomed.info/sct", code: "404640003" }, aspect } }] };
        const row = doseRow(graph);
        if (direct) row.additionalInstruction = [{ text: sourceText, _text: translation("en", sourceText) }];
        checkCall(row, "en", preview => {
          expect.soft(preview.toLowerCase()).toContain(sourceText.toLowerCase());
          expect.soft(preview.match(/do not drive/giu) ?? [], preview).toHaveLength(1);
          expect.soft(preview.match(new RegExp("\\bif dizziness " + aspect + "\\b", "giu")) ?? [], preview)
            .toHaveLength(1);
        });
      }
    }
  });

  it("FULL6294756902 I13 preserves a shared display when the row names only generic symptoms", () => {
    const source = "If symptoms occur, call the clinic";
    const display = "Dizziness on standing";
    for (const selected of [source, "If dizziness on standing, call the clinic"]) {
      const graph = callGraph(source);
      const codings = ["a", "b"].map(id => ({ id, system: "http://snomed.info/sct", code: "404640003", display }));
      graph.relations = [{ kind: AdviceRelation.If, toActionIndex: 0, span: { start: 0, end: source.indexOf(",") },
        condition: { role: AdviceArgumentRole.Condition, text: "", codings } }];
      const row = doseRow(graph);
      row.additionalInstruction = [{ text: source, _text: translation("en", selected) }];
      checkCall(row, "en", preview => {
        expect(preview.toLowerCase()).toContain(selected.toLowerCase());
        expect(preview.match(/\bcall the clinic\b/giu)).toHaveLength(1);
        expect(preview.match(/\bif dizziness on standing\b/giu)).toHaveLength(1);
      });
    }
  });

  it("retains the selected finding when another predicate carries the same aspect and keeps its Time once", () => {
    for (const direct of [false, true]) for (const aspect of ["persists", "worsens"] as const) {
      const broad = aspect === "persists" ? "if symptoms persist" : "if symptoms worsen";
      const selected = "if dizziness " + aspect;
      for (const [label, timing] of [
        [broad, false], ["if nausea " + aspect, false], [broad, true],
        [broad + " after walking", true], [selected, true], [selected + " after walking", true],
        ["if dizzy after walking", true], ["if dizzy", true]
      ] as const) {
        const guard = direct ? "if dizzy" : label;
        const sourceText = "Do not drive " + guard;
        const graph: CanonicalInstructionGraph = { sourceText, sourceLocale: "en", actions: [{
          force: AdviceForce.Warning, polarity: AdvicePolarity.Negate,
          span: { start: 0, end: sourceText.length }, sourceText,
          predicate: { lemma: "drive", display: "Drive", semanticClass: "activity", i18n: { th: "ขับรถ" } }, args: []
        }], relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: guard,
          span: { start: sourceText.indexOf("if "), end: sourceText.length },
          condition: { role: AdviceArgumentRole.Condition, text: "dizzy", normalized: "Dizziness",
            coding: { system: "http://snomed.info/sct", code: "404640003" }, aspect },
          ...(timing ? { conditionTiming: { role: AdviceArgumentRole.Activity, text: "walking",
            relation: AdviceRelation.After, i18n: { th: "เดิน" } } } : {})
        }] };
        const row = doseRow(graph);
        if (direct) row.additionalInstruction = [{ text: sourceText, _text: translation("en", "Do not drive " + label) }];
        checkCall(row, "en", preview => {
          const text = preview.toLowerCase();
          expect(text).toContain("do not drive " + label);
          expect(text.split("do not drive")).toHaveLength(2);
          expect(text.split(selected)).toHaveLength(2);
          expect(text.split("after walking")).toHaveLength(timing ? 2 : 1);
        });
      }
    }
  });
});
