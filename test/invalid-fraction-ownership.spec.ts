import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 3 };
const options = { assumeSingleDiscreteDose: true, context: { dosageForm: "tablet" }, unitMap: { tabule: "tab" } };
function views(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]
    .map(value => JSON.parse(JSON.stringify(value)));
}

describe("invalid fraction nominal ownership", () => {
  it.each(["≤1/0 tablet", "≥2/0 capsule", "0/0 tablet", "1 / 0 tablet", "1/ 0 tablet", "1 /0 tablet",
    "1 / 0tab", "≤ 1 / 0 tablet", "1/0.0 mL", "1/0 tabule", "1/0 เม็ด"])(
    "keeps %s unresolved under a discrete-unit default", nominal => {
      const source = nominal + " at 08:00";
      const parsed = parseSig(source, options), clause = parsed.meta.canonical.clauses[0];
      expect(parsed.warnings.some(message => message.includes("zero denominator"))).toBe(true);
      expect(clause.schedule).toBeUndefined();
      expect(clause.provisionalSchedule?.timeOfDay).toEqual(["08:00:00"]);
      expect(clause.provisionalSchedule?.evidence?.some(item =>
        item.spans.some(span => span.text === "at 08:00"))).toBe(true);
      for (const input of views(parsed)) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        expect(course.stages).toHaveLength(1);
        expect(course.stages[0].administrations).toHaveLength(1);
        expect(course.stages[0].administrations[0].amounts?.[0]?.quantity?.value).toBeUndefined();
        expect(nextDueDoses(input, query)).toEqual([]);
        expect(() => calculateTotalUnits({ ...query, dosage: input, durationValue: 3, durationUnit: "d" })).toThrow();
        const display = formatSig(input, "long", { locale: "en", realizationMode: "roundtrip" });
        expect(display).toContain(nominal);
        expect(display).toContain("08:00");
        expect(JSON.stringify(input)).toBe(before);
      }
    });

  it("separates an invalid evening amount from the valid morning amount", () => {
    const parsed = parseSig("Take 1 tablet at 08:00 and 1/0 tablet at 20:00.", options);
    for (const input of views(parsed)) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1, undefined]);
      expect(nextDueDoses(input, query)).toEqual(["2026-12-01T08:00:00+00:00",
        "2026-12-02T08:00:00+00:00", "2026-12-03T08:00:00+00:00"]);
      expect(() => calculateTotalUnits({ ...query, dosage: input, durationValue: 3, durationUnit: "d" })).toThrow();
    }
  });

  it("never inherits a measured dose over an invalid successor", () => {
    const parsed = parseSig("1 tablet twice daily for 3 days then 1/0 tablet daily", options);
    for (const input of views(parsed)) {
      const course = importCanonicalCourse(input);
      expect(course.stages.map(stage => stage.administrations[0].amounts?.[0]?.quantity?.value)).toEqual([1, undefined]);
      expect(nextDueDoses(input, { ...query, limit: 10 })).toHaveLength(6);
      expect(() => calculateTotalUnits({ ...query, dosage: input, durationValue: 7, durationUnit: "d" })).toThrow();
    }
  });
});
