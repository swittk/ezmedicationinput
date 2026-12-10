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

  it("I01 keeps the Until endpoint separate from the dose named by At", () => {
    for (const until of [true, false]) {
      const warning = "If dizzy, do not take it " + (until ? "until" : "at") + " 8 PM";
      const source = "Take 1 tablet at 8 AM and 8 PM. " + warning;
      const parsed = parseSig(source);
      for (const input of views(parsed)) {
        const before = structuredClone(input), course = importCanonicalCourse(input);
        expect(course.stages).toHaveLength(1);
        const members = course.stages[0].administrations;
        expect(members.flatMap(member => member.schedule?.recurrence?.clocks ?? []).sort())
          .toEqual(["08:00:00", "20:00:00"]);
        for (const member of members) {
          expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
          if (until || member.schedule?.recurrence?.clocks?.includes("08:00:00"))
            expect(member.predicate).toBeUndefined();
          else expect(member.predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "dizzy" } });
        }
        const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
        expect(actions.flatMap(action => action.args)).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Time, relation: until ? AdviceRelation.Until : AdviceRelation.On,
          normalized: "20:00:00", text: "8 PM"
        }));
        once(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }), warning);
        if (!until) for (const dizzy of [true, false]) {
          const options = { ...query, limit: 2, evaluateCondition: (condition: Parameters<typeof q628Evaluate>[0]) =>
            q628Evaluate(condition, { dizzy }) };
          expect(nextDueDoses(input, options)).toEqual(["2027-01-01T08:00:00+00:00",
            dizzy ? "2027-01-02T08:00:00+00:00" : "2027-01-01T20:00:00+00:00"]);
        }
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("I02 keeps a governed three-week duration distinct from a bare measured lead", () => {
    for (const governed of [true, false]) {
      const phrase = (governed ? "for 3 weeks" : "15 minutes") + " before bedtime";
      const source = "Reinsert the ring " + phrase;
      for (const input of views(parseSig(source))) {
        const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
        const action = member.syntax!.instructionGraph!.actions.find(item => item.predicate.lemma === "reinsert")!;
        expect(action.args.find(arg => arg.role === AdviceArgumentRole.Object)).toMatchObject({ text: "the ring" });
        const duration = action.args.filter(arg => arg.role === AdviceArgumentRole.Duration);
        const time = action.args.filter(arg => arg.role === AdviceArgumentRole.Time);
        expect(time).toHaveLength(1);
        expect(time[0]).toMatchObject({ relation: AdviceRelation.Before, conceptId: "bedtime" });
        expect(time[0].quantity).toEqual(governed ? undefined : { value: 15, unit: "min" });
        expect(duration).toHaveLength(governed ? 1 : 0);
        if (governed) expect(duration[0]).toMatchObject({
          relation: AdviceRelation.For, quantity: { value: 3, unit: "wk" },
          span: { start: source.indexOf("for 3"), end: source.indexOf(" before") }
        });
        expect(member.schedule).toBeUndefined();
        const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        once(text, phrase);
        once(text, governed ? "3 weeks" : "15 minutes");
        expect(input).toStrictEqual(before);
      }
    }
  });

});
