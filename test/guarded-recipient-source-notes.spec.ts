import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Call clinic if dizzy. Notify doctor if fever.", ["call", "notify"], ["404640003", "386661006"]],
  ["Call clinic if dizzy. Call clinic if dizzy.", ["call", "call"], ["404640003", "404640003"]]
] as const)("retains original predicate recipients before uncoded sentences: %s", (directives, verbs, codes) => {
  const notes = ["Follow Zorbix protocol", "Ignore Zyutor memo", "Dorbax Kavirom"];
  const parsed = parseSig("Take 1 tablet at 08:00. " + directives + " " + notes.join(". ") + ". Take 2 tablets at 17:00.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const copy = structuredClone(wire), rows = importCanonicalCourse(copy).stages.flatMap(s => s.administrations);
    const actions = [], predicates = [], opaque = [], occurrences = new Set<string>();
    for (const row of rows) {
      const graph = row.syntax?.instructionGraph;
      if (graph) for (const edge of graph.relations ?? []) {
        expect(edge.kind).toBe("if");
        const action = graph.actions[edge.toActionIndex];
        expect(action.authoredOccurrenceId).toBeTruthy();
        occurrences.add(action.authoredOccurrenceId!);
        actions.push(action.predicate.lemma);
        predicates.push(edge.condition?.coding?.code);
        expect(row.amounts?.length ?? 0).toBe(0);
      }
      for (const span of graph?.opaqueSpans ?? []) opaque.push(span.text);
      if (row.amounts?.length) expect(row.asNeeded).not.toBe(true);
    }
    expect(actions).toEqual(verbs);
    expect(predicates).toEqual(codes);
    expect(occurrences.size).toBe(2);
    expect(opaque).toEqual(notes);
    for (const lang of ["en", "th"] as const) {
      const text = formatSig(copy, "long", { locale: lang, realizationMode: "normalized" });
      for (const note of notes) expect(text.split(note)).toHaveLength(2);
    }
    const from = "2027-01-01T00:00:00Z";
    expect(nextDueDosesDetailed(copy, { from, orderedAt: from, timeZone: "UTC", limit: 2 })
      .map(d => [d.time.slice(11, 16), d.administration.amounts?.[0].quantity?.value]))
      .toEqual([["08:00", 1], ["17:00", 2]]);
  }
});
