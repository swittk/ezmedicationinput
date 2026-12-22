import { expect, it } from "vitest";
import { importCanonicalCourse, formatSig, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";
import { AdviceArgumentRole, AdvicePolarity } from "../src/types";

it.each([
  { source: "Do not swallow. Avoid food and water for 30 minutes.", lemma: "swallow", duration: 30, locale: "en" },
  { source: "Do not swallow; Avoid food and water for 30 minutes", lemma: "swallow", duration: 30, locale: "en" },
  { source: "ห้ามกลืน. งดอาหารน้ำ 31 นาที.", lemma: "swallow", duration: 31, locale: "th" },
  { source: "Do not crush. Avoid alcohol for 45 minutes.", lemma: "crush", duration: 45, locale: "en" }
] as const)("preserves each explicit signed and separately timed warning: $source", fixture => {
  const parsed = parseSig(fixture.source, { locale: fixture.locale });
  expect(parsed.meta.leftoverText).toBeUndefined();
  const fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
  for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir),
    fresh(toFhirR5Dosages(parsed.fhirNext)), fresh(parsed.fhirNext)]) {
    const before = JSON.stringify(input), course = importCanonicalCourse(input);
    const actions = [];
    for (const stage of course.stages) for (const member of stage.administrations) {
      expect(member.amounts?.length ?? 0).toBe(0);
      expect(member.schedule).toBeUndefined();
      for (const frame of member.syntax?.instructionGraph?.actions ?? []) actions.push(frame);
    }
    expect(actions.map(frame => frame.predicate.lemma)).toEqual([fixture.lemma, "avoid"]);
    expect(actions[0].polarity).toBe(AdvicePolarity.Negate);
    expect(actions[0].args.some(argument => argument.role === AdviceArgumentRole.Duration)).toBe(false);
    expect(actions[1].polarity).not.toBe(AdvicePolarity.Negate);
    expect(actions[1].args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Duration, quantity: { value: fixture.duration, unit: "min" }
    }));
    expect(course.instruction).toBe(fixture.source);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).not.toMatch(/do not avoid/iu);
    expect(nextDueDoses(input, { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
      timeZone: "UTC", limit: 4 })).toEqual([]);
    expect(JSON.stringify(input)).toBe(before);
  }
});
