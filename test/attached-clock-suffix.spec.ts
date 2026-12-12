import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages } from "../src";
import { lexInput } from "../src/lexer/lex";

const query = { from: "2026-10-21T01:00:00Z", orderedAt: "2026-10-21T01:00:00Z",
  timeZone: "UTC", limit: 2, durationValue: 1, durationUnit: FhirPeriodUnit.Day };

describe("complete clock suffixes attached to Thai clock numerals", () => {
  it.each([
    ["08:30น.", "20:30น."], ["8.30น.", "20.30น."], ["08:30นาฬิกา", "20:30นาฬิกา"],
    ["08:30 น.", "20:30 น."]
  ])("keeps distinct amounts at %s and %s", (morning, evening) => {
    const source = "กิน 1 เม็ด เวลา " + morning + " และ 2 เม็ด เวลา " + evening;
    const p = parseSig(source, { locale: "th" });
    for (const token of lexInput(source))
      expect(token.sourceText).toBe(source.slice(token.sourceStart, token.sourceEnd));
    for (const view of [p.meta.canonical.course!, p.fhir, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const detached = structuredClone(view);
      expect(importCanonicalCourse(detached).instruction).toBe(source);
      expect(nextDueDosesDetailed(detached, query).map(d => [
        d.time.slice(11, 16), d.administration.amounts?.[0]?.quantity?.value
      ])).toEqual([["08:30", 1], ["20:30", 2]]);
      expect(calculateTotalUnits({ dosage: detached, ...query })).toMatchObject({ totalUnits: 3, unit: "tab" });
    }
  });

  it.each(["24:00น.", "08:65น.", "08:30น", "08:30นัด", "1/2น.", "1.5น."])(
    "does not supply a clock for %s", time => {
      const result = parseSig("กิน 1 เม็ด เวลา " + time, { locale: "th" });
      const course = result.meta.canonical.course!;
      for (const stage of course.stages) for (const row of stage.administrations)
        expect(row.schedule?.recurrence?.clocks?.length ?? 0).toBe(0);
    });
});
