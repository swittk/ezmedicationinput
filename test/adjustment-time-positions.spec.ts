import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const start = "2027-01-01T00:00:00Z";
const query = { orderedAt: start, from: start, timeZone: "UTC", eventClock: { CM: "08:00", HS: "22:00" } };
const clockChange = ", then increase only the 20:00 dose to 2 tablets daily for 7 days";
const breakfast = "Take 1 tablet 30 minutes before or 1 hour after breakfast at 20:00";

function views(source: string) {
  const p = parseSig(source);
  return [p.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(p.fhir, p.course))),
    JSON.parse(JSON.stringify(p.fhirNext))];
}

describe("only the selected daily dose changes", () => {
  it("keeps the morning tablet and increases only bedtime in the preview and due doses", () => {
    for (const input of views("Take 1 tablet twice daily at 8 am and at bedtime for 1 week, then increase bedtime dose to 2 tablets")) {
      const before = JSON.stringify(input);
      const items = importCanonicalCourse(input).stages[1].administrations;
      expect(items.map(m => m.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
      for (const m of items) expect(m.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      const text = formatSig(input, "long", { locale: "en" }).split(/\bThen\b/iu);
      expect(text).toHaveLength(2);
      expect(text[1]).not.toMatch(/twice daily/iu);
      expect(text[1]).toMatch(/\b1 tablet\b[^;.]*\bat (?:8:00 am|08:00)\b/iu);
      expect(text[1]).toMatch(/\b2 tablets\b[^;.]*\bat bedtime\b/iu);
      const options = { ...query, from: "2027-01-08T00:00:00Z", limit: 4 };
      expect(nextDueDosesDetailed(input, options).map(d => [d.time.slice(8, 16), d.administration.amounts?.[0]?.quantity?.value]))
        .toEqual([["08T08:00", 1], ["08T22:00", 2], ["09T08:00", 1], ["09T22:00", 2]]);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(6);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each(["", " for 3 days"])("keeps the breakfast choice and first clock recurring%s", bound => {
    for (const input of views(breakfast + bound + clockChange)) {
      const before = JSON.stringify(input);
      const stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(2);
      const choices = stages[0].administrations.filter(m => m.choice);
      expect(choices).toHaveLength(2);
      expect(stages[1].administrations.filter(m => m.choice).map(m => m.choice)).toEqual(choices.map(m => m.choice));
      for (const [i, stage] of stages.entries()) {
        expect(stage.administrations).toHaveLength(3);
        for (const m of stage.administrations) {
          const schedule = m.schedule?.recurrence;
          expect(schedule?.count).toBeUndefined();
          expect(schedule?.sharedCount?.count).toBeUndefined();
          if (!m.choice) expect(schedule?.clocks).toEqual(["20:00:00"]);
          expect(m.amounts?.[0]?.quantity?.value).toBe(m.choice || !i ? 1 : 2);
        }
      }
      for (const [i, m] of choices.entries()) {
        const choice = m.choice!, options = { ...query, limit: 8, alternativeChoices: { [choice.groupId]: choice.branchId } };
        const expected = [];
        for (const day of ["01", "02", "03", "04"]) {
          expected.push([day + (i ? "T09:00" : "T07:30"), 1], [day + "T20:00", bound && day === "04" ? 2 : 1]);
        }
        expect(nextDueDosesDetailed(input, options).map(d => [d.time.slice(8, 16), d.administration.amounts?.[0]?.quantity?.value]))
          .toEqual(expected);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 4, durationUnit: FhirPeriodUnit.Day }).totalUnits)
          .toBe(bound ? 9 : 8);
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each(["", " once"])("preserves an explicit count on a selected position%s", limit => {
    for (const input of views("Take 1 tablet at 20:00" + limit + clockChange)) {
      const due = nextDueDosesDetailed(input, { ...query, limit: 3 });
      expect(due.map(d => d.time.slice(8, 16))).toEqual(["01T20:00", "02T20:00", "03T20:00"]);
      expect(due.map(d => d.administration.amounts?.[0]?.quantity?.value)).toEqual(limit ? [1, 2, 2] : [1, 1, 1]);
    }
  });
});
