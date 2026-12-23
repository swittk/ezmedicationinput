import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, parseSig } from "../src";

function views(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))];
}

describe("English directions after a method without a dose", () => {
  it("preserves a Thai five-minute wait and rinse in both languages", () => {
    const parsed = parseSig("สระผม ทิ้งไว้ 5 นาที แล้วล้างออก");
    const english = "Shampoo; then leave on for 5 minutes; then rinse.";
    expect(parsed.fhir[0].text).toBe(english);
    for (const input of views(parsed)) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const actions = members[0].syntax!.instructionGraph!.actions;
      expect(actions.map(action => action.predicate.lemma)).toEqual(["shampoo", "leave", "rinse"]);
      expect(actions[1].args[0]).toMatchObject({ role: "duration", quantity: { value: 5, unit: "min" } });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(english);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("สระผม จากนั้นทิ้งไว้ 5 นาที จากนั้นล้างออก.");
    }
  });

  it("keeps conjunction and disjunction on their actual endpoints", () => {
    for (const [source, coordination] of [
      ["Shampoo and rinse thoroughly.", "conjunction"],
      ["Shampoo or rinse thoroughly.", "disjunction"]
    ]) {
      for (const input of views(parseSig(source))) {
        const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax?.instructionGraph;
        expect(graph?.connectorSpans?.[0]).toMatchObject({
          coordination, actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
        });
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(source);
      }
    }
  });

  it("keeps the original procedural group local on either side of a measured prescription", () => {
    for (const [source, coordination] of [
      ["Take 1 tablet daily. Shampoo and rinse thoroughly.", "conjunction"],
      ["Shampoo or rinse thoroughly; take 1 tablet daily.", "disjunction"]
    ]) {
      const parsed = parseSig(source);
      const input = parsed.meta.canonical.course!;
      for (const round of [parsed, ...(["en", "th"] as const).map(locale =>
        parseSig(formatSig(input, "long", { locale, realizationMode: "normalized" }), { locale }))]) {
        for (const wire of views(round)) {
          const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
          const graphs = rows.flatMap(row => row.syntax?.instructionGraph ? [row.syntax.instructionGraph] : []);
          const graph = graphs.find(g => g.actions.some(action => action.predicate.lemma === "shampoo"));
          expect(graph?.actions.map(a => a.predicate.lemma)).toEqual(["shampoo", "rinse"]);
          expect(graph?.actions[1].args[0]).toMatchObject({ role: "manner", coding: { code: "769407000" } });
          expect(graph?.connectorSpans).toContainEqual(expect.objectContaining({
            coordination, actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
          }));
          expect(calculateTotalUnits({ dosage: wire, from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z",
            durationValue: 2, durationUnit: "d", timeZone: "UTC" }).totalUnits).toBe(2);
        }
      }
    }
  });

  it("keeps a guarded rinse separate from a prohibited one", () => {
    const guarded = parseSig("Shampoo, then rinse only if irritated.");
    for (const input of views(guarded)) {
      const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax?.instructionGraph;
      expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 1 }));
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Shampoo; then rinse only if irritated.");
    }
    for (const input of views(parseSig("Shampoo, then do not rinse."))) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Shampoo. Do not rinse.");
    }
  });

  it("keeps a temporal activity with the primary method", () => {
    for (const input of views(parseSig("Shampoo before rinsing."))) {
      const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax?.instructionGraph;
      expect(graph?.actions).toHaveLength(1);
      expect(graph?.actions[0].args[0]).toMatchObject({ role: "activity", relation: "before" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Shampoo before rinsing.");
    }
  });
});
