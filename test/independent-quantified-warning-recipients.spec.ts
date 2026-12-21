import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, importCanonicalCourse,
  parseSig, toFhirR5Dosages } from "../src";

const english = "If pulse < 60, do not take 1 tablet at bedtime and if SBP > 160, take 2 tablets at bedtime";
const thai = "ถ้าชีพจร < 60, ห้ามกิน 1 เม็ดก่อนนอน และถ้า SBP > 160, กิน 1 เม็ดเวลา 22:00";

function administrations(course: ReturnType<typeof importCanonicalCourse>) {
  const rows: typeof course.stages[number]["administrations"] = [];
  for (const stage of course.stages) rows.push(...stage.administrations);
  return rows;
}

it.each([[english, thai, 2, 1], [thai, english, 1, 2]] as const)(
  "keeps both local comparisons and dose recipients across a sentence after %s", (first, second, a, b) => {
    const source = first + ". " + second;
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const wire of [parsed.meta.canonical.course, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
      const fresh = JSON.parse(JSON.stringify(wire));
      const rows = administrations(importCanonicalCourse(fresh));
      expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([a, b]);
      for (const row of rows) {
        expect(row.predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "gt", value: 160 });
        const graph = row.syntax?.instructionGraph;
        expect(graph?.actions).toMatchObject([{ polarity: "negate", predicate: { lemma: "take" } }, { predicate: { lemma: "take" } }]);
        expect(graph?.relations).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "if", toActionIndex: 0 })]));
        expect(graph?.connectorSpans).toMatchObject([{ actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 } }]);
      }
      const clock = rows[a === 1 ? 0 : 1];
      expect(clock.conditionTarget).toMatchObject({ dose: { value: 1, unit: "tab" }, when: ["HS"], allocationUnresolved: true });
      const disjoint = rows[a === 2 ? 0 : 1];
      expect(disjoint.conditionAllocationUnresolved).toBeFalsy();
      for (const [pulse, sbp, bedtime, total] of [[59, 161, "22:00", 2], [60, 161, "22:00", 3],
        [59, 161, "23:00", 3], [59, 160, "22:00", 0]] as const) {
        expect(calculateTotalUnits({ dosage: fresh, orderedAt: "2027-01-04T00:00:00Z",
          from: "2027-01-04T00:00:00Z", timeZone: "UTC", eventClock: { HS: bedtime }, durationValue: 1,
          durationUnit: FhirPeriodUnit.Day, evaluateCondition: predicate => evaluateMedicationCondition(predicate, { pulse, ชีพจร: pulse, sbp }) }).totalUnits).toBe(total);
      }
    }
  });

it.each(["If pulse < 60, do not take 1 tablet at bedtime", "ถ้าชีพจร < 60, ห้ามกิน 1 เม็ดก่อนนอน"])(
  "does not turn the measured warning into a positive order: %s", source => {
    const result = parseSig(source);
    expect(result.meta.leftoverText).toBeFalsy();
    for (const input of [result.meta.canonical.course, toFhirR5Dosages(result.fhir, result.course), result.fhirNext]) {
      const rows = administrations(importCanonicalCourse(JSON.parse(JSON.stringify(input))));
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.length ?? 0).toBe(0);
      expect(rows[0].syntax?.instructionGraph?.actions).toMatchObject([{ polarity: "negate", predicate: { lemma: "take" },
        args: expect.arrayContaining([expect.objectContaining({ role: "time", normalized: "HS" }),
          expect.objectContaining({ role: "amount", quantity: { value: 1, unit: "tab" } })]) }]);
    }
  });
