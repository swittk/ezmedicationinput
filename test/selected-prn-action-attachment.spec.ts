import { describe, expect, it } from "vitest";
import { parseSig, formatSig, importCanonicalCourse, toFhirR5Dosages,
  nextDueDosesDetailed, calculateTotalUnits } from "../src/index";

const query = { from: "2026-12-07T00:00:00+07:00", orderedAt: "2026-12-07T00:00:00+07:00",
  timeZone: "Asia/Bangkok", limit: 3 };
function views(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
    JSON.parse(JSON.stringify(parsed.fhirNext))];
}

describe("selected explicit PRN/count action attachment", () => {
  it.each([
    { source: "Do not take 1-2 tablets as needed for pain", polarity: "negate", modality: undefined, count: undefined },
    { source: "May take 1-2 tablets as needed for pain", polarity: undefined, modality: "may", count: undefined },
    { source: "Do not take 1 tablet total 2-3 doses as needed for pain", polarity: "negate", modality: undefined, count: "total 2-3 doses" },
    { source: "May take 1 tablet for 3 doses as needed for pain", polarity: undefined, modality: "may", count: "for 3 doses" }
  ])("keeps all authored modifiers under the local action: $source", fixture => {
    const parsed = parseSig(fixture.source), parsedBefore = JSON.stringify(parsed);
    let wordings: string[] | undefined;
    for (const input of views(parsed)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const member = course.stages[0].administrations[0];
      expect(member.asNeeded).not.toBe(true);
      expect(member.amounts?.length ?? 0).toBe(0);
      expect(member.schedule?.recurrence?.count).toBeUndefined();
      const actions = member.syntax?.instructionGraph?.actions;
      expect(actions).toHaveLength(1);
      const action = actions![0];
      expect(action.polarity).toBe(fixture.polarity);
      expect(action.modality).toBe(fixture.modality);
      expect(action.sourceText).toBe(fixture.source);
      expect(action.args.some(argument => argument.role === "amount" && argument.quantity)).toBe(true);
      const manner = action.args.find(argument => argument.role === "manner");
      expect(manner).toMatchObject({ text: "as needed for pain", authoredPhrase: true });
      expect(manner?.components).toContainEqual(expect.objectContaining({
        role: "qualifier", text: "pain",
        coding: expect.objectContaining({ system: "http://snomed.info/sct", code: "22253000" })
      }));
      if (fixture.count) expect(action.args).toContainEqual(expect.objectContaining({
        role: "time", text: fixture.count, authoredPhrase: true
      }));
      const cells = ["en", "th"].reduce<string[]>((result, locale) => {
        for (const style of ["long", "short"] as const)
          result.push(formatSig(input, style, { locale, realizationMode: "normalized" }));
        return result;
      }, []);
      expect(cells[0]).toContain("as needed for pain");
      expect(cells[0]).not.toMatch(/^Use /u);
      if (fixture.count) expect(cells[0]).toContain(fixture.count);
      if (wordings) expect(cells).toEqual(wordings);
      else wordings = cells;
      expect(nextDueDosesDetailed(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 28, durationUnit: "d" })).toThrow();
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(parsedBefore);
  });

  it("preserves the separate standing dose beside a local negative PRN", () => {
    const parsed = parseSig("Take 1 tablet at 08:00 daily. Do not take 1-2 tablets as needed for pain");
    for (const input of views(parsed)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.asNeeded).not.toBe(true);
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d", clocks: ["08:00:00"] });
      expect(nextDueDosesDetailed(input, query)).toHaveLength(3);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 28, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 28, unit: "tab", quantityKind: "scheduled" });
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([
    { source: "Should take 1-2 tablets as needed for pain", count: undefined },
    { source: "Must take 1 tablet for 3 doses as needed for pain", count: 3 }
  ])("preserves an actual affirmative administration head: $source", fixture => {
    const parsed = parseSig(fixture.source);
    for (const input of views(parsed)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.asNeeded).toBe(true);
      expect(member.amounts).toHaveLength(1);
      expect(member.schedule?.recurrence?.count).toBe(fixture.count);
      if (fixture.count) expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 28, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 3, unit: "tab", quantityKind: "maximum" });
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});
