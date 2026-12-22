import { expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";
import type { ParseOptions } from "../src/types";

const start = "2026-10-22T08:00:00+07:00";
const query = { orderedAt: start, from: start, timeZone: "Asia/Bangkok", durationValue: 3, durationUnit: "d" as const, limit: 6 };
function persisted(text: string, options?: ParseOptions) {
  const result = parseSig(text, options);
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhirNext)]
    .map(x => JSON.parse(JSON.stringify(x)) as typeof x);
}

it.each([
  ["Infuse 120 mL over 3 hours, repeat three times daily", 120, 3, 1080, 3],
  ["กิน 2 เม็ด, ทำซ้ำวันละ 3 ครั้ง", 2, 3, 18, undefined],
  ["Take 2 capsules, repeat every day", 2, 1, 6, undefined]
] as const)("the unanchored amount and bare Repeat have one actual cadence in %s", (text, value, frequency, units, hours) => {
  for (const wire of persisted(text)) {
    const [stage] = importCanonicalCourse(wire).stages;
    expect(stage.administrations).toHaveLength(1);
    const recurrence = stage.administrations[0].schedule?.recurrence;
    expect(recurrence?.frequency ?? 1).toBe(frequency);
    expect(recurrence?.occurrenceDuration).toBe(hours);
    expect(nextDueDosesDetailed(wire, query).map(d => d.administration.amounts?.[0]?.quantity?.value))
      .toEqual([value, value, value, value, value, value]);
    expect(calculateTotalUnits({ ...query, dosage: wire }).totalUnits).toBe(units);
  }
});

it.each([true, false])("respects the registered Repeat's support for inherited medication: %s", allowed => {
  const options: ParseOptions = { instructionActionMap: { retake: { code: "retry", display: "Retake", semanticClass: "repeat",
    procedural: true, realizer: "relation-duration", ...(allowed ? {} : { acceptsAmount: false, definesDose: false }) } } };
  for (const wire of persisted("Take 2 tablets, retake twice daily", options)) {
    const due = nextDueDosesDetailed(wire, query);
    if (allowed) {
      expect(due.map(d => d.administration.amounts?.[0]?.quantity?.value)).toEqual([2, 2, 2, 2, 2, 2]);
      expect(calculateTotalUnits({ ...query, dosage: wire }).totalUnits).toBe(12);
    } else {
      expect(due).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage: wire })).toThrowError(expect.objectContaining({code: "timing-required"}));
    }
  }
});

it("never collapses a Repeat with its own separately written quantity into the first amount", () => {
  for (const wire of persisted("Give 500 mL over 2 hours, repeat 100 mL twice daily")) {
    const amounts = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations.map(a => a.amounts?.[0]?.quantity?.value));
    expect(amounts).toEqual([500, 100]);
  }
});

it("does not turn the signed second directive into an administered twice-daily dose", () => {
  for (const wire of persisted("Take 2 tablets, do not repeat twice daily")) {
    expect(nextDueDosesDetailed(wire, query)).toEqual([]);
  }
});
