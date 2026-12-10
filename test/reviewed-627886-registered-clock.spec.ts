import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdviceRelation, FhirDayOfWeek, FhirPeriodUnit,
  buildInstructionGraphExtension, calculateTotalUnits, formatSig, importCanonicalCourse,
  nextDueDoses, nextDueDosesDetailed, parseSig, projectCanonicalCourse, toDosageDetails, toFhirR5Dosages,
  type CanonicalCourse, type CanonicalInstructionGraph, type FhirDosage
} from "../src/index";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const views = (parsed: ReturnType<typeof parseSig>) => [
  fresh(parsed.meta.canonical.course!),
  fresh(toFhirR5Dosages(parsed.fhir, parsed.course)),
  fresh(parsed.fhirNext)
];
const query = {
  from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
  frequencyDefaults: { byFrequency: { "freq:2/d": ["08:00", "20:00"] } }
};

import { getMedicationLexerLocalePack as q627886Pack, registerMedicationLexerLocalePack as q627886Register,
  withPrimitiveTranslation as q627886Translation } from "../src/index";

describe("FULL6278860982 selected clinical wording and provider boundaries", () => {
  const day = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
  const left = { system: "http://snomed.info/sct", code: "1290031003", display: "Structure of left eye proper" };
  const regional = (base: string, general: string, tag: string, specific?: string) => {
    const labels = q627886Translation(undefined, base, general);
    return specific ? q627886Translation(labels, tag, specific) : labels;
  };
  // A single authored dosage, expressed independently on each supported wire shape.
  const forms = (row: FhirDosage) => {
    const { site, ...fields } = row;
    const component = site ? { ...fields, site: { concept: site } } : fields;
    return [importCanonicalCourse(fresh([row])), fresh([row]), fresh({ step: [{ component: [component] }] })];
  };
  const once = (text: string, phrase: string) =>
    expect(text.toLowerCase().split(phrase.toLowerCase())).toHaveLength(2);

  it("I02 keeps the clock head in the same source coordinates as its registered suffix", () => {
    const previous = q627886Pack("en")!;
    const observed: Array<{ source: string; start: number; end: number; slice: string }> = [];
    q627886Register({
      ...previous, clockSuffixSequences: [...(previous.clockSuffixSequences ?? []), ["hours-local"]],
      apply(tokens, source) {
        const saved = structuredClone(tokens), base = previous.apply(tokens, source);
        const result = base.map((token, index) => {
          const head = base[index - 1];
          if (token.lower !== "hours-local" || head?.kind !== "NUMBER" || head.value !== 20) return token;
          const slice = source.slice(head.sourceStart, head.sourceEnd);
          observed.push({ source, start: head.sourceStart, end: head.sourceEnd, slice });
          return slice === "20" ? { ...token, clockSuffixLength: 1 } : token;
        });
        expect(tokens).toStrictEqual(saved);
        return result;
      }
    });
    try {
      for (const [source, amount, clocks] of [
        ["Take 1 tablet at 08:00/20 hours-local", 1, ["08:00:00", "20:00:00"]],
        ["Take 1 tablet at 08:00/ 20 hours-local", 1, ["08:00:00", "20:00:00"]],
        ["Take 1 tablet at 08:00 / 20 hours-local", 1, ["08:00:00", "20:00:00"]],
        ["Take 1/2 tablet at 20 hours-local", 0.5, ["20:00:00"]]
      ] as const) {
        const first = observed.length, parsed = parseSig(source, { locale: "en" });
        const calls = observed.slice(first);
        expect(calls).toContainEqual({ source, start: source.indexOf("20"), end: source.indexOf("20") + 2, slice: "20" });
        for (const call of calls) expect(call.slice).toBe("20");
        for (const input of views(parsed)) {
          const before = structuredClone(input), members = importCanonicalCourse(input).stages[0].administrations;
          expect(members).toHaveLength(1);
          expect(members[0].amounts?.[0].quantity).toMatchObject({ value: amount, unit: "tab" });
          expect(members[0].schedule?.recurrence?.clocks).toEqual(clocks);
          const expected = [1, 2].flatMap(d => clocks.map(clock => "2027-01-0" + d + "T" + clock + "+00:00"));
          expect(nextDueDoses(input, { ...query, limit: expected.length })).toEqual(expected);
          expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
            .toMatchObject({ totalUnits: 2 * amount * clocks.length, unit: "tab" });
          expect(input).toStrictEqual(before);
        }
      }
    } finally {
      q627886Register(previous);
    }
    expect(q627886Pack("en")!.apply).toBe(previous.apply);
    expect(q627886Pack("en")!.clockSuffixSequences).toStrictEqual(previous.clockSuffixSequences);
  });

});
