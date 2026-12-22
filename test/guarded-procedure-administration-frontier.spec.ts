import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

it("keeps each guarded procedure and separate measured alternative across an authored period", () => {
  const input = "If irritated, clean skin before rinse with water or if dizzy, take 2 tablets. " +
    "If nauseated, take 3 tablets or if irritated, clean skin before rinse with water.";
  const parsed = parseSig(input, { locale: "en" });
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(view)));
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity.value)).toEqual([2, 3]);
    expect(rows.map(row => row.asNeeded)).toEqual([true, true]);
    for (let i = 0; i < rows.length; i++) {
      const syntax = rows[i].syntax!, graph = syntax.instructionGraph!;
      const advice = i, dose = 1 - i;
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(i === 0 ? ["clean", "take"] : ["take", "clean"]);
      expect(graph.actions[advice].args).toContainEqual(expect.objectContaining({
        role: "activity", relation: "before", text: "rinse with water"
      }));
      expect(graph.primaryOwnership).toMatchObject({ administrationActionIndex: dose, dose: { actionIndex: dose } });
      expect(graph.connectorSpans).toContainEqual(expect.objectContaining({
        coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
      }));
      expect(graph.relations).toMatchObject([{
        kind: "if", toActionIndex: advice, condition: { text: "irritated", coding: { code: "257553007" } }
      }]);
      expect(syntax.prn?.reason?.text).toBe(i === 0 ? "dizziness" : "nauseated");
    }
    expect(nextDueDoses(view, {
      orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 3
    })).toEqual([]);
  }
});
