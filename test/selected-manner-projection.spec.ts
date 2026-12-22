import { expect, it } from "vitest";
import {
  formatSig, getInstructionActionLocaleAdapter, importCanonicalCourse, nextDueDoses, parseSig, registerInstructionActionLocaleAdapter,
  toFhirR5Dosages, withPrimitiveTranslation
} from "../src";
import { AdviceArgumentRole, AdviceForce, AdviceRelation, type AdviceFrame, type FhirDosage } from "../src/types";
import {
  buildActionExtension, buildInstructionGraphExtension, MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL
} from "../src/instruction-graph-fhir";

function check(source: string, english: string, thai: string) {
  const parsed = parseSig(source, { locale: "en" });
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir), toFhirR5Dosages(parsed.fhirNext)]) {
    const fresh = JSON.parse(JSON.stringify(view));
    expect(formatSig(fresh, "long", { locale: "en", realizationMode: "normalized" })).toBe(english);
    expect(formatSig(fresh, "long", { locale: "th", realizationMode: "normalized" })).toBe(thai);
  }
}

it("keeps the selected activity with its own manner and action", () => {
  check("Rinse thoroughly after use.", "Rinse thoroughly after use.", "ล้างให้ทั่วหลังใช้.");
  check("Rinse thoroughly after use and rinse thoroughly before use.",
    "Rinse thoroughly after use and rinse thoroughly before use.", "ล้างให้ทั่วหลังใช้ และ ล้างให้ทั่วก่อนใช้.");
  check("Rinse thoroughly. Shake well after use.",
    "Rinse thoroughly; shake thoroughly after use.", "ล้างให้ทั่ว; เขย่าให้ทั่วหลังใช้.");
});

it("keeps the time of rinsing with an independent registered action renderer", () => {
  const saved = getInstructionActionLocaleAdapter("en");
  try {
    registerInstructionActionLocaleAdapter({ ...saved, selectLexicalRealization(input) {
      if (input.frame.predicate.lemma === "rinse" && input.selectedActivity?.relation === AdviceRelation.Before)
        return { ...input, label: "Cleanse" };
      return saved.selectLexicalRealization?.(input) ?? input;
    } });
    check("Rinse thoroughly after use. Shake well.", "Rinse thoroughly after use; shake thoroughly.",
      "ล้างให้ทั่วหลังใช้; เขย่าให้ทั่ว.");
    check("Rinse thoroughly before use. Shake well.", "Cleanse thoroughly before use; shake thoroughly.",
      "ล้างให้ทั่วก่อนใช้; เขย่าให้ทั่ว.");
  } finally { registerInstructionActionLocaleAdapter(saved); }
});

it("preserves a supplied independent translation of the full action", () => {
  const sourceText = "Rinse thoroughly after use.";
  const frame: AdviceFrame = {
    predicate: { lemma: "rinse", display: "Rinse", semanticClass: "cleanse", realizer: "site-relation", i18n: { th: "ล้าง" } },
    span: { start: 0, end: 26 }, sourceText: sourceText.slice(0, 26), authoredOccurrenceId: "clinic-rinse",
    relation: AdviceRelation.After, force: AdviceForce.Sequence,
    args: [{ role: AdviceArgumentRole.Manner, text: "thoroughly", i18n: { th: "ให้ทั่ว" },
      coding: { system: "http://snomed.info/sct", code: "769407000" }, span: { start: 6, end: 16 } },
      { role: AdviceArgumentRole.Activity, text: "use", relation: AdviceRelation.After,
        i18n: { th: "ใช้" }, span: { start: 23, end: 26 } }]
  };
  const text = "หลังใช้เสร็จแล้ว ล้างให้สะอาดทั่วบริเวณ";
  const input: FhirDosage = {
    extension: [buildInstructionGraphExtension({ sourceText, sourceLocale: "en", actions: [frame], primaryOwnership: {} })!],
    additionalInstruction: [{
      text: "Rinse thoroughly", _text: withPrimitiveTranslation(undefined, "th", text),
      extension: [{ url: MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL, extension: [
        buildActionExtension(frame), { url: "attachment", valueCode: "independent" }
      ] }]
    }]
  };
  for (const view of [[input], { step: [{ component: [input] }] }])
    expect(formatSig(view, "long", { locale: "th", realizationMode: "normalized" })).toBe(text + ".");
});

