import type { CanonicalAdministration } from "../src/canonical/course";
import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseInstructionActions, parseSig, toFhirR5Dosages
} from "../src";

describe("repeated temporal administration head", () => {
  it.each([";", ","])("keeps the authored Amount in each measured choice across %s", delimiter => {
    const source = "Take 2 tablets daily" + delimiter + " take 30 minutes before or 1 hour after breakfast";
    const parsed = parseSig(source), snapshot = JSON.stringify(parsed);
    const query = {
      orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
      eventClock: { CM: "08:00" }, limit: 2
    };
    const texts: string[][] = [];
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      const members: CanonicalAdministration[] = [];
      for (const stage of course.stages) for (const member of stage.administrations) members.push(member);
      expect(members).toHaveLength(2);
      expect(members.map(member => member.schedule?.recurrence)).toMatchObject([
        { frequency: 1, period: 1, periodUnit: "d", anchors: ["ACM"], offset: 30 },
        { frequency: 1, period: 1, periodUnit: "d", anchors: ["PCM"], offset: 60 }
      ]);
      expect(new Set(members.map(member => member.choice?.groupId)).size).toBe(1);
      expect(new Set(members.map(member => member.choice?.branchId)).size).toBe(2);
      expect(() => nextDueDoses(input, query))
        .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
      for (const [index, member] of members.entries()) {
        expect(member.amounts).toMatchObject([{ quantity: { value: 2, unit: "tab" } }]);
        const choice = member.choice!;
        const selected = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
        const clock = index === 0 ? "07:30" : "09:00";
        expect(nextDueDoses(input, selected)).toEqual([
          "2027-01-01T" + clock + ":00+00:00", "2027-01-02T" + clock + ":00+00:00"
        ]);
        expect(calculateTotalUnits({ dosage: input, ...selected, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 2, unit: "tab" });
      }
      const rendered = (["en", "th"] as const).map(locale =>
        formatSig(input, "long", { locale, realizationMode: "normalized" }));
      expect(rendered[0].toLowerCase().split("30 minutes before breakfast")).toHaveLength(2);
      expect(rendered[0].toLowerCase().split("1 hour after breakfast")).toHaveLength(2);
      texts.push(rendered);
      expect(course.instruction).toBe(source);
    }
    expect(texts[1]).toEqual(texts[0]);
    expect(texts[2]).toEqual(texts[0]);
    expect(JSON.stringify(parsed)).toBe(snapshot);
  });

  it.each([
    { tail: "before breakfast", count: 2 },
    { tail: "1 hour before or 2 hours after breakfast", count: 3 }
  ])("keeps an independently authored different Method: $tail", ({ tail, count }) => {
    const source = "Take 1 tablet daily; apply " + tail;
    const parsed = parseSig(source);
    expect(parseInstructionActions(source).map(frame => frame.predicate.lemma)).toEqual(["take", "apply"]);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      const members: CanonicalAdministration[] = [];
      for (const stage of course.stages) for (const member of stage.administrations) members.push(member);
      expect(members).toHaveLength(count);
      expect(members[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(members.slice(1).every(member => !member.amounts?.length)).toBe(true);
      expect(course.instruction).toBe(source);
    }
  });
});
