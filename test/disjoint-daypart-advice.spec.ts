import { expect, it } from "vitest";
import {
  calculateTotalUnits, evaluateMedicationCondition, EventTiming, FhirPeriodUnit,
  formatSig, importCanonicalCourse, nextDueDoses, parseSig
} from "../src";

it("retains the evening hold and inverse call without allocating the morning tablets to either", () => {
  const source = "Take 2 tablets in the morning. If pulse < 60, skip the evening dose; otherwise call the doctor";
  const parsed = parseSig(source), saved = JSON.stringify(parsed);
  const cutoff = { kind: "measurement", name: "pulse", operation: "lt", value: 60 };
  const target = parsed.meta.canonical.clauses[0].clinicalAdjuncts?.conditionTarget;
  expect(target?.when).toContain(EventTiming.Evening);
  expect(target?.condition).toMatchObject({ kind: "not", condition: cutoff });
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const before = JSON.stringify(input);
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    const [morning] = members;
    expect(morning.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(morning.schedule?.recurrence?.anchors).toEqual([EventTiming.Morning]);
    expect(morning.predicate).toBeUndefined();
    expect(morning.conditionAllocationUnresolved).not.toBe(true);
    const graph = morning.syntax!.instructionGraph!;
    expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["withhold-administration", "call"]);
    expect(graph.actions[0].args[0].text).toBe("the evening dose");
    expect(graph.actions[1].args[0].text).toBe("the doctor");
    const condition = { measurement: cutoff };
    expect(graph.relations).toMatchObject([
      { kind: "if", toActionIndex: 0, condition, targetBindingComplete: true },
      { kind: "unless", toActionIndex: 1, condition, alternativeCue: true }
    ]);
    expect(graph.relations![1].condition?.span).toEqual(graph.relations![0].condition?.span);
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(en).toContain("If pulse < 60, withhold the evening dose; otherwise, call the doctor.");
    expect(en.match(/pulse < 60/gu)).toHaveLength(1);
    expect(th).toContain("ถ้าชีพจร < 60 ให้งดการให้ยามื้อเย็น");
    expect(th).toContain("เว้นแต่ชีพจร < 60 ให้โทรติดต่อแพทย์");
    for (const pulse of [50, 80]) {
      let evaluations = 0;
      const options = {
        orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC",
        limit: 2, eventClock: { MORN: "08:00", EVE: "20:00", HS: "22:00" },
        evaluateCondition(condition: Parameters<typeof evaluateMedicationCondition>[0]) {
          evaluations++;
          return evaluateMedicationCondition(condition, { pulse });
        }
      };
      expect(nextDueDoses(input, options)).toEqual(["2026-12-01T08:00:00+00:00", "2026-12-02T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 4, unit: "tab" });
      expect(evaluations).toBe(0);
    }
    expect(JSON.stringify(input)).toBe(before);
  }
  expect(JSON.stringify(parsed)).toBe(saved);
});
