import { describe, expect, it } from "vitest";
import { calculateTotalUnits, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const first = "1 tab PO at 08:00 and 20:00 x7d";
const second = "2 tabs PO at 10:00 and 14:00 x3d";
const start = "2026-11-02T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 80 };
const day = 86400000;
const expectedTimes = (gap: number) => [
  ...Array.from({ length: 7 }, (_, i) => [i, 8, 20]),
  ...Array.from({ length: 3 }, (_, i) => [7 + gap + i, 10, 14])
].flatMap(([d, ...hours]) => hours.map(h => new Date(Date.parse(start) + d * day + h * 3600000).toISOString()));

describe("independent finite amounts separated by an explicitly sequenced directive", () => {
  it.each([
    { middle: "hold your breath for 7 seconds", gap: 0, unit: "s", negative: false },
    { middle: "do not hold for 7 days", gap: 0, unit: "d", negative: true },
    { middle: "HOLD x1wk", gap: 7, unit: undefined, negative: false }
  ])("keeps both authored amounts, clocks and durations around $middle", ({ middle, gap, unit, negative }) => {
    const parsed = parseSig(first + ", then " + middle + ", then " + second);
    expect(parsed.meta.leftoverText).toBeUndefined();
    const clauses = parsed.meta.canonical!.clauses;
    expect(clauses.map(c => [c.dose?.value, c.schedule?.duration, c.schedule?.timeOfDay])).toEqual([
      [1, 7, ["08:00:00", "20:00:00"]], [2, 3, ["10:00:00", "14:00:00"]]
    ]);
    if (unit) {
      expect(clauses.some(c => c.clinicalAdjuncts?.treatmentPause)).toBe(false);
      const holds = clauses.flatMap(c => c.instructionGraph?.actions ?? []).filter(a => a.predicate.lemma === "hold");
      expect(holds).toHaveLength(1);
      expect(holds[0].polarity === "negate").toBe(negative);
      expect(holds[0].args.find(arg => arg.role === "duration")?.quantity).toMatchObject({ value: 7, unit });
    } else expect(clauses[0].clinicalAdjuncts?.treatmentPause?.durationDays).toBe(gap);
    const freshR6 = JSON.parse(JSON.stringify(parsed.fhirNext));
    for (const dosage of [parsed.meta.canonical!.course!, JSON.parse(JSON.stringify(parsed.fhir)), freshR6,
        toFhirR5Dosages(freshR6)]) {
      const due = nextDueDoses(dosage, query).map(date => new Date(date).toISOString());
      expect(due).toEqual(expectedTimes(gap));
      expect(calculateTotalUnits({ ...query, dosage, durationValue: 28, durationUnit: "d" }).totalUnits).toBe(26);
    }
  });
});
