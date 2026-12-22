import { expect } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../../src";

type Parsed = ReturnType<typeof parseSig>;
type StopView = NonNullable<Parsed["meta"]["canonical"]["course"]> | Parsed["fhir"] | Parsed["fhirNext"];
type Symptom = "rash" | "dizziness-or-fever";

export function expectLocalGuardedStop(input: StopView, symptom: Symptom, explicitThen = false) {
  const course = importCanonicalCourse(input);
  const members = course.stages.flatMap(stage => stage.administrations);
  const measured = members.filter(m => m.amounts?.some(amount => amount.quantity?.value !== undefined));
  expect(measured).toHaveLength(1);
  const owner = measured[0];
  expect(owner).toMatchObject({
    amounts: [{ quantity: { value: 1, unit: "tab" } }],
    route: { coding: expect.arrayContaining([expect.objectContaining({ code: "26643006" })]) },
    schedule: { recurrence: symptom === "rash" ?
      { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } : { anchors: ["MORN"] } },
  });
  expect(members.every(m => !m.predicate && !m.asNeeded && !m.choice)).toBe(true);
  const stops = members.flatMap(m => {
    const graph = m.syntax?.instructionGraph;
    return graph?.actions.flatMap((action, index) => action.predicate.lemma === "stop" ? [{ graph, index }] : []) ?? [];
  });
  expect(stops).toHaveLength(1);
  const { graph, index } = stops[0];
  const guarded = graph.relations?.filter(r => r.kind === "if" && !r.administrationTarget);
  expect(guarded).toHaveLength(1);
  expect(guarded?.[0].toActionIndex).toBe(index);
  const condition = guarded?.[0].condition;
  if (symptom === "rash") expect(condition).toMatchObject({ coding: { code: "271807003" } });
  else {
    expect(condition).toMatchObject({
      operator: "any", operands: [{ coding: { code: "404640003" } }, { coding: { code: "386661006" } }],
    });
    expect(condition && "operands" in condition && condition.operands).toHaveLength(2);
  }
  if (explicitThen) expect(graph.relations?.some(r => r.kind === "then" && !r.implicit && r.toActionIndex === index)).toBe(true);
}

export function expectLocalGuardedStopRoundtrip(parsed: Parsed, symptom: Symptom, explicitThen = false) {
  function forms(p: Parsed): StopView[] {
    return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)].map(v => structuredClone(v));
  }
  function verify(input: StopView) {
    expectLocalGuardedStop(input, symptom, explicitThen);
    const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
    for (const state of [false, true]) {
      const options = { ...query, evaluateCondition: () => state };
      expect(nextDueDosesDetailed(input, options).map(visit =>
        [visit.time.slice(0, 10), visit.administration.amounts?.[0].quantity?.value, visit.asNeeded]))
        .toEqual([["2027-01-04", 1, false], ["2027-01-05", 1, false]]);
      expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
    }
  }

  expect(parsed.meta.leftoverText).toBeUndefined();
  const checked = new Set<string>();
  for (const input of forms(parsed)) {
    verify(input);
    for (const locale of ["en", "th"] as const) {
      const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
      // Both period and inline separation can express the same local guard.
      expect(text).toMatch(locale === "en" ? /\bstop\b/i : /หยุด/);
      if (symptom === "rash") expect(text).toMatch(locale === "en" ? /rash|skin eruption/i : /ผื่น/);
      else {
        expect(text).toMatch(locale === "en" ? /dizz/i : /เวียนศีรษะ/);
        expect(text).toMatch(locale === "en" ? /fever/i : /ไข้/);
      }
      const key = locale + ":" + text;
      if (checked.has(key)) continue;
      checked.add(key);
      const cold = parseSig(text, { locale });
      expect(cold.meta.leftoverText).toBeUndefined();
      for (const wire of forms(cold)) verify(wire);
    }
  }
}
