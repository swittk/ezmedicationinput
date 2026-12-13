import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

describe("overt conditional recipient selection without a program delimiter", () => {
  const mixed = "Instill 1 drop in both eyes at 06:00 or instill 2 drops in both eyes at 08:00 " +
    "and instill 3 drops in both eyes at 10:00 or instill 4 drops in both eyes at 12:00";
  const single = "Instill 1 drop in both eyes at 12:00";
  it.each([
    { body: mixed, separator: " ", qualifier: "only ", amount: 4, count: 8 },
    { body: mixed, separator: "; ", qualifier: "", amount: 4, count: 8 },
    { body: single, separator: " ", qualifier: "", amount: 1, count: 2 },
    { body: single, separator: ", ", qualifier: "only ", amount: 1, count: 2 }
  ])("limits the overt condition to its measured Site and Time", ({ body, separator, qualifier, amount, count }) => {
    const source = body + separator + "if eye pain, omit the right eye " + qualifier + "at 12:00.";
    const parsed = parseSig(source, { locale: "en" });
    expect(parsed.meta.leftoverText).toBeFalsy();
    expect(parsed.warnings).toEqual([]);
    for (const model of [parsed.meta.canonical.course!, importCanonicalCourse(toFhirR5Dosages(parsed.fhir, parsed.course)),
      importCanonicalCourse(parsed.fhirNext)]) {
      const rows = model.stages.reduce<typeof model.stages[number]["administrations"]>(
        (all, stage) => all.concat(stage.administrations), []);
      expect(rows).toHaveLength(count);
      const guarded = rows.filter(row => row.predicate);
      expect(guarded).toHaveLength(1);
      expect(guarded[0].target?.coding?.[0].code).toBe("1290032005");
      expect(guarded[0].schedule?.recurrence?.clocks).toEqual(["12:00:00"]);
      expect(guarded[0].amounts[0].quantity).toMatchObject({ value: amount, unit: "drop" });
      expect(guarded[0].predicate).toMatchObject({
        kind: "not", condition: { kind: "state", name: "eye pain", expected: true }
      });
      if (count === 8) {
        for (let i = 0; i < rows.length; i += 2) expect(rows[i].choice).toEqual(rows[i + 1].choice);
        expect(rows.some(row => row.choice?.nested)).toBe(true);
      }
    }
  });
  it.each([" ", "; "])("does not allocate a hold to a time the course did not name", separator => {
    const parsed = parseSig(mixed + separator + "if eye pain, omit the right eye at 15:00.", { locale: "en" });
    const course = parsed.meta.canonical.course!;
    const guarded = course.stages.some(stage => stage.administrations.some(row => row.predicate));
    expect(guarded).toBe(false);
    expect(parsed.warnings.some(line => line.includes("Unresolved"))).toBe(true);
  });
});
