import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

function views(source: string, locale: "en" | "th" = "en") {
  const parsed = parseSig(source, { locale });
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext].map(value =>
    importCanonicalCourse(JSON.parse(JSON.stringify(value))).stages);
}

const pair = "If dizzy, do not crush, do not chew.";
const daily = "Take 1 tablet daily. ";
const thai = "ถ้าเวียนหัว ห้ามบด, ห้ามเคี้ยว.";

it.each([
  [pair, "en", 1],
  [daily + pair, "en", 1],
  ["Take 1 tablet every morning and 2 tablets at bedtime. " + pair, "en", 2],
  [thai, "th", 1],
  ["กิน 1 เม็ดวันละครั้ง. " + thai, "th", 1]
] as const)("coordinates both overt prohibitions in each selected program for %s", (source, locale, count) => {
  for (const stages of views(source, locale)) {
    const members = stages[0].administrations;
    expect(members).toHaveLength(count);
    for (const member of members) {
      const graph = member.syntax!.instructionGraph!;
      expect(graph.actions.map(frame => frame.predicate.lemma)).toEqual(["crush", "chew"]);
      expect(graph.actions.map(frame => frame.polarity)).toEqual(["negate", "negate"]);
      expect(graph.relations?.map(edge => [edge.kind, edge.toActionIndex])).toEqual([["if", 0], ["if", 1]]);
      expect(graph.relations![0].condition).toEqual(graph.relations![1].condition);
    }
  }
});

it.each([". ", "; "])("closes the IF at a separate program boundary %s", separator => {
  for (const stages of views(daily + "If dizzy, do not crush" + separator + "do not chew.")) {
    const graph = stages[0].administrations[0].syntax!.instructionGraph!;
    expect(graph.actions).toHaveLength(2);
    expect(graph.relations?.filter(edge => edge.kind === "if").map(edge => edge.toActionIndex)).toEqual([0]);
  }
});

it("retains the independent predicate on the second prohibition", () => {
  for (const stages of views(daily + "If dizzy, do not crush, do not chew if tired.")) {
    const graph = stages[0].administrations[0].syntax!.instructionGraph!;
    const guards = graph.relations!.filter(edge => edge.kind === "if");
    expect(guards.map(edge => edge.toActionIndex)).toEqual([0, 1]);
    expect(guards[0].condition).not.toEqual(guards[1].condition);
  }
});

function checkMeasuredSuccessor(count: number) {
  const words = Array.from({ length: count }, (_, i) => i % 2 ? "chew" : "crush");
  const source = "If dizzy, " + words.map(word => "do not " + word).join(", ") + ", then take 1 capsule at bedtime.";
  const original = parseSig(source);
  const patients = [{ dizzy: true }, { dizzy: false }];
  const options = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z",
    timeZone: "UTC", eventClock: { HS: "22:00" } };
  const parses = [original, ...(["en", "th"] as const).map(locale =>
    parseSig(formatSig(original.meta.canonical.course!, "long", { locale, realizationMode: "normalized" }), { locale }))];
  for (const parsed of parses) {
    for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const wire = JSON.parse(JSON.stringify(value));
      const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
      expect(rows.flatMap(row => (row.amounts ?? []).map(amount => amount.quantity)))
        .toEqual([expect.objectContaining({ value: 1, unit: "cap" })]);
      const graphs = rows.flatMap(row => row.syntax?.instructionGraph ?? []);
      expect(graphs.flatMap(graph => graph.actions.map(frame => [frame.predicate.lemma, frame.polarity])))
        .toEqual(words.map(word => [word, "negate"]));
      const guardedActions = graphs.flatMap(graph => (graph.relations ?? []).filter(r => r.kind === "if")
        .map(edge => [edge.condition?.coding?.code, edge.toActionIndex]));
      expect(guardedActions).toEqual(words.map((_, i) => ["404640003", i]));
      for (const state of patients) {
        const evalOptions = { ...options, evaluateCondition: (predicate: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(predicate, state) };
        expect(nextDueDoses(wire, { ...evalOptions, limit: 2 })).toEqual(
          ["2027-01-04T22:00:00+00:00", "2027-01-05T22:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: wire, ...evalOptions, durationValue: 7, durationUnit: "d" }).totalUnits).toBe(7);
      }
    }
  }
}

it("keeps the later measured administration and its phase", () => checkMeasuredSuccessor(2));
it("retains every original guarded member before the independent measured successor", () => checkMeasuredSuccessor(16));

it("keeps a scheduled dose before an undelimited Thai warning", () => {
  for (const stages of views("กิน 1 เม็ดวันละครั้ง " + thai, "th")) {
    const member = stages[0].administrations[0];
    expect(member.asNeeded).toBeFalsy();
    expect(member.amounts?.[0].quantity?.value).toBe(1);
    expect(member.syntax!.instructionGraph!.actions.map(a => a.predicate.lemma)).toEqual(["crush", "chew"]);
  }
});

it.each([
  ["If dizzy, do not crush or chew.", "en", false],
  ["If dizzy, do not crush or chew for 30 minutes.", "en", true],
  ["ถ้าเวียนหัว ห้ามบดหรือเคี้ยว.", "th", false]
] as const)("keeps both negative alternatives under the original predicate: %s", (source, locale, duration) => {
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const stages = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages;
    const members = stages.flatMap(stage => stage.administrations);
    const graph = members[0].syntax!.instructionGraph!;
    expect(members.every(member => !member.amounts?.length)).toBe(true);
    expect(graph.actions.map(frame => [frame.predicate.lemma, frame.polarity])).toEqual([
      ["crush", "negate"], ["chew", "negate"]
    ]);
    const guards = graph.relations!.filter(edge => edge.kind === "if");
    expect(guards).toHaveLength(2);
    const crushGuard = guards.find(edge => edge.toActionIndex === 0);
    const chewGuard = guards.find(edge => edge.toActionIndex === 1);
    expect(crushGuard?.condition?.coding?.code).toBe("404640003");
    expect(chewGuard?.condition).toEqual(crushGuard?.condition);
    if (duration) expect(graph.actions[1].args).toContainEqual(
      expect.objectContaining({ role: "duration", quantity: { value: 30, unit: "min" } })
    );
  }
});
