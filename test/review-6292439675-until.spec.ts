import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceRelation, formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages
} from "../src";

const views = (parsed: ReturnType<typeof parseSig>) => [
  parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext
] as const;

describe("FULL6292439675 guarded instructions and comparison status", () => {
  for (const fixture of [
    { endpoint: "8 am", normalized: "08:00:00" },
    { endpoint: "08:00", normalized: "08:00:00" },
    { endpoint: "morning", normalized: "MORN" }
  ]) it("B16 retains daily Until " + fixture.endpoint, () => {
    const source = "Take 1 tablet daily until " + fixture.endpoint;
    const parsed = parseSig(source), original = structuredClone(parsed);
    for (const input of views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0], graph = member.syntax!.instructionGraph!;
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
      const take = graph.actions.find(action => action.predicate.lemma === "take")!;
      expect(take).toBeDefined(); expect(take.sourceText).toBe(source);
      expect(take.relation).toBe(AdviceRelation.Until);
      expect(take.args.filter(argument => argument.relation === AdviceRelation.Until))
        .toEqual([expect.objectContaining({
          role: AdviceArgumentRole.Time, relation: AdviceRelation.Until,
          text: fixture.endpoint, normalized: fixture.normalized
        })]);
      expect(take.args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Amount, quantity: { value: 1, unit: "tab" }
      }));
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(english).toMatch(/\b(?:daily|every day)\b/iu);
      expect(english).not.toMatch(/\b(?:twice|thrice|not|every other|\d+\s+times)\s+daily\b/iu);
      const until = english.match(/\buntil\b([\s\S]*)$/iu);
      expect(until).not.toBeNull();
      if (fixture.endpoint === "morning") expect(until![1]).toMatch(/\bmorning\b/iu);
      else {
        // Capture the complete clock, including seconds and meridiem, while
        // leaving the following route and cadence outside the endpoint.
        const clock = until![1].match(/^\s*(\d{1,2}(?::\d{2}){0,2}(?:\s*[ap]\.?m\.?)?)(?![\p{L}\p{N}:]|\.\d)/iu);
        expect(clock).not.toBeNull();
        expect(clock![1]).toMatch(/^(?:08:00(?::00)?|8(?::00){0,2}\s*a\.?m\.?)$/iu);
      }
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(thai).toContain(fixture.endpoint === "morning" ? "จนถึงตอนเช้า" : "จนถึงเวลา 08:00");
      expect(thai).toContain("วันละครั้ง");
      expect(member.schedule?.recurrence?.anchors).toBeUndefined();
      expect(graph.coverage?.complete).toBe(true);
      expect(course.instruction).toBe(source); expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(original);
  });
});
