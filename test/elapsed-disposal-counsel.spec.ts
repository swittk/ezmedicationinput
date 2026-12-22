import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages,
} from "../src";

const from = "2027-01-01T00:00:00Z";
const clock = { from, orderedAt: from, timeZone: "UTC", limit: 2 };
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

describe("source-owned elapsed disposal counseling", () => {
  it.each([
    ["Take 1 tablet daily; rinse for 30 seconds then spit.", "rinse", 30, "s"],
    ["กิน 1 เม็ดวันละครั้ง; บ้วนปาก 1 นาที แล้วบ้วนทิ้ง", "rinse_mouth", 1, "min"],
  ])("preserves the standing tablet supply and elapsed disposal in %s", (input, procedure, value, unit) => {
    const parsed = parseSig(input);
    const course = parsed.meta.canonical.course!;
    for (const wire of [course, copy(toFhirR5Dosages(parsed.fhir, parsed.course)), copy(parsed.fhirNext)]) {
      const members = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.amounts?.map(amount => amount.quantity.value)).toEqual([1]);
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(member.anchoredLength).toBeUndefined();
      const graph = member.syntax?.instructionGraph!;
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual([procedure, "spit"]);
      const duration = graph.actions[0].args[0];
      expect(duration).toMatchObject({ role: "duration", quantity: { value, unit } });
      expect(input.slice(duration.span!.start, duration.span!.end)).toBe(duration.text);
      expect(graph.relations).toEqual(expect.arrayContaining([
        expect.objectContaining({ kind: "then", fromActionIndex: 0, toActionIndex: 1 }),
      ]));
      expect(nextDueDosesDetailed(wire, clock).map(dose => [dose.time, dose.administration.amounts?.[0]?.quantity.value]))
        .toEqual([["2027-01-01T09:00:00+00:00", 1], ["2027-01-02T09:00:00+00:00", 1]]);
      expect(calculateTotalUnits({ ...clock, dosage: wire, durationValue: 2, durationUnit: FhirPeriodUnit.Day }).totalUnits)
        .toBe(2);
    }
  });
});
