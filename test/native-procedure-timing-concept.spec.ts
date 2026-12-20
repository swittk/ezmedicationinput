import { expect, it } from "vitest";
import { AdviceArgumentRole, EventTiming, getMedicationInstructionAction, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function views(text: string, options?: Parameters<typeof parseSig>[1]) {
  const p = parseSig(text, options);
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]
    .map(wire => importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(s => s.administrations));
}

it.each([
  ["Wash the face at noon", "face", "NOON"], ["Wash the hands at bedtime", "hands", "HS"],
  ["Wash the face in the morning", "face", "MORN"], ["Wash the face in the evening", "face", "EVE"]
])("keeps the procedure, recipient and declared daypart together: %s", (text, site, timing) => {
  for (const rows of views(text)) {
    expect(rows).toHaveLength(1);
    expect(rows[0].method?.text).toBe("Wash");
    expect(rows[0].amounts?.length ?? 0).toBe(0);
    expect(rows[0].schedule?.recurrence?.anchors).toEqual([timing]);
    const graph = rows[0].syntax?.instructionGraph;
    expect(graph?.opaqueSpans?.length ?? 0).toBe(0);
    expect(graph?.actions?.map(action => [action.predicate.lemma, action.args.find(a => a.role === AdviceArgumentRole.Site)?.normalized])).toEqual([["wash", site]]);
  }
});

it("respects each provider's declared event even when two names share an external code", () => {
  const concept = { role: AdviceArgumentRole.Time, code: "WARD_MEETING", coding: { system: "urn:ward:event", code: "meeting" } };
  const options = {
    instructionActionMap: { zindle: { ...getMedicationInstructionAction("wash")!, code: "clinic-zindle",
      display: "Zindle", aliases: ["zindle"], i18n: { en: "zindle" } } },
    instructionConceptMap: {
      bell: { ...concept, display: "Morning meeting", eventTiming: EventTiming.Noon },
      restbell: { ...concept, display: "End meeting", eventTiming: EventTiming["Before Sleep"] }
    }
  };
  for (const rows of views("Zindle the face at bell. Wash the hands at restbell.", options)) {
    expect(rows.map(r => [r.method?.text, r.schedule?.recurrence?.anchors])).toEqual([["Zindle", ["NOON"]], ["Wash", ["HS"]]]);
    expect(rows.map(r => r.syntax?.instructionGraph?.actions?.[0].args.find(a => a.role === AdviceArgumentRole.Site)?.normalized)).toEqual(["face", "hands"]);
  }
});

it("uses the provider's timing, not the stock meaning of its spelling or external code", () => {
  for (const rows of views("Wash the face at noon", { instructionConceptMap: { noon: {
    role: AdviceArgumentRole.Time, display: "Local rest point", code: "noon",
    coding: { system: "http://snomed.info/sct", code: "71997007" }, eventTiming: EventTiming["Before Sleep"]
  } } })) {
    expect(rows.map(r => [r.method?.text, r.schedule?.recurrence?.anchors])).toEqual([["Wash", ["HS"]]]);
  }
});

it("keeps an exact clock and separately timed undosed action independent of a measured dose", () => {
  for (const rows of views("Take 1 tablet at 22:00. Wash the face at noon.")) {
    expect(rows.map(r => [r.method?.text, r.amounts?.[0].quantity.value ?? null,
      r.schedule?.recurrence?.clocks ?? [], r.schedule?.recurrence?.anchors ?? []]))
      .toEqual([["Take", 1, ["22:00:00"], []], ["Wash", null, [], ["NOON"]]]);
  }
});
