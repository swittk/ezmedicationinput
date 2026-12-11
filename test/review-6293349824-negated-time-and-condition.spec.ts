import { describe, expect, it } from "vitest";
import * as release626347 from "../src";
import {
  AdviceArgumentRole, AdviceForce, AdviceRelation, FhirPeriodUnit,
  buildInstructionGraphExtension, formatSig, importCanonicalCourse, projectCanonicalCourse,
  realizeInstructionGraph, type CanonicalInstructionGraph, type FhirDosage, type FhirR6DosageInstruction
} from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("FULL6293349824 clinical timing and amount wording", () => {
  const gts = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";

  it("I08 preserves a complete Time under a coded prohibition and localizes only plain BID", async () => {
    const { AdvicePolarity } = await import("../src");
    for (const [time, translation, expected] of [
      ["twice daily while awake", undefined, "twice daily while awake"],
      ["twice daily while awake", "วันละ 2 ครั้งเฉพาะเวลาตื่น", "วันละ 2 ครั้งเฉพาะเวลาตื่น"],
      ["BID", undefined, "วันละ 2 ครั้ง"]
    ] as const) {
      const sourceText = "Do not take " + time;
      const graph: CanonicalInstructionGraph = fresh({
        sourceText, sourceLocale: "en", actions: [{
          force: AdviceForce.Warning, polarity: AdvicePolarity.Negate,
          predicate: { lemma: "take", display: "Take", semanticClass: "administration", i18n: { th: "รับประทาน" } },
          args: [{ role: AdviceArgumentRole.Time, text: time, coding: { system: gts, code: "BID" },
            ...(translation ? { i18n: { th: translation } } : {}) }],
          span: { start: 0, end: sourceText.length }, sourceText
        }]
      });
      const before = structuredClone(graph);
      const english = realizeInstructionGraph(graph, "en", { preferSourceText: false })!.toLowerCase();
      // A complete same-language negation owns its original surface.
      expect(english).toBe(sourceText.toLowerCase());
      const action = { ...graph.actions[0], sourceText: "", span: { start: 0, end: 0 } };
      const structured: CanonicalInstructionGraph = { sourceText: "", sourceLocale: "en", actions: [action] };
      const realized = realizeInstructionGraph(structured, "en", { preferSourceText: false })!.toLowerCase();
      expect(realized).toContain("do not take " + (time === "BID" ? "twice daily" : time));
      expect(realized.split("twice daily")).toHaveLength(2);
      expect(realizeInstructionGraph(structured, "th", { preferSourceText: false })!.split(expected)).toHaveLength(2);
      const thai = realizeInstructionGraph(graph, "th", { preferSourceText: false })!;
      expect(thai).toContain("ห้าม");
      expect(thai.split(expected)).toHaveLength(2);
      if (time === "BID") expect(thai).not.toContain("BID");
      expect(graph).toStrictEqual(before);
    }
  });
});

describe("FULL6290763737 independent actions and condition fields", () => {
  type Field = release626347.FhirExtension;
  const fresh = <T>(input: unknown): T => JSON.parse(JSON.stringify(input));
  const str = (url: string, valueString: string): Field => ({ url, valueString });
  const code = (url: string, valueCode: string): Field => ({ url, valueCode });
  const group = (url: string, ...extension: Field[]): Field => ({ url, extension });
  const translation = (label: string) => group("translation", code("locale", "en"), str("text", label));
  const call = (...args: Field[]) => group("action", code("force", "instruction"),
    str("predicateLemma", "call"), str("predicateDisplay", "Call"), str("semanticClass", "communication"),
    { url: "spanStart", valueInteger: 0 }, { url: "spanEnd", valueInteger: 15 },
    str("sourceText", "Call the clinic"),
    group("argument", code("role", "object"), str("text", "the clinic")), ...args);
  const clock = (label: string, normalized: string, text = label) => [
    code("role", "time"), code("relation", "before"), str("text", text), str("normalized", normalized),
    group("quantity", { url: "value", valueDecimal: 15 }, str("unit", "min")), translation(label)
  ];
  const dose = () => ({ timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] });
  function graphViews(fields: Field[], check: (preview: string, graph: release626347.CanonicalInstructionGraph) => void,
      sublingual = false) {
    const extension = [group("urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
      code("sourceLocale", "en"), ...fields)];
    const row = { ...dose(), extension, ...(sublingual ? { route: { coding: [{
      system: "http://snomed.info/sct", code: "37839007", display: "Sublingual route"
    }] } } : {}) };
    for (const input of [fresh<FhirDosage[]>([row]),
      fresh<FhirR6DosageInstruction>({ step: [{ component: [row] }] })]) {
      const before = structuredClone(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      const graph = member.syntax!.instructionGraph!;
      expect(graph.actions).toHaveLength(1);
      check(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }), graph);
      expect(input).toStrictEqual(before);
    }
  }

  it("FULL6293349824 I09 keeps dialysis days beside the duration-only translation", () => {
    const source = "15 minutes before 08:00 on dialysis days";
    for (const label of ["15 minutes", "08:00", source]) {
      graphViews([call(group("argument", ...clock(label, "08:00", source)))], preview => {
        expect(preview).toContain("Call the clinic " + source);
        expect(preview.match(/15 minutes/gu)).toHaveLength(1);
        expect(preview.match(/08:00/gu)).toHaveLength(1);
      });
    }
  });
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

  it("I10 keeps a code-only dizziness guard beside a broader row and avoids repeating a named guard", () => {
    const source = "If symptoms occur, call the clinic";
    for (const selected of [source, "If dizziness, call the clinic", "If symptoms occur, call the dizziness clinic"]) {
      const graph = callGraph(source);
      graph.relations = [{ kind: AdviceRelation.If, toActionIndex: 0, span: { start: 0, end: source.indexOf(",") },
        condition: { role: AdviceArgumentRole.Condition, text: "",
          coding: { system: "http://snomed.info/sct", code: "404640003" } } }];
      const row = doseRow(graph);
      row.additionalInstruction = [{ text: source, _text: translation("en", selected) }];
      checkCall(row, "en", preview => {
        expect(preview.toLowerCase()).toContain(selected.toLowerCase());
        expect(preview.match(/\bcall the\b/giu)).toHaveLength(1);
        expect(preview.match(/\bif dizziness\b/giu)).toHaveLength(1);
      });
    }
  });
});
