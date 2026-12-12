import { expect, it } from "vitest";
import {
  AdviceArgumentRole as A, AdviceForce, AdviceRelation as R, FhirPeriodUnit,
  buildInstructionGraphExtension, formatSig, importCanonicalCourse, projectCanonicalCourse,
  withPrimitiveTranslation, type CanonicalInstructionGraph, type FhirDosage
} from "../src";

function render(selected: string) {
  const sourceText = "Call the clinic if you feel dizzy";
  const graph: CanonicalInstructionGraph = {
    sourceText, sourceLocale: "en",
    actions: [{ force: AdviceForce.Instruction,
      predicate: { lemma: "call", display: "Call", semanticClass: "communication", i18n: { th: "โทรติดต่อ" } },
      args: [{ role: A.Object, text: "the clinic", i18n: { th: "คลินิก" } }],
      span: { start: 0, end: 15 }, sourceText: "Call the clinic" }],
    relations: [{ kind: R.If, toActionIndex: 0, text: "if you feel dizzy",
      span: { start: 16, end: 33 }, condition: { role: A.Condition, text: "dizzy", normalized: "Dizziness",
        coding: { system: "http://snomed.info/sct", code: "404640003", display: "Dizziness" },
        i18n: { th: "เวียนศีรษะ" }, span: { start: 28, end: 33 } },
      conditionTiming: { role: A.Time, text: "breakfast", normalized: "CM", relation: R.Before,
        i18n: { en: "breakfast", th: "อาหารเช้า" }, sourceId: "independent-time",
        sourceExtensions: [{ url: "urn:clinic:timing-owner", valueString: "retain" }] } }]
  };
  const row: FhirDosage = {
    method: { text: "Take" }, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } },
    additionalInstruction: [{ id: "direct-warning", text: sourceText,
      _text: withPrimitiveTranslation({ id: "direct-warning-text" }, "en", selected) }],
    extension: [buildInstructionGraphExtension(graph)!]
  };
  const native = importCanonicalCourse([row]);
  const fresh = <T>(data: T): T => JSON.parse(JSON.stringify(data));
  const views = [native, fresh([row]), fresh(projectCanonicalCourse(native).fhirNext)];
  return views.map(view => {
    const original = structuredClone(view);
    const en = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
    const edge = importCanonicalCourse(view).stages[0].administrations[0].syntax?.instructionGraph?.relations?.[0];
    expect(edge?.conditionTiming).toMatchObject({
      relation: R.Before, normalized: "CM", sourceId: "independent-time",
      sourceExtensions: [{ url: "urn:clinic:timing-owner", valueString: "retain" }]
    });
    expect(en).toContain("1 tablet");
    expect(en).toContain("8:00");
    expect(view).toStrictEqual(original);
    return en;
  });
}

it("retains a separate symptom time when a translated message has the same deadline", () => {
  for (const text of render("Call the clinic if dizzy and leave a message before breakfast")) {
    expect(text).toContain("leave a message before breakfast");
    expect(text).toMatch(/if (?:you feel )?dizzy before breakfast/i);
    expect(text.match(/before breakfast/gi)).toHaveLength(2);
  }
});

it("prints the symptom time only once if it immediately follows the selected finding", () => {
  for (const text of render("Contact the clinic if dizzy before breakfast and leave a message")) {
    expect(text).toContain("if dizzy before breakfast and leave a message");
    expect(text.match(/before breakfast/gi)).toHaveLength(1);
  }
});

it("does not borrow a translated deadline from a later sentence", () => {
  for (const text of render("Contact the clinic if dizzy. Leave a message before breakfast.")) {
    expect(text).toContain("Leave a message before breakfast");
    expect(text).toMatch(/if (?:you feel )?dizzy before breakfast/i);
    expect(text.match(/before breakfast/gi)).toHaveLength(2);
  }
});
