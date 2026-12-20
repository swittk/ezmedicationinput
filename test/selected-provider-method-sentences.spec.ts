import { expect, it } from "vitest";
import { AdviceArgumentRole, EventTiming, getMedicationInstructionAction, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";
const options = { instructionConceptMap: {
  earlyBell: { code: "clinic-A", display: "First shift", role: AdviceArgumentRole.Time, eventTiming: EventTiming.Noon },
  lateBell: { code: "clinic-B", display: "Second shift", role: AdviceArgumentRole.Time, eventTiming: EventTiming["Before Sleep"] }
}, instructionActionMap: { zindle: { ...getMedicationInstructionAction("wash")!, code: "zindle",
  aliases: ["zindle"], display: "Zindle" } } };
function views(text: string) {
  const p = parseSig(text, options);
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]
    .map(wire => importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(s => s.administrations));
}
it.each(["Wash", "Zindle"])("retains an undosed %s with its registered recipient time", method => {
  for (const rows of views(method + " at earlyBell"))
    expect(rows.map(r => [r.method?.text, r.amounts?.length ?? 0, r.schedule?.recurrence?.anchors,
      r.syntax?.instructionGraph?.actions?.[0]?.args.find(a => a.role === AdviceArgumentRole.Time)?.conceptId]))
      .toEqual([[method, 0, ["NOON"], "clinic-A"]]);
});
it.each([false, true])("keeps the amount and each clock on its own action across hard sentences (reverse=%s)", reverse => {
  const sentences = ["Wash at earlyBell", "Take 1 tablet at lateBell"];
  const expected = [["Wash", 0, ["NOON"]], ["Take", 1, ["HS"]]];
  if (reverse) { sentences.reverse(); expected.reverse(); }
  for (const rows of views(sentences.join(". ")))
    expect(rows.map(r => [r.method?.text, r.amounts?.[0]?.quantity.value ?? 0, r.schedule?.recurrence?.anchors])).toEqual(expected);
});
it("keeps the actual alternatives without assigning an amount", () => {
  for (const rows of views("Wash at earlyBell or at lateBell")) {
    expect(rows.map(r => [r.method?.text, r.amounts?.length ?? 0, r.schedule?.recurrence?.anchors]))
      .toEqual([["Wash", 0, ["NOON"]], ["Wash", 0, ["HS"]]]);
    expect(rows[0].choice?.groupId).toBeTruthy();
    expect(rows[0].choice?.groupId).toBe(rows[1].choice?.groupId);
    expect(rows[0].choice?.branchId).not.toBe(rows[1].choice?.branchId);
  }
});
it("does not invent a dose or taking schedule for an independently selected care procedure", () => {
  for (const rows of views("Rinse at earlyBell and at lateBell")) {
    expect(rows.flatMap(r => r.amounts ?? [])).toEqual([]);
    expect(rows.flatMap(r => r.schedule?.recurrence?.anchors ?? [])).toEqual([]);
    const actions = rows.flatMap(r => r.syntax?.instructionGraph?.actions ?? []);
    expect(actions.map(a => [a.predicate.lemma, a.args.map(v => v.conceptId)])).toEqual([["rinse", ["clinic-A","clinic-B"]]]);
  }
});
it("does not change an unrelated ordinary instruction when registering custom words", () => {
  for (const text of ["Wash the hands after dinner", "Take 1 tablet after breakfast"]) {
    const ordinary = parseSig(text), extended = parseSig(text, options);
    expect(extended.meta.canonical.course).toEqual(ordinary.meta.canonical.course);
    expect(extended.fhir).toEqual(ordinary.fhir);
    expect(extended.fhirNext).toEqual(ordinary.fhirNext);
  }
});
