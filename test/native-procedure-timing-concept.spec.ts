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

const dayparts = { instructionConceptMap: {
  wardbell: { role: AdviceArgumentRole.Time, display: "Clinic bell", code: "ward-A", eventTiming: EventTiming.Noon },
  restbell: { role: AdviceArgumentRole.Time, display: "Rest bell", code: "ward-B", eventTiming: EventTiming["Before Sleep"] }
} };

it.each([
  ["Wash the face at wardbell or at restbell", "Wash"],
  ["Zindle the face at wardbell or at restbell", "Zindle"]
])("retains the complete Action on both real Event alternatives: %s", (text, method) => {
  const options = { ...dayparts, instructionActionMap: { zindle: { ...getMedicationInstructionAction("wash")!,
    code: "zindle-redundancy", display: "Zindle", aliases: ["zindle"], i18n: { en: "zindle" } } } };
  for (const rows of views(text, options)) {
    expect(rows.map(row => [row.method?.text, row.schedule?.recurrence?.anchors,
      row.syntax?.instructionGraph?.actions?.[0]?.args.find(a => a.role === AdviceArgumentRole.Site)?.normalized]))
      .toEqual([[method, ["NOON"], "face"], [method, ["HS"], "face"]]);
    expect(rows[0].choice?.groupId).toBeTruthy();
    expect(rows[1].choice?.groupId).toBe(rows[0].choice?.groupId);
    expect(rows[1].choice?.branchId).not.toBe(rows[0].choice?.branchId);
  }
});

it.each([
  ["Wash the hands at wardbell and at restbell", "NOON", "HS"],
  ["Wash the hands in the morning and at noon", "MORN", "NOON"]
])("conjoins timings on one original Site-bearing Action: %s", (text, first, second) => {
  for (const rows of views(text, dayparts)) {
    expect(rows).toHaveLength(1);
    expect(rows[0].method?.text).toBe("Wash");
    expect(rows[0].schedule?.recurrence?.anchors).toEqual([first, second]);
    expect(rows[0].choice).toBeUndefined();
    expect(rows[0].syntax?.instructionGraph?.actions?.[0]?.args.find(a => a.role === AdviceArgumentRole.Site)?.normalized).toBe("hands");
  }
});

it("retains the measured eye treatment on both registered Event alternatives", () => {
  for (const rows of views("Apply 2 drops to left eye at wardbell or at restbell", dayparts)) {
    expect(rows.map(row => [row.method?.text, row.amounts?.[0].quantity.value,
      row.target?.text?.toLowerCase(), row.schedule?.recurrence?.anchors]))
      .toEqual([["Apply", 2, "left eye", ["NOON"]], ["Apply", 2, "left eye", ["HS"]]]);
    expect(rows[0].choice?.groupId).toBeTruthy();
    expect(rows[0].choice?.groupId).toBe(rows[1].choice?.groupId);
    expect(rows[0].choice?.branchId).not.toBe(rows[1].choice?.branchId);
  }
});

it.each([
  ["Wash the face at wardbell or at 22:00", "NOON", "22:00:00"],
  ["Wash the face at noon or at 22:00", "NOON", "22:00:00"],
  ["Wash the face at 22:00 or at wardbell", "22:00:00", "NOON"]
])("keeps either temporal daughter and the same undosed recipient: %s", (text, first, second) => {
  for (const rows of views(text, dayparts)) {
    expect(rows.map(row => [row.method?.text, row.target?.text, row.amounts?.length ?? 0,
      ...(row.schedule?.recurrence?.anchors ?? []), ...(row.schedule?.recurrence?.clocks ?? [])]))
      .toEqual([["Wash", "face", 0, first], ["Wash", "face", 0, second]]);
    expect(rows[0].choice?.groupId).toBeTruthy();
    expect(rows[1].choice?.groupId).toBe(rows[0].choice?.groupId);
    expect(rows[1].choice?.branchId).not.toBe(rows[0].choice?.branchId);
  }
});

it.each([
  "Wash the face at wardbell or at 22:00. Take 3 capsules daily",
  "Take 3 capsules daily. Wash the face at wardbell or at 22:00"
])("keeps the separate measured dose outside either procedural time: %s", text => {
  for (const rows of views(text, dayparts)) {
    expect(rows).toHaveLength(3);
    const care = rows.filter(row => row.method?.text === "Wash"), dose = rows.find(row => row.method?.text === "Take");
    expect(care.map(row => [row.target?.text, row.amounts?.length ?? 0,
      ...(row.schedule?.recurrence?.anchors ?? []), ...(row.schedule?.recurrence?.clocks ?? [])]))
      .toEqual([["face", 0, "NOON"], ["face", 0, "22:00:00"]]);
    expect(care[0].choice?.groupId).toBeTruthy();
    expect(care[1].choice?.groupId).toBe(care[0].choice?.groupId);
    expect(dose?.amounts?.[0].quantity.value).toBe(3);
    expect(dose?.choice).toBeUndefined();
    expect(dose?.schedule?.recurrence?.anchors?.length ?? 0).toBe(0);
    expect(dose?.schedule?.recurrence?.clocks?.length ?? 0).toBe(0);
  }
});
