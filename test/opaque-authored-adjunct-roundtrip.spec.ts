import { it, expect } from "vitest";
import {
  AdviceArgumentRole, AdvicePolarity, AdviceRelation, calculateTotalUnits, formatSig,
  getMedicationInstructionAction, getMedicationInstructionConcept, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions
} from "../src";

const custom: ParseOptions = {
  instructionActionMap: { local: { ...getMedicationInstructionAction("cover")!, aliases: ["local"] } },
  instructionConceptMap: { procedure: { ...getMedicationInstructionConcept("occlusive_dressing")!,
    role: AdviceArgumentRole.Object, aliases: ["procedure"] } }
};

function forms(parsed: ReturnType<typeof parseSig>) {
  const wire = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
  return [parsed.meta.canonical.course!, wire(parsed.fhir), wire(parsed.fhirNext),
    wire(toFhirR5Dosages(parsed.fhir, parsed.course))];
}

const timing = {
  orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
  frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } }
};

it.each([
  { source: "Take 1 tablet daily; Do not drive, drink alcohol or operate machinery if dizzy, and wash hands", next: "wash" },
  { source: "Take 1 tablet daily; Do not drive, drink alcohol or operate machinery, and call clinic if rash develops", next: "call" },
  { source: "Take 1 tablet daily; wash hands; Do not drive, drink alcohol or operate machinery before driving", next: "wash" },
  { source: "Take 1 tablet daily; local procedure; wash hands; Do not drive, drink alcohol or operate machinery before driving",
    next: "wash", options: custom }
])("retains complete authored warnings and independent care in normalized public $source", fixture => {
  const original = parseSig(fixture.source, fixture.options);
  for (const input of forms(original)) for (const locale of ["en", "th"] as const) {
    const label = formatSig(input, "long", { locale, realizationMode: "normalized" });
    const reparsed = parseSig(label, fixture.options);
    for (const wire of forms(reparsed)) {
      const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
      const graphs = rows.flatMap(row => row.syntax?.instructionGraph ? [row.syntax.instructionGraph] : []);
      const actions = graphs.flatMap(graph => graph.actions);
      expect(actions.some(action => action.predicate.lemma === fixture.next && action.polarity !== AdvicePolarity.Negate)).toBe(true);
      expect(actions.some(action => action.predicate.lemma === "drive" && action.polarity === AdvicePolarity.Negate)).toBe(true);
      expect(actions.some(action => action.predicate.lemma === "drink" && action.polarity === AdvicePolarity.Negate ||
        action.predicate.lemma === "avoid" && action.args.some(arg => /alcohol|แอลกอฮอล์/iu.test(arg.text ?? arg.normalized ?? "")))).toBe(true);
      if (fixture.options) expect(actions.some(action => action.predicate.lemma === "cover" &&
        action.polarity !== AdvicePolarity.Negate)).toBe(true);
      if (fixture.next === "call") expect(graphs.some(graph => graph.relations?.some(relation =>
        relation.kind === AdviceRelation.If && graph.actions[relation.toActionIndex]?.predicate.lemma === "call"))).toBe(true);
      const authored = graphs.flatMap(graph => [
        ...graph.opaqueSpans?.map(span => span.text) ?? [],
        ...graph.actions.flatMap(action => action.args.map(arg => arg.text))
      ]).join(" ");
      expect(authored).toContain("operate machinery");
      expect(nextDueDoses(wire, { ...timing, limit: 2 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ ...timing, dosage: wire, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
    }
  }
});

it.each([
  "Do not drive, drink alcohol or operate machinery if dizzy, and wash hands",
  "Wash hands. Do not drive. Avoid alcoholic drinks. Do not operate machinery before driving."
])("keeps independently selected undosed advice through its own labels: %s", source => {
  for (const input of forms(parseSig(source))) for (const locale of ["en", "th"] as const) {
    const label = formatSig(input, "long", { locale, realizationMode: "normalized" });
    for (const wire of forms(parseSig(label))) {
      const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
      const graphs = rows.flatMap(row => row.syntax?.instructionGraph ? [row.syntax.instructionGraph] : []);
      const actions = graphs.flatMap(graph => graph.actions);
      expect(rows.every(row => !row.amounts?.length && !row.schedule?.recurrence)).toBe(true);
      expect(actions.some(action => action.predicate.lemma === "wash" && !action.polarity)).toBe(true);
      expect(actions.some(action => action.predicate.lemma === "drive" && action.polarity === AdvicePolarity.Negate)).toBe(true);
      expect(actions.some(action => action.predicate.lemma === "drink" && action.polarity === AdvicePolarity.Negate ||
        action.predicate.lemma === "avoid" && action.args.some(arg => /alcohol|แอลกอฮอล์/iu.test(arg.text ?? arg.normalized ?? "")))).toBe(true);
      expect(graphs.some(graph => graph.relations?.some(relation => relation.kind === AdviceRelation.If &&
        graph.actions[relation.toActionIndex]?.predicate.lemma === "wash"))).toBe(false);
      expect(nextDueDoses(wire, { ...timing, limit: 2, durationValue: 2, durationUnit: "d" })).toEqual([]);
      try {
        const units = calculateTotalUnits({ ...timing, dosage: wire, durationValue: 2, durationUnit: "d" });
        expect(units.totalUnits).toBe(0);
      } catch (error) {
        expect(error).toMatchObject({ code: "missing-dose" });
      }
    }
  }
});