it("retains both the selected material and the action's temporal relation", () => {
  check("Rinse thoroughly with water after use.",
    "Rinse thoroughly with water after use.", "ล้างให้ทั่วด้วยน้ำหลังใช้.");
  check("Rinse thoroughly with clean water after use.",
    "Rinse thoroughly with clean water after use.", "ล้างให้ทั่วด้วยน้ำสะอาดหลังใช้.");
  check("Rinse thoroughly with water before use. Shake well.",
    "Rinse thoroughly with water before use; shake thoroughly.", "ล้างให้ทั่วด้วยน้ำก่อนใช้; เขย่าให้ทั่ว.");
});

it("keeps the subsequent action's own time separate from the rinsing material", () => {
  check("Rinse thoroughly with water. Shake well after use.",
    "Rinse thoroughly with water; shake thoroughly after use.", "ล้างให้ทั่วด้วยน้ำ; เขย่าให้ทั่วหลังใช้.");
  check("Do not rinse thoroughly with water after use.",
    "Do not rinse thoroughly with water after use.", "ห้ามล้างให้ทั่วด้วยน้ำหลังใช้.");
});

it.each([
  ["en", "Rinse thoroughly with water; then shake well after use.", "rinse", "; then"],
  ["en", "Rinse the mouth with water. Shake well after use.", "rinse", "."],
  ["th", "บ้วนปากให้ทั่วด้วยน้ำ. เขย่าขวดหลังใช้.", "rinse_mouth", "."],
] as const)("retains the original material and independently governed local activity: %s %s", (locale, source, cleanser, marker) => {
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const wire = structuredClone(input);
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    const graphs = rows.flatMap(row => row.syntax?.instructionGraph ? [row.syntax.instructionGraph] : []);
    const acts = graphs.flatMap(graph => graph.actions);
    expect(acts.map(action => action.predicate.lemma)).toEqual([cleanser, "shake"]);
    expect(acts[0].args).toContainEqual(expect.objectContaining({ role: "substance", relation: "with" }));
    expect(acts[0].args.some(argument => argument.role === "activity")).toBe(false);
    expect(acts[1].args).toContainEqual(expect.objectContaining({ role: "activity", relation: "after" }));
    expect(acts[1].args.some(argument => argument.role === "substance")).toBe(false);
    expect(graphs.flatMap(graph => graph.relations ?? [])).toContainEqual(expect.objectContaining({
      kind: "then", fromActionIndex: 0, toActionIndex: 1,
      ...(marker === "." ? { implicit: true } : {}),
      span: { start: source.indexOf(marker), end: source.indexOf(marker) + marker.length },
    }));
    expect(rows.every(row => !row.amounts?.length && !row.schedule?.recurrence)).toBe(true);
    expect(nextDueDoses(wire, {
      from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 7,
    })).toEqual([]);
  }
});

it("does not use a connector inside a complete declared Material to split the local procedure", () => {
  const parsed = parseSig("Rinse thoroughly with water then shake well after use", {
    locale: "en",
    instructionConceptMap: {
      "water then shake well after use": {
        role: AdviceArgumentRole.Material, code: "whole-material", display: "clinic preparation",
      },
    },
  });
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const wire = structuredClone(input);
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    const graphs = rows.flatMap(row => row.syntax?.instructionGraph ? [row.syntax.instructionGraph] : []);
    expect(graphs.some(graph => graph.actions.some(action => action.predicate.lemma === "shake"))).toBe(false);
    expect(graphs.some(graph => graph.relations?.some(link => link.kind === AdviceRelation.Then))).toBe(false);
    expect(rows.every(row => !row.amounts?.length)).toBe(true);
  }
});
