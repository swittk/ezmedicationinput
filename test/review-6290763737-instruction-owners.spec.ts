import { describe, expect, it } from "vitest";
import * as release626347 from "../src/index";
import {
  AdviceRelation, FhirPeriodUnit, formatSig, hasUntranslatedText, importCanonicalCourse,
  type FhirDosage, type FhirR6DosageInstruction
} from "../src/index";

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
  const guard = (...fields: Field[]) => group("graphRelation", code("kind", "if"),
    { url: "toActionIndex", valueInteger: 0 }, ...fields);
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

  it("I07 retains a measured lead on a complete frequency adverb", () => {
    for (const [normalized, anchor] of [["08:00", "08:00 daily"], ["CM", "breakfast daily"]]) {
      const complete = "15 minutes before " + anchor;
      for (const label of [anchor, complete]) graphViews([call(group("argument", ...clock(label, normalized)))],
        (preview, graph) => {
          expect(graph.actions[0].args[1]).toMatchObject({ normalized, relation: AdviceRelation.Before,
            quantity: { value: 15, unit: "min" }, i18n: { en: label } });
          expect(preview).toContain("Call the clinic " + complete);
          expect(preview.match(/15 minutes before/gu)).toHaveLength(1);
        });
    }
  });

  it("I08 keeps dialysis days when a translated anchor is only the clock", () => {
    const phrase = "15 minutes before 08:00", full = phrase + " on dialysis days";
    for (const [label, source, expected] of [[phrase, full, full], [full, full, full], [phrase, phrase, phrase]]) {
      graphViews([call(), guard(group("condition", code("role", "condition"), str("text", "dizziness"),
        translation("dizziness " + label)), group("conditionTiming", ...clock("08:00", "08:00", source)))],
      (preview, graph) => {
        expect(graph.relations![0].conditionTiming).toMatchObject({ text: source, i18n: { en: "08:00" } });
        expect(preview).toContain(expected);
        expect(preview.match(/15 minutes before 08:00/gu)).toHaveLength(1);
        expect(preview.split("on dialysis days")).toHaveLength(source === full ? 2 : 1);
      });
    }
  });

  it("I09 distinguishes a neutral prohibition beside a sublingual dose from an explicit oral warning", () => {
    for (const text of ["", "Do not take", "Do not take by mouth"]) {
      const explicit = text === "Do not take by mouth";
      const frame = group("action", code("force", "warning"), code("polarity", "negate"),
        str("predicateLemma", "take"), str("predicateDisplay", "Take"), str("semanticClass", "administration"),
        { url: "spanStart", valueInteger: 0 }, { url: "spanEnd", valueInteger: text.length },
        str("sourceText", text), ...(explicit ? [group("argument", code("role", "object"), str("text", "by mouth"))] : []));
      graphViews([frame], (preview, graph) => {
        expect(graph.actions[0]).toMatchObject({ sourceText: text, polarity: "negate", predicate: { lemma: "take" } });
        expect(preview).toMatch(/sublingual|under (?:the )?tongue/iu);
        expect(preview).toMatch(/do not take/iu);
        expect(/do not take by mouth/iu.test(preview)).toBe(explicit);
      }, true);
    }
  });

  it("I10 renders the common annotated finding without discarding any Coding", () => {
    const coding = (id: string, codeValue = "404640003", display = "Dizziness"): Field => ({
      id, url: "argumentCoding", valueCoding: { system: "http://snomed.info/sct", code: codeValue, display }
    });
    for (const [entries, agreed] of [
      [[coding("first"), coding("second")], true], [[coding("first")], true],
      [[coding("first"), coding("other", "422587007", "Nausea")], false],
      [[coding("first"), coding("other", "404640003", "Dizziness on standing")], false]
    ] as const) {
      graphViews([call(), guard(group("condition", code("role", "condition"), ...entries))], (preview, graph) => {
        const leaf = graph.relations![0].condition!;
        if ("operator" in leaf) throw new Error("Expected a single finding");
        expect(leaf.codings).toMatchObject(entries.map(entry => entry.valueCoding!));
        expect(leaf.sourceExtensions?.filter(field => field.url === "argumentCoding").map(field => field.id))
          .toEqual(entries.map(entry => entry.id));
        expect(preview).toMatch(/call the clinic/iu);
        expect(preview.match(/\bdizziness\b/giu) ?? []).toHaveLength(agreed ? 1 : 0);
        if (agreed) expect(preview).toMatch(/\bif\b[^.]*dizziness/iu);
      });
    }
  });

  const thaiLabel = (label: string) => group("translation", code("locale", "th"), str("text", label));
  function thaiCallViews(time?: Field, condition?: Field) {
    const action = group("action", code("force", "instruction"), str("predicateLemma", "call"),
      str("predicateDisplay", "Call"), str("semanticClass", "communication"),
      { url: "spanStart", valueInteger: 0 }, { url: "spanEnd", valueInteger: 15 },
      str("sourceText", "Call the clinic"),
      group("argument", code("role", "object"), str("text", "the clinic"), thaiLabel("คลินิก")),
      ...(time ? [time] : []));
    const row = { ...dose(), extension: [group("urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
      code("sourceLocale", "en"), action, ...(condition ? [guard(condition)] : []))] };
    return [fresh<FhirDosage[]>([row]), fresh<FhirR6DosageInstruction>({ step: [{ component: [row] }] })];
  }

  it("INC6291747763 I02 audits the dialysis-day restriction retained beside a bare Thai clock", () => {
    const source = "15 minutes before 08:00 on dialysis days";
    const complete = "15 นาทีก่อน 08:00 เฉพาะวันที่ฟอกไต";
    for (const label of [complete, "08:00"]) {
      const time = group("argument", code("role", "time"), code("relation", "before"), str("text", source),
        str("normalized", "08:00"), group("quantity", { url: "value", valueDecimal: 15 }, str("unit", "min")),
        thaiLabel(label));
      for (const input of thaiCallViews(time)) {
        const before = structuredClone(input);
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(member.syntax!.instructionGraph!.actions[0].args[1]).toMatchObject({
          role: "time", relation: AdviceRelation.Before, normalized: "08:00", text: source,
          quantity: { value: 15, unit: "min" }, i18n: { th: label }
        });
        const preview = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(preview.split(label === complete ? complete : source)).toHaveLength(2);
        expect(preview.split("08:00")).toHaveLength(2);
        if (label === complete) expect(preview).not.toContain("on dialysis days");
        expect(hasUntranslatedText(input, "th")).toBe(label !== complete);
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("INC6291747763 I03 audits the shared standing qualifier and keeps both annotated Codings", () => {
    const display = "Dizziness on standing", translated = "เวียนศีรษะเมื่อยืนขึ้น";
    const entries: Field[] = ["first", "second"].map(id => ({ id, url: "argumentCoding",
      valueCoding: { system: "http://snomed.info/sct", code: "404640003", display } }));
    for (const supplied of [true, false]) {
      const condition = group("condition", code("role", "condition"), ...entries,
        ...(supplied ? [thaiLabel(translated)] : []));
      for (const input of thaiCallViews(undefined, condition)) {
        const before = structuredClone(input);
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        const leaf = member.syntax!.instructionGraph!.relations![0].condition!;
        if ("operator" in leaf) throw new Error("Expected a single finding");
        expect(leaf.codings).toMatchObject(entries.map(field => field.valueCoding!));
        expect(leaf.sourceExtensions?.filter(field => field.url === "argumentCoding").map(field => field.id))
          .toEqual(["first", "second"]);
        const preview = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(preview.split(supplied ? translated : display)).toHaveLength(2);
        if (supplied) expect(preview).not.toContain(display);
        expect(hasUntranslatedText(input, "th")).toBe(!supplied);
        expect(input).toStrictEqual(before);
      }
    }
  });
});
