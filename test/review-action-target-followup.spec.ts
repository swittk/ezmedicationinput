import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdvicePolarity, AdviceRelation, EventTiming, FhirPeriodUnit,
  calculateTotalUnits, evaluateMedicationCondition, formatSig, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages
} from "../src/index";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

function views(source: string) {
  const parsed = parseSig(source);
  const inputs = [
    parsed.meta.canonical.course!,
    fresh(toFhirR5Dosages(parsed.fhir, parsed.course)),
    fresh(parsed.fhirNext)
  ];
  return inputs.map(input => {
    const before = JSON.stringify(input);
    const course = importCanonicalCourse(input);
    const members = course.stages.reduce((all, stage) => all.concat(stage.administrations),
      [] as typeof course.stages[number]["administrations"]);
    expect(members).toHaveLength(1);
    const member = members[0];
    const graph = member.syntax?.instructionGraph;
    expect(graph).toBeDefined();
    return { input, before, member, graph: graph! };
  });
}

describe("selected action modifiers and medication target ownership", () => {
  it("retains the governor of a dose after bedtime without relabeling it as the bedtime dose", () => {
    for (const source of ["Skip the dose after bedtime", "Skip the bedtime dose"]) {
      const governed = source === "Skip the dose after bedtime";
      for (const { input, before, member, graph } of views(source)) {
        expect(member.amounts).toBeUndefined();
        expect(member.schedule?.recurrence).toBeUndefined();
        expect(graph.actions).toHaveLength(1);
        const action = graph.actions[0];
        expect(action.predicate.lemma).toBe("withhold-administration");
        const object = action.args.find(arg => arg.role === AdviceArgumentRole.Object);
        const time = action.args.find(arg => arg.role === AdviceArgumentRole.Time);
        if (governed) {
          expect(object).toMatchObject({ conceptId: "medication-dose", text: "the dose" });
          expect(time).toMatchObject({ text: "bedtime", relation: AdviceRelation.After });
          expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/after bedtime/i);
          expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("หลัง");
        } else {
          expect(object).toMatchObject({ i18n: { en: "the bedtime dose", th: "ยามื้อก่อนนอน" } });
          expect(time).toBeUndefined();
        }
        expect(graph.sourceText).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
    }
  });

  it("uses the selected evening event for the same anaphoric withholding target as bedtime", () => {
    for (const [slot, event, clock] of [
      ["in the evening", EventTiming.Evening, "18:00"],
      ["at bedtime", EventTiming["Before Sleep"], "22:00"]
    ] as const) {
      const source = `Take 1 tablet ${slot}. If dizzy, do not take it ${slot}.`;
      for (const { input, before, member, graph } of views(source)) {
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(member.schedule?.recurrence?.anchors).toEqual([event]);
        expect(member.predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "dizzy" } });
        expect(graph.relations).toContainEqual(expect.objectContaining({ kind: AdviceRelation.If, targetBindingComplete: true }));
        const reference = graph.actions[0].args.find(arg => arg.role === AdviceArgumentRole.Object);
        expect(reference).toMatchObject({ text: "it", normalized: "it", i18n: { en: "it", th: "ยานี้" } });
        expect(reference?.coding).toBeUndefined();
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).not.toContain("it");
        for (const dizzy of [false, true]) {
          const query = {
            from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
            eventClock: { EVE: "18:00", HS: "22:00" },
            evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
              evaluateMedicationCondition(condition, { dizzy })
          };
          expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual(dizzy ? [] :
            [`2027-01-01T${clock}:00+00:00`, `2027-01-02T${clock}:00+00:00`]);
          expect(calculateTotalUnits({
            dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day
          }).totalUnits).toBe(dizzy ? 0 : 2);
        }
        for (const locale of ["en", "th"] as const)
          expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).not.toBe("");
        expect(JSON.stringify(input)).toBe(before);
      }
    }
  });

  it("shares the negative directive through a bare modifier while keeping that modifier local", () => {
    for (const [source, shared, immediate] of [
      ["Do not chew or immediately swallow the tablet", true, true],
      ["Do not chew or swallow the tablet", true, false],
      ["Do not chew; immediately swallow the tablet", false, true],
      ["Do not chew or do immediately swallow the tablet", false, true]
    ] as const) {
      for (const { input, before, member, graph } of views(source)) {
        expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["chew", "swallow"]);
        const [chew, swallow] = graph.actions;
        expect(chew.polarity).toBe(AdvicePolarity.Negate);
        expect(swallow.polarity === AdvicePolarity.Negate).toBe(shared);
        expect(chew.args.some(arg => arg.conceptId === "immediacy")).toBe(false);
        expect(swallow.args.some(arg => arg.role === AdviceArgumentRole.Time && arg.conceptId === "immediacy")).toBe(immediate);
        if (shared) expect(member.schedule?.recurrence).toBeUndefined();
        for (const locale of ["en", "th"] as const) {
          const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
          if (shared) expect(text).toMatch(locale === "en" ? /do not swallow/i : /ห้ามกลืน/);
        }
        expect(graph.sourceText).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
    }
  });

  it("keeps a quantified temporal reference when the sequenced disposal begins with a modifier", () => {
    for (const modifier of ["immediately ", ""]) {
      const source = `Swish 5 mL daily for 30 seconds after taking 1 tablet at 8 am, then ${modifier}spit out`;
      for (const { input, before, member, graph } of views(source)) {
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        expect(member.schedule?.recurrence?.clocks).toBeUndefined();
        expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["swish", "take", "spit"]);
        expect(graph.actions[0].args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Duration, quantity: expect.objectContaining({ value: 30, unit: "s" })
        }));
        expect(graph.actions[1].args).toEqual(expect.arrayContaining([
          expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: expect.objectContaining({ value: 1, unit: "tab" }) }),
          expect.objectContaining({ role: AdviceArgumentRole.Time, normalized: "08:00:00" })
        ]));
        expect(graph.actions[2].args.some(arg => arg.conceptId === "immediacy")).toBe(Boolean(modifier));
        expect(graph.relations).toEqual(expect.arrayContaining([
          expect.objectContaining({ kind: AdviceRelation.After, fromActionIndex: 0, toActionIndex: 1 }),
          expect.objectContaining({ kind: AdviceRelation.Then, fromActionIndex: 0, toActionIndex: 2 })
        ]));
        for (const locale of ["en", "th"] as const) {
          const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
          expect(text).toContain("5");
          expect(text).toContain("30");
          if (modifier) expect(text).toMatch(locale === "en" ? /spit out immediately/i : /บ้วนทิ้งทันที/);
        }
        expect(graph.sourceText).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
    }
  });
});
