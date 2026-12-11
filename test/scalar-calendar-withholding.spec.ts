import { describe, expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

describe("scalar weekday withholding and one selected Amount", () => {
  for (const fixture of [
    {
      name: "applies to both clocks of one matching two-tablet dose",
      source: "Take 2 tablets at 08:00 and 20:00 daily for 7 days. Hold 2 tablets on Monday.",
      amounts: [2], excluded: true, total: 24
    },
    {
      name: "keeps a smaller hold as advice without decrementing either dose",
      source: "Take 2 tablets at 08:00 and 20:00 daily for 7 days. Hold 1 tablet on Monday.",
      amounts: [2], excluded: false, total: 28
    },
    {
      name: "retains the approximate target without making an exact exclusion",
      source: "Take 2 tablets at 08:00 and 20:00 daily for 7 days. Hold about 2 tablets on Monday.",
      amounts: [2], excluded: false, total: 28
    },
    {
      name: "does not add two independent amounts to find a matching recipient",
      source: "Take 1 tablet at 08:00 daily for 7 days; take 2 tablets at 20:00 daily for 7 days. Hold 3 tablets on Monday.",
      amounts: [1, 2], excluded: false, total: 21
    }
  ]) it(fixture.name, () => {
    const { source } = fixture;
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC" };
    const expected = ["01", "02", "03", "04", "05", "06", "07"]
      .filter(day => day !== "04" || !fixture.excluded)
      .flatMap(day => ["08", "20"].map(hour => "2027-01-" + day + "T" + hour + ":00:00+00:00"));
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.instruction).toBe(source);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0].quantity?.value)).toEqual(fixture.amounts);
      const hold = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? [])
        .filter(action => action.predicate.semanticClass === "withhold-administration");
      expect(hold.map(action => action.sourceText)).toEqual([source.slice(source.indexOf("Hold"), -1)]);
      expect(nextDueDoses(input, { ...timing, limit: 20 })).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: fixture.total, unit: "tab" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});
