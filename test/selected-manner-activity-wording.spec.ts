import { describe, expect, it } from "vitest";
import {
  formatSig, getInstructionActionLocaleAdapter, parseSig, registerInstructionActionLocaleAdapter,
  toFhirR5Dosages, withPrimitiveTranslation
} from "../src";
import { AdviceArgumentRole, AdviceForce, AdviceRelation, type AdviceFrame, type FhirDosage } from "../src/types";
import {
  buildActionExtension, buildInstructionGraphExtension, MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL
} from "../src/instruction-graph-fhir";

function check(source: string, locale: "en" | "th", english: string, thai: string) {
  const result = parseSig(source, { locale });
  for (const view of [result.meta.canonical.course!, result.fhir, result.fhirNext,
    toFhirR5Dosages(result.fhir), toFhirR5Dosages(result.fhirNext)]) {
    const copy = JSON.parse(JSON.stringify(view));
    expect(formatSig(copy, "long", { locale: "en", realizationMode: "normalized" })).toBe(english);
    expect(formatSig(copy, "long", { locale: "th", realizationMode: "normalized" })).toBe(thai);
  }
}

describe("Activity of an action with a coded manner", () => {
  it("retains each direction on the relevant action", () => {
    check("Rub gently after use.", "en", "Rub gently after use.", "ถูเบาๆหลังใช้.");
    check("Rub gently after use and rub gently before use.", "en",
      "Rub gently after use and rub gently before use.", "ถูเบาๆหลังใช้ และ ถูเบาๆก่อนใช้.");
    check("ถูเบาๆ หลังใช้ เขย่าให้ทั่ว", "th",
      "Rub gently after use; shake thoroughly.", "ถูเบาๆหลังใช้; เขย่าให้ทั่ว.");
  });

  it("keeps the selected activity available to a registered action renderer", () => {
    const saved = getInstructionActionLocaleAdapter("en");
    try {
      registerInstructionActionLocaleAdapter({ ...saved, selectLexicalRealization(input) {
        if (input.frame.predicate.lemma === "rub" && input.selectedActivity?.relation === AdviceRelation.After)
          return { ...input, label: "Massage" };
        return saved.selectLexicalRealization?.(input) ?? input;
      } });
      check("Rub gently after use. Shake well.", "en",
        "Massage gently after use; shake thoroughly.", "ถูเบาๆหลังใช้; เขย่าให้ทั่ว.");
    } finally { registerInstructionActionLocaleAdapter(saved); }
  });

  it("keeps the later head's own activity and the full negative instruction", () => {
    check("Rub gently. Shake well after use.", "en",
      "Rub gently; shake thoroughly after use.", "ถูเบาๆ; เขย่าให้ทั่วหลังใช้.");
    check("Do not rub gently after use.", "en",
      "Do not rub gently after use.", "ห้ามถูเบาๆหลังใช้.");
  });

  it("keeps a clinic's separate wording on supplied manner and activity rows", () => {
    const sourceText = "Rub gently after use. Shake well.";
    const coding = { system: "http://snomed.info/sct", code: "418449005", display: "Gently" };
    const activity = { role: AdviceArgumentRole.Activity, text: "use", relation: AdviceRelation.After,
      i18n: { th: "ใช้" }, span: { start: 17, end: 20 } };
    const frame: AdviceFrame = {
      predicate: { lemma: "rub", display: "Rub", semanticClass: "apply", realizer: "result", i18n: { th: "ถู" } },
      sourceText: "Rub gently after use", span: { start: 0, end: 20 }, authoredOccurrenceId: "clinic-action",
      args: [{ role: AdviceArgumentRole.Manner, text: "gently", coding, i18n: { th: "เบาๆ" },
        span: { start: 4, end: 10 } }, activity], force: AdviceForce.Sequence, relation: AdviceRelation.After
    };
    const follower: AdviceFrame = {
      predicate: { lemma: "shake", display: "Shake", semanticClass: "prepare", i18n: { th: "เขย่า" } },
      sourceText: "Shake well", span: { start: 22, end: 32 }, authoredOccurrenceId: "clinic-follow",
      args: [{ role: AdviceArgumentRole.Manner, text: "well", i18n: { th: "ให้ทั่ว" } }], force: AdviceForce.Sequence
    };
    const row = (selected: AdviceFrame, text: string, thai: string, attachment: string) => ({
      text, _text: withPrimitiveTranslation(undefined, "th", thai),
      extension: [{ url: MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL, extension: [
        buildActionExtension(selected), { url: "attachment", valueCode: attachment }
      ] }]
    });
    const input: FhirDosage = {
      extension: [buildInstructionGraphExtension({ sourceText, sourceLocale: "en", actions: [frame, follower],
        primaryOwnership: {}, relations: [{ kind: AdviceRelation.Then, implicit: true, fromActionIndex: 0,
          toActionIndex: 1, span: { start: 20, end: 21 }, text: "." }] })!],
      additionalInstruction: [
        { ...row(frame, "Rub gently", "ถูบริเวณที่กำหนดเบาๆ", "independent"), coding: [coding] },
        row({ ...frame, sourceText: "after use", span: { start: 11, end: 20 }, args: [activity] },
          "after use", "หลังใช้ยาเสร็จแล้ว", "administration")
      ]
    };
    for (const view of [[input], { step: [{ component: [input] }] }]) {
      const text = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
      expect(text.split("ถูบริเวณที่กำหนดเบาๆ")).toHaveLength(2);
      expect(text.split("หลังใช้ยาเสร็จแล้ว")).toHaveLength(2);
    }
  });
});
