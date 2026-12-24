import { describe, expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDosesDetailed, parseSig } from "../src";

describe("a coordinated cardinal with its own Time", () => {
  it.each([
    ["Take one tablet in the morning and two at bedtime.", [1, 2], ["MORN", "HS"]],
    ["Take one tablet in the morning and two at bedtime. Do not chew or crush the tablet.", [1, 2], ["MORN", "HS"]],
    ["Take one tablet every morning and two every evening.", [1, 2], ["MORN", "EVE"]],
    ["Take 1 tablet in the morning and 2 every evening.", [1, 2], ["MORN", "EVE"]],
    ["Take one tablet in the morning, two at noon and three at bedtime.", [1, 2, 3], ["MORN", "NOON", "HS"]]
  ] as const)("keeps each selected value on its own administration in %s", (source, amounts, times) => {
    const parsed = parseSig(source, { locale: "en" });
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      const members = course.stages[0].administrations;
      const rows = members.filter(m => m.amounts?.length);
      expect(course.stages).toHaveLength(1);
      expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual(amounts);
      expect(rows.map(row => row.schedule?.recurrence?.anchors)).toEqual(times.map(t => [t]));
      for (const row of rows) {
        expect(row.amounts?.[0].quantity?.unit).toBe("tab");
        expect(row.route?.coding?.[0]?.code).toBe("26643006");
      }
      if (source.includes("Do not")) {
        // Authored warnings can live in independent nondosing instructions;
        // they need not be duplicated into both measured administrations.
        const actions = members.flatMap(m => m.syntax?.instructionGraph?.actions ?? [])
          .filter(a => a.predicate.lemma === "chew" || a.predicate.lemma === "crush");
        expect(new Set(actions.map(a => a.predicate.lemma))).toEqual(new Set(["chew", "crush"]));
        expect(actions.every(a => a.polarity === "negate" && !a.args.some(x => x.role === "amount"))).toBe(true);
        expect(actions.find(a => a.predicate.lemma === "crush")?.args).toContainEqual(
          expect.objectContaining({role:"object",coding:expect.objectContaining({code:"732936001"})}));
      }
      const query = { from: "2026-01-02T00:00:00Z", orderedAt: "2026-01-02T00:00:00Z",
        timeZone: "UTC", limit: amounts.length, eventClock: { MORN: "08:00", NOON: "12:00", EVE: "19:00", HS: "22:00" } };
      expect(nextDueDosesDetailed(input, query).map(d => d.administration.amounts?.[0].quantity?.value))
        .toEqual(amounts);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: amounts.length === 2 ? 3 : 6, unit: "tab" });
      expect(JSON.stringify(input)).toBe(before);
    }
  });
  it("keeps a coordinated elapsed duration out of the dose slots", () => {
    const parsed = parseSig("Take one tablet in the morning and two hours before bedtime.", { locale: "en" });
    for (const row of parsed.fhir) expect(row.doseAndRate?.[0].doseQuantity?.value).not.toBe(2);
  });
});
