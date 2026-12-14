import { describe, it, expect } from "vitest";
import * as C39Api from "../src";

describe("Shared selected condition coverage", () => {
  const daily = { frequency: 1, period: 1, periodUnit: C39Api.FhirPeriodUnit.Day };
  const dose = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const tr = (locale: string, text: string) => C39Api.withPrimitiveTranslation(undefined, locale, text);
  const detached = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
  function views(input: C39Api.FhirDosage | C39Api.FhirR6DosageInstruction) {
    const wire = detached(input), native = C39Api.importCanonicalCourse(wire);
    const projection = C39Api.projectCanonicalCourse(native);
    return [wire, native, detached(projection.fhir), detached(projection.fhirNext)];
  }
  const label = (input: Parameters<typeof C39Api.formatSig>[0], locale = "en") =>
    C39Api.formatSig(input, "long", { locale, realizationMode: "normalized" });

  it.each(["worsens", "persists"] as const)("I04 retains comparison and %s on a selected condition", aspect => {
    for (const stated of [false, true]) {
      const body = "SBP > 160 mmHg" + (stated ? " " + aspect : "");
      const graph: C39Api.CanonicalInstructionGraph = { sourceText: "", sourceLocale: "en", actions: [{
        force: C39Api.AdviceForce.Instruction, predicate: { lemma: "call", semanticClass: "communication" },
        span: { start: 0, end: 0 }, sourceText: "",
        args: [{ role: C39Api.AdviceArgumentRole.Object, text: "the clinic", i18n: { th: "คลินิก" } }]
      }], relations: [{ kind: C39Api.AdviceRelation.If, toActionIndex: 0, text: "If " + body,
        condition: { role: C39Api.AdviceArgumentRole.Condition, text: "SBP > 160 mmHg", aspect,
          measurement: { kind: "measurement", name: "SBP", operation: "gt", value: 160,
            unit: "mmHg", text: "SBP > 160 mmHg" } } }] };
      for (const input of views({ extension: [C39Api.buildInstructionGraphExtension(graph)!] })) {
        const en = label(input), th = label(input, "th");
        console.info("SHARED-I04", aspect, stated, en, th);
        expect.soft(en.match(new RegExp(aspect, "giu"))).toHaveLength(1);
        expect.soft(en.match(/160/gu)).toHaveLength(1);
        expect.soft(en).toContain("SBP > 160 mmHg");
        expect.soft(th).toContain("160");
        expect.soft(th).toMatch(aspect === "worsens" ? /มากขึ้น/u : /ยัง|ต่อเนื่อง/u);
        const saved = C39Api.importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
        expect(saved.relations![0].condition).toMatchObject({ aspect, measurement: { operation: "gt", value: 160, unit: "mmHg" } });
      }
    }
  });

  it("I04 retains ordinary noun casing when the typed finding persists", () => {
    const graph: C39Api.CanonicalInstructionGraph = { sourceText: "", sourceLocale: "en", actions: [{
      force: C39Api.AdviceForce.Instruction, predicate: { lemma: "call", semanticClass: "communication" },
      span: { start: 0, end: 0 }, sourceText: "",
      args: [{ role: C39Api.AdviceArgumentRole.Object, text: "the clinic", i18n: { th: "คลินิก" } }]
    }], relations: [{ kind: C39Api.AdviceRelation.If, toActionIndex: 0,
      condition: { role: C39Api.AdviceArgumentRole.Condition, text: "Dizziness", aspect: "persists",
        coding: { system: "http://snomed.info/sct", code: "404640003", display: "Dizziness" },
        i18n: { en: "Dizziness", th: "เวียนศีรษะ" } }
    }] };
    for (const input of views({ extension: [C39Api.buildInstructionGraphExtension(graph)!] })) {
      const en = label(input), th = label(input, "th");
      console.info("SHARED-I04-ordinary", en, th);
      expect(en).toContain("dizziness persists");
      expect(th).toContain("ยังเวียนศีรษะ");
      const saved = C39Api.importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
      expect(saved.relations![0].condition).toMatchObject({ aspect: "persists", coding: { code: "404640003" } });
    }
  });

  it.each([false, true])("I05 checks the actual direct row guard when complete=%s", complete => {
    const head = "Do not drive", guard = "if you feel dizzy", source = head + " " + guard;
    const graph: C39Api.CanonicalInstructionGraph = { sourceText: source, sourceLocale: "en", actions: [{
      force: C39Api.AdviceForce.Warning, polarity: C39Api.AdvicePolarity.Negate,
      predicate: { lemma: "drive", semanticClass: "activity" }, args: [],
      span: { start: 0, end: source.length }, sourceText: source
    }], relations: [{ kind: C39Api.AdviceRelation.If, toActionIndex: 0, text: guard,
      span: { start: head.length + 1, end: source.length } }] };
    const row: C39Api.FhirDosage = { extension: [C39Api.buildInstructionGraphExtension(graph)!],
      additionalInstruction: [{ text: source, _text: C39Api.withPrimitiveTranslation(
        tr("en", complete ? source : head), "th", complete ? "ห้ามขับรถถ้าเวียนศีรษะ" : "ห้ามขับรถ") }] };
    for (const input of views(row)) {
      const en = label(input), th = label(input, "th");
      console.info("SHARED-I05", complete, en, th);
      expect.soft(en).toContain(head);
      expect.soft(en.match(/if you feel dizzy/giu)).toHaveLength(1);
      expect.soft(th).toContain("ห้ามขับรถ");
      expect.soft(th).toMatch(/เวียนศีรษะ|you feel dizzy/u);
      const a = C39Api.importCanonicalCourse(input).stages[0].administrations[0];
      expect(a.syntax!.instructionGraph!.relations![0].condition).toBeUndefined();
      expect(a.predicate).toBeUndefined();
    }
  });


  it.each(["persists", "worsens"] as const)("I04 inline measurement retains its %s and independently selected Time", aspect => {
    const comparison = "SBP > 160 mmHg", source = "Do not drive if " + comparison;
    for (const stated of [false, true]) for (const timed of [false, true]) {
      const enBody = comparison + (stated ? " " + aspect : "") + (timed ? " before 08:00" : "");
      const thBody = (stated && aspect === "persists" ? "ยัง" : "") + comparison +
        (stated && aspect === "worsens" ? "มากขึ้น" : "") + (timed ? " ก่อน08:00" : "");
      const graph: C39Api.CanonicalInstructionGraph = { sourceText: source, sourceLocale: "en", actions: [{
        force: C39Api.AdviceForce.Warning, polarity: C39Api.AdvicePolarity.Negate,
        predicate: { lemma: "drive", semanticClass: "activity" }, span: { start: 0, end: source.length }, sourceText: source,
        args: [{ role: C39Api.AdviceArgumentRole.Condition, relation: C39Api.AdviceRelation.If,
          text: comparison, i18n: { en: enBody, th: thBody },
          span: { start: source.indexOf(comparison), end: source.length } }]
      }], relations: [{ kind: C39Api.AdviceRelation.If, toActionIndex: 0, text: "if " + comparison,
        span: { start: source.indexOf("if "), end: source.length },
        condition: { role: C39Api.AdviceArgumentRole.Condition, text: comparison, aspect,
          measurement: { kind: "measurement", name: "SBP", operation: "gt", value: 160,
            unit: "mmHg", text: comparison } },
        ...(timed ? { conditionTiming: { role: C39Api.AdviceArgumentRole.Time, relation: C39Api.AdviceRelation.Before,
          text: "before 08:00", normalized: "08:00" } } : {})
      }] };
      for (const input of views({ extension: [C39Api.buildInstructionGraphExtension(graph)!] })) {
        const en = label(input), th = label(input, "th");
        console.info("SHARED-I04-inline", aspect, stated, timed, en, th);
        expect.soft(en).toContain("Do not drive");
        expect.soft(en).toContain(comparison);
        expect.soft(en.match(new RegExp(aspect, "giu"))).toHaveLength(1);
        expect.soft(th).toContain("ห้ามขับรถ");
        expect.soft(th).toMatch(aspect === "persists" ? /ยัง|ต่อเนื่อง/u : /มากขึ้น/u);
        if (timed) {
          expect.soft(en.match(/08:00/gu)).toHaveLength(1);
          expect.soft(th.match(/08:00/gu)).toHaveLength(1);
        }
        const a = C39Api.importCanonicalCourse(input).stages[0].administrations[0];
        expect(a.syntax!.instructionGraph!.relations![0].condition)
          .toMatchObject({ aspect, measurement: { operation: "gt", value: 160, unit: "mmHg" } });
        expect(a.predicate).toBeUndefined();
      }
    }
  });

  it("I04 keeps each selected persistence when only the first Thai operand states it", () => {
    const first = "ยังเวียนศีรษะ", second = "คลื่นไส้", body = first + "หรือ" + second;
    const source = "ถ้า" + body + " ห้ามขับรถ", start = source.indexOf(body), end = start + body.length;
    const graph: C39Api.CanonicalInstructionGraph = { sourceText: source, sourceLocale: "th", actions: [{
      force: C39Api.AdviceForce.Warning, polarity: C39Api.AdvicePolarity.Negate,
      predicate: { lemma: "drive", semanticClass: "activity" }, args: [],
      span: { start: end + 1, end: source.length }, sourceText: "ห้ามขับรถ"
    }], relations: [{ kind: C39Api.AdviceRelation.If, toActionIndex: 0, text: source.slice(0, end),
      span: { start: 0, end }, condition: { operator: "any", text: body, span: { start, end }, operands: [
        { role: C39Api.AdviceArgumentRole.Condition, text: "เวียนศีรษะ", aspect: "persists",
          coding: { system: "http://snomed.info/sct", code: "404640003", display: "Dizziness" },
          i18n: { en: "dizziness", th: "เวียนศีรษะ" }, span: { start, end: start + first.length } },
        { role: C39Api.AdviceArgumentRole.Condition, text: second, aspect: "persists",
          coding: { system: "http://snomed.info/sct", code: "422587007", display: "Nausea" },
          i18n: { en: "nausea", th: second }, span: { start: start + body.indexOf(second), end } }
      ] }
    }] };
    for (const input of views({ extension: [C39Api.buildInstructionGraphExtension(graph)!] })) {
      const en = label(input), th = label(input, "th");
      console.info("SHARED-I04-scope", en, th);
      expect.soft(en).toMatch(/dizziness persists/iu);
      expect.soft(en).toMatch(/nausea persists/iu);
      expect.soft(th).toContain("ยังคลื่นไส้");
      const condition = C39Api.importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!.relations![0].condition!;
      expect(condition).toMatchObject({ operator: "any", operands: [{ aspect: "persists" }, { aspect: "persists" }] });
    }
  });

});
