import { describe, expect, it } from "vitest";

import { AdviceArgumentRole, AdviceForce, AdviceRelation, FhirPeriodUnit, buildInstructionGraphExtension, formatSig, importCanonicalCourse, projectCanonicalCourse, hasUntranslatedText, type AdviceFrame, type CanonicalInstructionGraph, type FhirDosage } from "../src/index";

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

describe("FULL6288888445 selected action and condition wording", () => {
  const A = AdviceArgumentRole, R = AdviceRelation;
  const call = (sourceText: string, start: number): AdviceFrame => ({
    force: AdviceForce.Instruction,
    predicate: { lemma: "call", display: "Call", semanticClass: "communication", i18n: { th: "โทร" } },
    args: [{ role: A.Object, text: "the clinic", i18n: { th: "คลินิก" } }],
    sourceText, span: { start, end: start + sourceText.length }
  });

  function checkGraph(graph: CanonicalInstructionGraph, locale: string,
      check: (text: string, missing: boolean) => void, selected?: string) {
    const original = structuredClone(graph);
    const row = doseRow(graph);
    if (selected !== undefined) row.additionalInstruction = [{
      text: graph.sourceText, _text: translation(locale, selected)
    }];
    const source = copy([row]), saved = structuredClone(source);
    const native = importCanonicalCourse(source);
    for (const input of [native, copy(source), copy(projectCanonicalCourse(native).fhirNext)]) {
      const before = structuredClone(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, clocks: ["08:00:00"] });
      const retained = member.syntax!.instructionGraph!;
      if (graph.relations) expect(retained.relations).toMatchObject(graph.relations);
      else expect(retained.actions[0].args[1]).toMatchObject(graph.actions[0].args[1]);
      check(formatSig(input, "long", { locale, realizationMode: "normalized" }), hasUntranslatedText(input, locale));
      expect(input).toStrictEqual(before);
    }
    expect(source).toStrictEqual(saved);
    expect(graph).toStrictEqual(original);
  }

  it("I07 keeps a single measured lead before daily meal and clock anchors", () => {
    for (const [normalized, text, expected] of [
      ["CM", "breakfast every day", "15 minutes before breakfast every day"],
      ["08:00", "08:00 every day", "15 minutes before 08:00 every day"],
      ["CM", "15 minutes before breakfast every day", "15 minutes before breakfast every day"]
    ]) {
      const action = call("", 0);
      action.args.push({ role: A.Time, text, normalized, relation: R.Before, i18n: { en: text },
        quantity: { value: 15, unit: "min" } });
      checkGraph({ sourceText: "", sourceLocale: "en", actions: [action] }, "en", preview => {
        expect(preview).toContain("Call the clinic " + expected);
        expect(preview.match(/15 minutes before/gu)).toHaveLength(1);
      });
    }
  });

  it("I08 separates a follow-up message deadline from the timed systolic threshold", () => {
    const target = "Contact the clinic", predicate = "SBP is below 90 mmHg", guard = "if " + predicate;
    const sourceText = target + " " + guard, end = sourceText.length;
    const graph: CanonicalInstructionGraph = {
      sourceLocale: "en", sourceText, actions: [call(target, 0)],
      relations: [{ kind: R.If, toActionIndex: 0, text: guard, span: { start: target.length + 1, end },
        condition: { role: A.Condition, text: predicate, normalized: "sbp",
          measurement: { kind: "measurement", name: "sbp", operation: "lt", value: 90, unit: "mmHg", text: predicate },
          span: { start: sourceText.indexOf(predicate), end } },
        conditionTiming: { role: A.Time, text: "breakfast", normalized: "CM", relation: R.Before } }]
    };
    const selected = sourceText + " and leave a message before breakfast";
    checkGraph(graph, "en", preview => {
      expect(preview).toContain(selected);
      expect(preview.slice(preview.indexOf(selected) + selected.length))
        .toMatch(/\bif SBP (?:is below|<) 90 mmHg before breakfast\b/iu);
      expect(preview.match(/before breakfast/gu)).toHaveLength(2);
      expect(preview.match(/leave a message/gu)).toHaveLength(1);
    }, selected + ".");
    checkGraph(graph, "en", preview => {
      expect(preview).toContain(sourceText + " before breakfast");
      expect(preview.match(/before breakfast/gu)).toHaveLength(1);
      expect(preview.match(/90 mmHg/gu)).toHaveLength(1);
    }, sourceText + " before breakfast.");
  });

  function guardedCall(anchor: string, activity: boolean, supplied?: string, timedPredicate?: string): CanonicalInstructionGraph {
    const stem = "If dizziness", offset = activity ? "30 minutes after " : "after ";
    const sourceText = stem + " " + offset + anchor + ", call the clinic.";
    const timingStart = stem.length + 1;
    return {
      sourceText, sourceLocale: "en", actions: [call("call the clinic", sourceText.indexOf("call"))],
      relations: [{ kind: R.If, toActionIndex: 0, span: { start: 0, end: stem.length },
        ...(activity ? {} : { text: stem }),
        condition: { role: A.Condition, text: "dizziness", normalized: "dizziness",
          coding: { system: "http://snomed.info/sct", code: "404640003", display: "Dizziness" },
          i18n: { en: "dizziness", th: timedPredicate ?? "เวียนศีรษะ" } },
        conditionTiming: {
          role: activity ? A.Activity : A.Time, relation: R.After, text: anchor,
          normalized: activity ? anchor : "CM",
          ...(activity ? { quantity: { value: 30, unit: "min" },
            span: { start: timingStart, end: sourceText.indexOf(",") } } : {}),
          ...(supplied === undefined ? {} : { i18n: { th: supplied } })
        } }]
    };
  }

  it("B08 localizes an exact measured activity and flags only the retained foreign anchor", () => {
    for (const [anchor, selected, expected, missing] of [
      ["cleaning", undefined, "การทำความสะอาด", false],
      ["cleaning", "ทำความสะอาด", "ทำความสะอาด", false],
      ["cleaning the wound", undefined, "cleaning the wound", true]
    ] as const) {
      checkGraph(guardedCall(anchor, true, selected), "th", (text, untranslated) => {
        expect(text).toContain("คลินิก");
        expect(text).toContain("เวียนศีรษะ");
        expect(text.match(/30\s*นาที/gu)).toHaveLength(1);
        expect(text.replace(/\s+/gu, "")).toContain("30นาทีหลัง" + expected.replace(/\s+/gu, ""));
        if (!missing) expect(text).not.toContain("cleaning");
        expect(untranslated).toBe(missing);
      });
    }
  });

  it("B09 retains a single after-breakfast guard for both complete and partial Thai predicates", () => {
    for (const predicate of ["เวียนศีรษะหลังอาหารเช้า", "เวียนศีรษะ"]) {
      checkGraph(guardedCall("breakfast", false, undefined, predicate), "th", preview => {
        expect(preview).toContain("คลินิก");
        expect(preview.replace(/\s+/gu, "")).toContain("เวียนศีรษะหลังอาหารเช้า");
        expect(preview.match(/อาหารเช้า/gu)).toHaveLength(1);
      });
    }
  });
});
