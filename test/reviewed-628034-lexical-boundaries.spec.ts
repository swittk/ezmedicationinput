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
import { parseInstructionActions as qParseInstructionActions, hasUntranslatedText as qHasUntranslatedText } from "../src";
import { getMedicationLexerLocalePack as q627886Pack, registerMedicationLexerLocalePack as q627886Register,
  withPrimitiveTranslation as q627886Translation } from "../src/index";
import { combineMultilingualDosages as q628Combine, getPrimitiveTranslation as q628Translation,
  evaluateMedicationCondition as q628Evaluate, EventTiming as Q628Event, type ParseOptions as Q628Options } from "../src/index";
import { resolveMedicationInstructionActionCandidates as q628Action } from "../src/instruction-action-terminology";
describe("FULL6280349120 timing relations and registered wording", () => {
  const day = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
  const tablet = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const system = "http://snomed.info/sct";
  const forms = (row: FhirDosage) => {
    const { site, ...fields } = row;
    const component = site ? { ...fields, site: { concept: site } } : fields;
    return [importCanonicalCourse(fresh([row])), fresh([row]), fresh({ step: [{ component: [component] }] })];
  };
  const once = (text: string, phrase: string) =>
    expect(text.toLowerCase().split(phrase.toLowerCase())).toHaveLength(2);

  it("B01 preserves the slash after a registered clock suffix and the next clock", () => {
    const previous = q627886Pack("en")!;
    const calls: string[] = [];
    q627886Register({
      ...previous, clockSuffixSequences: [...(previous.clockSuffixSequences ?? []), ["hours-local"]],
      apply(tokens, source) {
        const saved = structuredClone(tokens), base = previous.apply(tokens, source);
        const result = base.map((token, index) => {
          const head = base[index - 1];
          if (token.lower !== "hours-local" || head?.kind !== "NUMBER" || head.value !== 20) return token;
          const slice = source.slice(head.sourceStart, head.sourceEnd);
          calls.push(slice);
          return slice === "20" ? { ...token, clockSuffixLength: 1 } : token;
        });
        expect(tokens).toStrictEqual(saved);
        return result;
      }
    });
    try {
      for (const separator of ["/", " / "]) {
        const source = "Take 1 tablet at 08:00/20 hours-local" + separator + "22:00";
        const start = calls.length, parsed = parseSig(source, { locale: "en" });
        expect(calls.length).toBeGreaterThan(start);
        expect(calls.slice(start).every(slice => slice === "20")).toBe(true);
        const clocks = ["08:00:00", "20:00:00", "22:00:00"];
        for (const input of views(parsed)) {
          const before = structuredClone(input), members = importCanonicalCourse(input).stages[0].administrations;
          expect(members).toHaveLength(1);
          expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
          expect(members[0].schedule?.recurrence?.clocks).toEqual(clocks);
          expect(nextDueDoses(input, { ...query, limit: 6 })).toEqual(
            [1, 2].flatMap(d => clocks.map(clock => "2027-01-0" + d + "T" + clock + "+00:00")));
          expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
            .toMatchObject({ totalUnits: 6, unit: "tab" });
          expect(input).toStrictEqual(before);
        }
      }
    } finally {
      q627886Register(previous);
    }
    expect(q627886Pack("en")!.apply).toBe(previous.apply);
  });

  it("B02 ranks the canonical action before a later sequence alias and preserves its valence", () => {
    type Action = NonNullable<Q628Options["instructionActionMap"]>[string];
    const canonical: Action = { code: "configured-intake", display: "Take", procedural: true, acceptsAmount: true,
      argumentParser: "amount-duration", coding: { system: "urn:test:action", code: "intake" } };
    const authored: Action = { code: "other-head", display: "Inspect", procedural: true,
      sequenceAliases: ["กิน"], coding: { system: "urn:test:action", code: "inspect" } };
    const candidates = ["take", "กิน"];
    for (const map of [{ authored, take: canonical }, { take: canonical, authored }]) {
      const options = { locale: "th", instructionActionMap: map }, before = structuredClone(options);
      expect(q628Action(candidates, map, true)).toMatchObject({
        surface: "take", definition: { code: "configured-intake", argumentParser: "amount-duration",
          acceptsAmount: true, coding: canonical.coding }
      });
      const action = qParseInstructionActions("แล้ว กิน 1 tablet", 0, options)
        .find(item => item.predicate.lemma === "configured-intake")!;
      expect(action.predicate.codings).toContainEqual(expect.objectContaining(canonical.coding!));
      expect(action.args.find(arg => arg.role === AdviceArgumentRole.Amount)?.quantity)
        .toMatchObject({ value: 1, unit: "tab" });
      expect(options).toStrictEqual(before);
    }
    const sequence = { ...authored, sequenceAliases: ["take"] };
    expect(q628Action(candidates, { take: canonical, sequence }, true)?.definition.code).toBe("other-head");
    expect(q628Action(candidates, { authored }, true)?.surface).toBe("กิน");
    expect(candidates).toEqual(["take", "กิน"]);
  });

  it("B03 recognizes English ampoules and ampules without changing supplied units", () => {
    for (const unit of ["ampoules", "ampules", "custom container"]) {
      const quantity = { value: 2, unit };
      for (const input of forms({ doseAndRate: [{ doseQuantity: quantity }] })) {
        const before = structuredClone(input);
        expect(importCanonicalCourse(input).stages[0].administrations[0].amounts?.[0].quantity)
          .toMatchObject(quantity);
        expect(qHasUntranslatedText(input, "en")).toBe(unit === "custom container");
        if (unit !== "custom container")
          expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe("Use 2 " + unit + ".");
        expect(input).toStrictEqual(before);
      }
    }
  });

});
