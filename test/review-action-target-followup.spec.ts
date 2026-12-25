import { medicationAmountAt } from "../src/hpsg/quantity-lexicon";
import { lexInput } from "../src/lexer/lex";
import { describe, expect, it } from "vitest";
import { attachInstructionGraphPrimaryConditions, translatedArgumentConcept, type InstructionGraphPrimaryCondition } from "../src/instruction-graph";
import {
  AdviceArgumentRole, AdviceForce, RouteCode, AdvicePolarity, AdviceRelation, EventTiming, FhirPeriodUnit,
  calculateTotalUnits, evaluateMedicationCondition, formatSigBatch, formatSig, hasUntranslatedText, importCanonicalCourse,
  nextDueDoses, nextDueDosesDetailed, parseInstructionActions, parseSig, realizeInstructionGraph, toFhirR5Dosages, toDosageDetails,
  getBodySiteAdministrationTargetCount, getAdviceLocaleAdapter, registerAdviceLocaleAdapter,
  getInstructionActionLocaleAdapter, registerInstructionActionLocaleAdapter,
  combineMultilingualDosages, projectCanonicalCourse, compareDosages, withPrimitiveTranslation,
  type CanonicalCourse, type CanonicalInstructionGraph, type FhirCoding,
  type AdviceFrame, type FhirDosage, type ParseOptions
} from "../src/index";

import { buildConditionExtension, isModeledConditionExtension, buildInstructionGraphExtension } from "../src/instruction-graph-fhir";
import { canonicalChoiceSelected } from "../src/canonical/course";
import { collectiveDoseWarning } from "../src/instruction-action-locale-adapter";
import { bodySiteTextWithInheritedLaterality, siteLabelKeepingSource } from "../src/body-site-target";
import { explicitDoseLexicalEnd } from "../src/hpsg/rules/core-rules";
import { canonicalFromFhir, canonicalToFhir, parserStateFromFhir } from "../src/fhir";
import { frameWithCanonicalPrimaryContext } from "../src/instruction-graph-ownership";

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
          if (shared && immediate) expect(text).toMatch(locale === "en"
            ? /\bdo not swallow\b[^.;]*\bimmediately\b/iu : /ห้ามกลืน[^.;]*ทันที/u);
          if (!shared) {
            expect.soft(text).toMatch(locale === "en"
              ? /(?:^|[.;]\s*|\bthen\s+|\bor\s+)(?:immediately\s+swallow\b[^.;]*|swallow\b[^.;]*\bimmediately\b)/iu
              : /(?:^|[.;]\s*|จากนั้น|หรือ)\s*กลืน[^.;]*ทันที/u);
            expect.soft(text).not.toMatch(locale === "en" ? /\bdo not swallow\b/iu : /(?:ห้าม|อย่า|ไม่)กลืน/u);
          }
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
          expect(text).toMatch(locale === "en"
            ? /\bswish\s+5\s*mL\b/iu
            : /กลั้วปาก\s*(?:ครั้งละ\s*)?5\s*(?:มิลลิลิตร|มล\.?)/u);
          expect(text).toContain("30");
          expect(text).toMatch(locale === "en"
            ? /(?:after taking 1 tablet at (?:08:00|8:00 am|8 am)|taking 1 tablet at (?:08:00|8:00 am|8 am);\s*then swish 5 mL for 30 seconds)/iu
            : /(?:หลัง(?:จาก)?รับประทาน(?:ยา)?\s*(?:ครั้งละ\s*)?1\s*เม็ด\s*เวลา\s*08:00|รับประทาน\s*1\s*เม็ด\s*เวลา\s*08:00(?::00)?\s*จากนั้นกลั้วปาก\s*5\s*มิลลิลิตร\s*นาน\s*30\s*วินาที)/u);
          expect(text).toMatch(locale === "en"
            ? /\bswish\b[\s\S]*\bthen\s+(?:immediately\s+)?spit out\b/iu
            : /กลั้วปาก[\s\S]*(?:จากนั้น|แล้ว)\s*บ้วนทิ้ง/u);
          if (!modifier) expect(text).not.toMatch(locale === "en" ? /\bimmediately\b/iu : /ทันที/u);
          if (modifier) expect(text).toMatch(locale === "en" ? /spit out immediately/i : /บ้วนทิ้งทันที/);
        }
        expect(graph.sourceText).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
    }
  });
});


describe("FULL6203456970 selected advice owners", () => {
  it("renders every selected Material while retaining its own relation and complete Time", () => {
    for (const source of [
      "Sprinkle the granules with breakfast, in applesauce",
      "Sprinkle the granules with breakfast, in applesauce with a little water"
    ]) {
      const multiple = source.endsWith("with a little water");
      for (const { input, before, member, graph } of views(source)) {
        expect(member.amounts).toBeUndefined();
        expect(member.schedule?.recurrence).toBeUndefined();
        const action = graph.actions[0];
        expect(action.predicate.lemma).toBe("sprinkle");
        expect(action.args.filter(arg => arg.role === AdviceArgumentRole.Material).map(arg => ({
          text: arg.text, relation: arg.relation
        }))).toEqual(multiple ? [
          { text: "applesauce", relation: AdviceRelation.In },
          { text: "a little water", relation: AdviceRelation.With }
        ] : [{ text: "applesauce", relation: AdviceRelation.In }]);
        expect(action.args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Time, normalized: "CM", relation: AdviceRelation.With
        }));
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(en).toBe(multiple
          ? "Sprinkle the granules in applesauce with a little water with breakfast."
          : "Sprinkle the granules in applesauce with breakfast.");
        for (const locale of ["en", "th"]) {
          const text = realizeInstructionGraph(graph, locale) ?? "";
          expect(text).toContain("applesauce");
          if (multiple) expect(text).toContain("a little water");
        }
        expect(graph.sourceText).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
    }
  });

  it("renders selected Contact urgency without changing the plain Contact control", () => {
    for (const source of ["Urgently contact the clinic", "Contact the clinic"]) {
      const urgent = source.startsWith("Urgently");
      for (const { input, before, member, graph } of views(source)) {
        expect(member.amounts).toBeUndefined();
        expect(member.schedule?.recurrence).toBeUndefined();
        expect(graph.actions[0].predicate.lemma).toBe("contact");
        expect(graph.actions[0].args.filter(arg => arg.role === AdviceArgumentRole.Manner))
          .toMatchObject(urgent ? [{ conceptId: "urgency" }] : []);
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toBe(urgent ? "Contact the clinic urgently." : "Contact the clinic.");
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .toBe(urgent ? "ติดต่อคลินิกโดยด่วน." : "ติดต่อคลินิก.");
        expect(JSON.stringify(input)).toBe(before);
      }
    }
  });

  it("keeps all coordinated prohibitions when the last daughter has a bare preposed modifier", () => {
    for (const source of [
      "Do not crush, chew, or immediately swallow the tablet",
      "Do not crush, chew, or swallow the tablets"
    ]) {
      const immediate = source.indexOf("immediately") >= 0;
      for (const { input, before, member, graph } of views(source)) {
        expect(member.amounts).toBeUndefined();
        expect(member.schedule?.recurrence).toBeUndefined();
        expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["crush", "chew", "swallow"]);
        expect(graph.actions.map(action => action.polarity)).toEqual([
          AdvicePolarity.Negate, AdvicePolarity.Negate, AdvicePolarity.Negate
        ]);
        const times = graph.actions.map(action => action.args.filter(arg => arg.role === AdviceArgumentRole.Time));
        expect(times[0]).toEqual([]); expect(times[1]).toEqual([]);
        expect(times[2]).toMatchObject(immediate ? [{ conceptId: "immediacy" }] : []);
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(en.match(/do not/gi)).toHaveLength(3);
        expect(th.match(/ห้าม/g)).toHaveLength(3);
        expect(en.toLowerCase().match(/\b(?:do not )?(?:crush|chew|swallow)\b/gu))
          .toEqual(["do not crush", "do not chew", "do not swallow"]);
        expect(th.match(/(?:ห้าม)?(?:บด|เคี้ยว|กลืน)/gu)).toEqual(["ห้ามบด", "ห้ามเคี้ยว", "ห้ามกลืน"]);
        expect(en.match(/immediately/g) ?? []).toHaveLength(immediate ? 1 : 0);
        expect(th.match(/ทันที/g) ?? []).toHaveLength(immediate ? 1 : 0);
        if (immediate) {
          expect(en).toMatch(/do not swallow(?:(?!do not|[;.]).)*immediately/iu);
          expect(th).toMatch(/ห้ามกลืน(?:(?!ห้าม|[;.]).)*ทันที/u);
        }
        expect(graph.sourceText).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
    }
  });

  it("retains one patch Amount without a duplicate quantity-only Object in the public graph", () => {
    const source = "แปะ 1 แผ่น";
    const actions = parseInstructionActions(source), saved = JSON.stringify(actions);
    expect(actions).toHaveLength(1);
    expect(actions[0].args.filter(arg => arg.role === AdviceArgumentRole.Amount))
      .toMatchObject([{ quantity: { value: 1, unit: "patch" } }]);
    expect(actions[0].args.filter(arg => arg.role === AdviceArgumentRole.Object)).toEqual([]);
    const graph = { sourceText: source, actions };
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    const inputs = [parsed.meta.canonical.course!,
      fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)];
    for (const locale of ["en", "th"]) {
      expect((realizeInstructionGraph(graph, locale) ?? "").match(/1/g)).toHaveLength(1);
      for (const input of inputs) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        expect(course.stages).toHaveLength(1);
        expect(course.stages[0].administrations).toHaveLength(1);
        const member = course.stages[0].administrations[0];
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "patch" });
        expect(member.schedule?.recurrence).toBeUndefined();
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" }).match(/1/g)).toHaveLength(1);
        expect(course.instruction).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
    }
    expect(JSON.stringify(actions)).toBe(saved);
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("keeps bare Suck as the ordinary administration technique", () => {
    const actions = parseInstructionActions("Suck");
    expect(actions[0].predicate.lemma).toBe("suck");
    expect(actions[0].predicate.semanticClass).not.toBe("repeat");
    expect(actions[0].predicate.semanticComponents?.some(part => part.role === "operation")).toBeFalsy();
    const parsed = parseSig("Suck");
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.method?.coding?.[0].code).toBe("764498003");
      expect(member.amounts).toBeUndefined();
      expect(member.schedule?.recurrence).toBeUndefined();
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("retains the Suck technique in the registered repeated form and leaves generic Repeat generic", () => {
    const generated = formatSig(parseSig("อมซ้ำ").meta.canonical.course!, "long", { locale: "en", realizationMode: "normalized" });
    for (const source of ["อมซ้ำ", generated, "ทำซ้ำ"]) {
      const technique = source !== "ทำซ้ำ";
      for (const { input, before, member, graph } of views(source)) {
        expect(member.amounts).toBeUndefined();
        expect(member.schedule?.recurrence).toBeUndefined();
        const action = graph.actions[0];
        expect(action.predicate.semanticClass).toBe("repeat");
        if (technique) {
          expect(action.predicate.semanticComponents).toEqual(expect.arrayContaining([
            expect.objectContaining({ role: "operation", coding: expect.objectContaining({ code: "C47886" }) }),
            expect.objectContaining({ role: "technique", coding: expect.objectContaining({ code: "764498003" }) })
          ]));
        } else {
          expect(action.predicate.lemma).toBe("repeat");
          expect(action.predicate.semanticComponents?.some(part => part.role === "technique")).toBeFalsy();
        }
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toBe(technique ? "Suck again." : "Repeat.");
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .toBe(technique ? "อมซ้ำ." : "ทำซ้ำ.");
        expect(graph.sourceText).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
    }
  });
});

describe("registered progressive state and preparation restrictions", () => {
  it("retains the known chest-pain condition under a progressive state lead", () => {
    for (const state of ["you are having chest pain", "you have chest pain"]) {
      const source = "Hold the dose if " + state;
      for (const { input, before, member, graph } of views(source)) {
        expect(member.amounts).toBeUndefined();
        expect(member.schedule?.recurrence).toBeUndefined();
        expect(graph.actions).toHaveLength(1);
        expect(graph.actions[0].predicate.semanticClass).toBe("withhold-administration");
        expect(graph.relations).toMatchObject([{
          kind: AdviceRelation.If, toActionIndex: 0,
          condition: { text: state, coding: { system: "http://snomed.info/sct", code: "29857009" } }
        }]);
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(state);
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ถ้าเจ็บหน้าอก");
        expect(graph.sourceText).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
    }
  });

  it("retains a negative preparation accompaniment after its selected Time and vehicle", () => {
    for (const [tail, relation, material] of [
      ["without added sugar", AdviceRelation.Without, "added sugar"],
      ["with a little water", AdviceRelation.With, "a little water"]
    ] as const) {
      const source = "Sprinkle the granules with breakfast, in applesauce " + tail;
      for (const { input, before, member, graph } of views(source)) {
        expect(member.amounts).toBeUndefined();
        expect(member.schedule?.recurrence).toBeUndefined();
        expect(graph.actions).toHaveLength(1);
        const action = graph.actions[0];
        expect(action.predicate.lemma).toBe("sprinkle");
        expect(action.args.filter(arg => arg.role === AdviceArgumentRole.Time))
          .toMatchObject([{ normalized: "CM", relation: AdviceRelation.With }]);
        expect(action.args.filter(arg => arg.role === AdviceArgumentRole.Material))
          .toMatchObject([
            { text: "applesauce", relation: AdviceRelation.In },
            { text: material, relation }
          ]);
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(en).toContain("in applesauce " + tail);
        expect(en).toContain("with breakfast");
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(th).toContain(material);
        if (relation === AdviceRelation.Without) {
          expect(th).toMatch(/(?:without|โดยไม่(?:ใช้|มี|เติม)?)\s*added sugar\b/iu);
          expect(th).not.toMatch(/(?:without|โดยไม่(?:ใช้|มี|เติม)?)\s*applesauce\b/iu);
        } else expect(th).not.toMatch(/(?:without|โดยไม่(?:ใช้|มี|เติม)?)\s*a little water\b/iu);
        expect(graph.sourceText).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
    }
  });

  it("names the medication in the Thai morning-dose target without adding an amount", () => {
    const source = "Double the morning dose";
    for (const { input, before, member, graph } of views(source)) {
      expect(member.amounts).toBeUndefined();
      expect(member.schedule?.recurrence).toBeUndefined();
      expect(graph.actions).toHaveLength(1);
      expect(graph.actions[0].predicate.lemma).toBe("double");
      expect(graph.actions[0].args).toMatchObject([{
        role: AdviceArgumentRole.Object, text: "the morning dose", conceptId: "medication-dose",
        i18n: { en: "the morning dose", th: "ยามื้อเช้า" }
      }]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe("Double the morning dose.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe("เพิ่มเป็นสองเท่ายามื้อเช้า.");
      expect(graph.sourceText).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});

describe("preparation vehicles and modified conditional directives", () => {
  it.each([
    "Sprinkle the granules in applesauce",
    "Sprinkle the granules with breakfast, in applesauce"
  ])("retains an uncoded locative Material for %s", source => {
    for (const { input, before, member, graph } of views(source)) {
      expect(member.amounts).toBeUndefined();
      expect(member.schedule).toBeUndefined();
      expect(graph.actions).toHaveLength(1);
      const action = graph.actions[0];
      expect(action.predicate.lemma).toBe("sprinkle");
      expect(action.args.find(arg => arg.role === AdviceArgumentRole.Object)?.text).toBe("the granules");
      const material = action.args.find(arg => arg.role === AdviceArgumentRole.Material);
      expect(material).toMatchObject({
        text: "applesauce", normalized: "applesauce", relation: AdviceRelation.In,
        span: { start: source.indexOf("applesauce"), end: source.length }
      });
      expect(material?.coding).toBeUndefined();
      expect(material?.conceptId).toBeUndefined();
      const timed = source.indexOf("breakfast") >= 0;
      const time = action.args.find(arg => arg.role === AdviceArgumentRole.Time);
      if (timed) expect(time).toMatchObject({ text: "breakfast", relation: AdviceRelation.With });
      else expect(time).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(
        "Sprinkle the granules in applesauce" + (timed ? " with breakfast" : "") + "."
      );
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("applesauce");
      expect(nextDueDoses(input, {
        from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2
      })).toEqual([]);
      expect(graph.sourceText).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each(["", "immediately "])("keeps a licensed %sshould directive under its own condition", modifier => {
    const source = "Rinse your mouth if irritation persists, you should " + modifier + "contact the clinic";
    for (const { input, before, member, graph } of views(source)) {
      expect(member.amounts).toBeUndefined();
      expect(member.schedule).toBeUndefined();
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["rinse_mouth", "contact"]);
      const contactIndex = graph.actions.findIndex(action => action.predicate.lemma === "contact");
      const contact = graph.actions[contactIndex];
      expect(contact.modality).toBe("should");
      expect(graph.relations).toHaveLength(1);
      expect(graph.relations?.[0]).toMatchObject({
        kind: AdviceRelation.If, toActionIndex: contactIndex,
        condition: { text: "irritation persists", coding: { code: "257553007" }, aspect: "persists" }
      });
      const immediate = contact.args.find(arg => arg.role === AdviceArgumentRole.Time);
      if (modifier) expect(immediate).toMatchObject({
        text: "immediately", conceptId: "immediacy", coding: { code: "88694003" },
        span: { start: source.indexOf("immediately"), end: source.indexOf("immediately") + "immediately".length }
      });
      else expect(immediate).toBeUndefined();
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(english).toMatch(/Rinse mouth; if irritation persists, you should contact the clinic/i);
      if (modifier) expect(english).toContain("contact the clinic immediately");
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(thai).toContain("ถ้ายังระคายเคืองควรติดต่อคลินิก");
      if (modifier) expect(thai).toContain("ติดต่อคลินิกทันที");
      expect(nextDueDoses(input, {
        from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2
      })).toEqual([]);
      expect(graph.sourceText).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("FULL6207856110 quantified reference clock coordination", () => {
  it.each(["or", "and"] as const)("keeps %s clocks on the referenced tablet, preserving the mouthwash administration", connector => {
    const source = "Swish 5 mL daily for 30 seconds after taking 1 tablet at 8 am " + connector + " 8 pm, then spit out";
    for (const { input, before, member, graph } of views(source)) {
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
      expect(member.choice).toBeUndefined();
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["swish", "take", "spit"]);
      expect(graph.actions[0].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Duration, quantity: expect.objectContaining({ value: 30, unit: "s" })
      }));
      expect(graph.actions[1].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Amount, quantity: expect.objectContaining({ value: 1, unit: "tab" })
      }));
      const times = graph.actions[1].args.filter(arg => arg.role === AdviceArgumentRole.Time);
      if (connector === "or") {
        expect(times).toHaveLength(1);
        expect(times[0].text).toBe("8 am or 8 pm");
      } else {
        expect(times.map(arg => arg.normalized)).toEqual(["08:00:00", "20:00:00"]);
      }
      expect(graph.relations).toEqual(expect.arrayContaining([
        expect.objectContaining({ kind: AdviceRelation.After, fromActionIndex: 0, toActionIndex: 1 }),
        expect.objectContaining({ kind: AdviceRelation.Then, fromActionIndex: 0, toActionIndex: 2 })
      ]));
      const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
        frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } } };
      expect(nextDueDoses(input, { ...query, limit: 2 }))
        .toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 20, unit: "mL" });
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toContain("5");
        expect(text).toContain("30");
        const clocks = connector === "or"
          ? locale === "en" ? "8 am or 8 pm" : "(?:8 am or 8 pm|เวลา\\s*08:00(?::00)?\\s*หรือ\\s*เวลา\\s*20:00(?::00)?)"
          : locale === "en" ? "8 am and 8 pm" : "08:00(?::00)?\\s+และ\\s+(?:เวลา\\s*)?20:00(?::00)?";
        const reference = locale === "en"
          ? "(?:taking|take)\\s+(?<![\\d.])1\\s+tablet\\b[^.;]*" + clocks
          : "(?:รับประทาน|กิน)[^.;]*(?<![\\d.])1\\s*เม็ด[^.;]*" + clocks;
        // A fronted tablet reference followed by "then swish" preserves After.
        expect.soft(text).toMatch(new RegExp(locale === "en"
          ? "(?:\\bafter\\s+" + reference + "|(?:^|[.;]\\s*)" + reference + "\\s*;\\s*then\\s+swish\\b)"
          : "(?:หลัง(?:การ)?" + reference + "|(?:^|[.;]\\s*)" + reference + "\\s+จากนั้น\\s*กลั้วปาก)", "iu"));
      }
      expect(graph.sourceText).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("FULL6210084242 selected wording and configured particles", () => {
  function wireViews(frame: AdviceFrame) {
    const row: FhirDosage = { extension: [buildInstructionGraphExtension({
      sourceText: "", sourceLocale: "en", actions: [frame]
    })!] };
    return [importCanonicalCourse(fresh(row)), fresh(row), fresh(toDosageDetails([fresh(row)]))];
  }

  it("preserves each independently supplied Material through the public renderer", () => {
    const frame: AdviceFrame = { force: AdviceForce.Sequence,
      predicate: { lemma: "sprinkle", display: "Sprinkle", semanticClass: "prepare" },
      span: { start: 0, end: 0 }, sourceText: "", args: [
        { role: AdviceArgumentRole.Material, text: "applesauce", normalized: "applesauce",
          i18n: { en: "applesauce", th: "ซอสแอปเปิล" } },
        { role: AdviceArgumentRole.Material, text: "water", normalized: "water",
          i18n: { en: "water", th: "น้ำ" }, relation: AdviceRelation.With }
      ] };
    for (const input of wireViews(frame)) {
      const before = JSON.stringify(input);
      const action = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!.actions[0];
      expect(action.args.map(argument => ({ role: argument.role, text: argument.text }))).toEqual([
        { role: AdviceArgumentRole.Material, text: "applesauce" },
        { role: AdviceArgumentRole.Material, text: "water" }
      ]);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.match(/applesauce/g)).toHaveLength(1);
      expect(en.match(/water/g)).toHaveLength(1);
      expect(th.match(/ซอสแอปเปิล/g)).toHaveLength(1);
      expect(th.match(/น้ำ/g)).toHaveLength(1);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([AdviceRelation.Before, AdviceRelation.After])(
    "retains the normalized clock beside its measured %s Time", relation => {
      const frame: AdviceFrame = { force: AdviceForce.Sequence,
        predicate: { lemma: "call", display: "Call", semanticClass: "counsel" },
        span: { start: 0, end: 0 }, sourceText: "", args: [
          { role: AdviceArgumentRole.Object, text: "the clinic", normalized: "the clinic",
            i18n: { en: "the clinic", th: "คลินิก" } },
          { role: AdviceArgumentRole.Time, text: "08:00", normalized: "08:00", relation,
            quantity: { value: 15, unit: "min" } }
        ] };
      for (const input of wireViews(frame)) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        const member = course.stages[0].administrations[0];
        expect(member.schedule).toBeUndefined();
        expect(member.amounts).toBeUndefined();
        const time = member.syntax!.instructionGraph!.actions[0].args.find(argument => argument.role === AdviceArgumentRole.Time);
        expect(time).toMatchObject({ normalized: "08:00", relation, quantity: { value: 15, unit: "min" } });
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(en).toContain("15 minutes " + relation + " 08:00");
        expect(th).toContain("15 นาที" + (relation === AdviceRelation.Before ? "ก่อน" : "หลัง") + "08:00");
        expect(en.match(/08:00/g)).toHaveLength(1);
        expect(th.match(/08:00/g)).toHaveLength(1);
        expect(JSON.stringify(input)).toBe(before);
      }
    });

  it.each([true, false])("consumes only the selected configured particle declaration: %s", declaresParticle => {
    const source = "เอาแผ่นแปะออกก่อนนอน";
    const options: ParseOptions = { instructionActionMap: { "เอา": {
      code: "clinic-remove", display: "Remove", semanticClass: "procedure", procedural: true,
      argumentParser: "object-time", realizer: "object-time", i18n: { en: "Remove", th: "เอาออก" },
      coding: { system: "urn:clinic:actions", code: "remove-patch" },
      ...(declaresParticle ? { separableAliases: [{ lead: "เอา", particle: "ออก" }] } : {})
    } } };
    const savedOptions = JSON.stringify(options), parsed = parseSig(source, options), saved = JSON.stringify(parsed);
    const selected = parseInstructionActions(source, 0, options);
    expect(selected).toHaveLength(1);
    expect(selected[0].predicate.lemma).toBe("clinic-remove");
    expect(selected[0].args[0].text).toBe(declaresParticle ? "แผ่นแปะ" : "แผ่นแปะออก");
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.instruction).toBe(source);
      const action = course.stages[0].administrations[0].syntax!.instructionGraph!.actions[0];
      expect(action.predicate).toMatchObject({ lemma: "clinic-remove",
        codings: [{ system: "urn:clinic:actions", code: "remove-patch" }] });
      expect(action.args[0].text).toBe(declaresParticle ? "แผ่นแปะ" : "แผ่นแปะออก");
      expect(action.args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Time, conceptId: "bedtime", relation: AdviceRelation.Before
      }));
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }).match(/ออก/g))
        .toHaveLength(declaresParticle ? 1 : 2);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
    expect(JSON.stringify(options)).toBe(savedOptions);
  });
});

describe("FULL621052 measured clock-label ownership", () => {
  it.each([
    [AdviceRelation.Before, false], [AdviceRelation.After, false],
    [AdviceRelation.Before, true], [AdviceRelation.After, true]
  ] as const)("retains measured %s with complete wording=%s", (relation, complete) => {
    const en = complete ? "15 minutes " + relation + " 8 a.m." : "8 a.m.";
    const th = complete ? "15 นาที" + (relation === AdviceRelation.Before ? "ก่อน" : "หลัง") + "08:00" : "08:00";
    const time = { role: AdviceArgumentRole.Time, text: "08:00", normalized: "08:00",
      relation, quantity: { value: 15, unit: "min" }, i18n: { en, th } };
    const frame: AdviceFrame = { force: AdviceForce.Sequence,
      predicate: { lemma: "call", display: "Call", semanticClass: "counsel" },
      span: { start: 0, end: 0 }, sourceText: "", args: [
        { role: AdviceArgumentRole.Object, text: "the clinic", normalized: "the clinic",
          i18n: { en: "the clinic", th: "คลินิก" } }, time
      ] };
    const row: FhirDosage = { extension: [buildInstructionGraphExtension({
      sourceText: "", sourceLocale: "en", actions: [frame]
    })!] };
    for (const input of [importCanonicalCourse(fresh(row)), fresh(row), fresh(toDosageDetails([fresh(row)]))]) {
      const before = JSON.stringify(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.schedule).toBeUndefined();
      expect(member.amounts).toBeUndefined();
      expect(member.syntax!.instructionGraph!.actions[0].args.find(argument => argument.role === AdviceArgumentRole.Time))
        .toMatchObject(time);
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(english).toContain("15 minutes " + relation + " 8 a.m.");
      expect(thai).toContain("15 นาที" + (relation === AdviceRelation.Before ? "ก่อน" : "หลัง") + "08:00");
      expect(english.match(/15 minutes/g)).toHaveLength(1);
      expect(english.match(/8 a\.m\./g)).toHaveLength(1);
      expect(thai.match(/15 นาที/g)).toHaveLength(1);
      expect(thai.match(/08:00/g)).toHaveLength(1);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});

describe("FULL621052 bounded preparation and measured Time", () => {
  it.each([false, true])("bounds the Material before an independent Time=%s", hasTime => {
    const source = "Sprinkle the granules in applesauce" + (hasTime ? " before breakfast" : "");
    const direct = parseInstructionActions(source)[0];
    expect(direct.predicate.lemma).toBe("sprinkle");
    for (const value of views(source)) {
      const action = value.graph.actions.find(frame => frame.predicate.lemma === "sprinkle")!;
      const material = action.args.find(argument => argument.role === AdviceArgumentRole.Material);
      expect(material).toMatchObject({ text: "applesauce", normalized: "applesauce", relation: AdviceRelation.In,
        span: { start: source.indexOf("applesauce"), end: source.indexOf("applesauce") + "applesauce".length } });
      const times = action.args.filter(argument => argument.role === AdviceArgumentRole.Time);
      if (hasTime) expect(times).toEqual([expect.objectContaining({
        text: "breakfast", normalized: EventTiming.Breakfast, relation: AdviceRelation.Before
      })]);
      else expect(times).toEqual([]);
      expect(value.member.amounts).toBeUndefined();
      const en = formatSig(value.input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toContain("Sprinkle the granules in applesauce");
      expect(en.match(/breakfast/g) ?? []).toHaveLength(hasTime ? 1 : 0);
      const th = formatSig(value.input, "long", { locale: "th", realizationMode: "normalized" });
      if (hasTime) {
        expect.soft(en).toMatch(/\bbefore breakfast\b/iu);
        // An audited complete source fallback must retain the same relation.
        expect.soft(th).toMatch(/ก่อนอาหารเช้า|\bbefore breakfast\b/iu);
      } else expect.soft(th).not.toMatch(/อาหารเช้า|\bbreakfast\b/iu);
      expect(value.graph.sourceText).toBe(source);
      expect(JSON.stringify(value.input)).toBe(value.before);
    }
  });

  it.each([false, true])("keeps the selected clock Time separate from the ring Object with offset=%s", measured => {
    const source = "Reinsert the ring " + (measured ? "30 minutes " : "") + "before 8 am";
    const direct = parseInstructionActions(source)[0];
    expect(direct.predicate.lemma).toBe("reinsert");
    for (const value of views(source)) {
      const action = value.graph.actions.find(frame => frame.predicate.lemma === "reinsert")!;
      expect(action.args.find(argument => argument.role === AdviceArgumentRole.Object))
        .toMatchObject({ text: "the ring", normalized: "the ring" });
      const time = action.args.find(argument => argument.role === AdviceArgumentRole.Time)!;
      expect(time).toMatchObject({ relation: AdviceRelation.Before, normalized: "08:00:00" });
      if (measured) {
        expect(time.quantity).toEqual({ value: 30, unit: "min" });
        expect(time.text).toBe("30 minutes before 8 am");
        expect(time.span).toEqual({ start: source.indexOf("30"), end: source.length });
      } else expect(time.quantity).toBeUndefined();
      expect(action.args.filter(argument => argument.role === AdviceArgumentRole.Time)).toHaveLength(1);
      expect(action.args.filter(argument => argument.role === AdviceArgumentRole.Duration)).toHaveLength(0);
      expect(value.member.amounts).toBeUndefined();
      expect(value.member.schedule).toBeUndefined();
      const en = formatSig(value.input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toContain(measured ? "30 minutes before 08:00" : "before 08:00");
      expect(en.match(/30 minutes/g) ?? []).toHaveLength(measured ? 1 : 0);
      expect(value.graph.sourceText).toBe(source);
      expect(JSON.stringify(value.input)).toBe(value.before);
    }
  });
});


describe("FULL621116 Time anchors, resolution, and comma lists", () => {
  it.each([
    ["08:00:00", "08:00:00", "08:00:00", false],
    ["08:00:00", "08:00:00", "08:00:00", true],
    ["CM", "breakfast", "อาหารเช้า", false],
    ["CM", "breakfast", "อาหารเช้า", true]
  ] as const)("retains measured Before for %s (%s / %s) with complete wording=%s", (normalized, enAnchor, thAnchor, complete) => {
    const time = { role: AdviceArgumentRole.Time, text: normalized, normalized,
      relation: AdviceRelation.Before, quantity: { value: 15, unit: "min" },
      i18n: { en: complete ? "15 minutes before " + enAnchor : enAnchor,
        th: complete ? "15 นาทีก่อน" + thAnchor : thAnchor } };
    const frame: AdviceFrame = { force: AdviceForce.Sequence,
      predicate: { lemma: "call", display: "Call", semanticClass: "counsel" },
      span: { start: 0, end: 0 }, sourceText: "", args: [
        { role: AdviceArgumentRole.Object, text: "the clinic", normalized: "the clinic",
          i18n: { en: "the clinic", th: "คลินิก" } }, time
      ] };
    const row: FhirDosage = { extension: [buildInstructionGraphExtension({
      sourceText: "", sourceLocale: "en", actions: [frame]
    })!] };
    for (const input of [importCanonicalCourse(fresh(row)), fresh(row), fresh(toDosageDetails([fresh(row)]))]) {
      const before = JSON.stringify(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts).toBeUndefined();
      expect(member.schedule).toBeUndefined();
      expect(member.syntax!.instructionGraph!.actions[0].args.find(argument => argument.role === AdviceArgumentRole.Time))
        .toMatchObject(time);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toBe("Call the clinic 15 minutes before " + enAnchor + ".");
      expect(th).toBe("โทรติดต่อคลินิก15 นาทีก่อน" + thAnchor + ".");
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each(["the rash", "rash"])("retains the authored %s head while resolving its symptom", subject => {
    const source = "Continue until " + subject + " subsides";
    for (const { input, before, member, graph } of views(source)) {
      expect(member.amounts).toBeUndefined();
      expect(member.schedule).toBeUndefined();
      expect(graph.actions).toHaveLength(1);
      const action = graph.actions[0];
      expect(action.predicate.lemma).toBe("continue-treatment");
      const result = action.args.find(argument => argument.role === AdviceArgumentRole.Result);
      expect(result).toMatchObject({ text: subject + " subsides", normalized: subject + " subsides",
        relation: AdviceRelation.Until, components: [
          { role: "head", text: subject, coding: { system: "http://snomed.info/sct", code: "271807003" } },
          { role: "qualifier", text: "resolved" }
        ] });
      expect(result!.span && source.slice(result!.span.start, result!.span.end)).toBe(subject + " subsides");
      expect(result!.coding).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("until rash resolves");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("จนกว่าอาการผื่นจะหาย");
      expect(graph.sourceText).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([false, true])("keeps an interior modifier daughter in the negative comma list: %s", immediate => {
    const source = "Do not suck, crush, " + (immediate ? "immediately " : "") + "chew, or swallow the tablet";
    const direct = parseInstructionActions(source);
    expect(direct.map(action => action.predicate.lemma)).toEqual(["suck", "crush", "chew", "swallow"]);
    expect(direct.map(action => action.polarity)).toEqual(Array(4).fill(AdvicePolarity.Negate));
    for (const { input, before, member, graph } of views(source)) {
      expect(member.amounts).toBeUndefined();
      expect(member.schedule).toBeUndefined();
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["suck", "crush", "chew", "swallow"]);
      expect(graph.actions.map(action => action.polarity)).toEqual(Array(4).fill(AdvicePolarity.Negate));
      const times = graph.actions.map(action => action.args.filter(argument => argument.role === AdviceArgumentRole.Time));
      expect(times[0]).toEqual([]); expect(times[1]).toEqual([]); expect(times[3]).toEqual([]);
      expect(times[2]).toMatchObject(immediate ? [{ conceptId: "immediacy" }] : []);
      expect(graph.actions[3].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Object, conceptId: "medication-tablet"
      }));
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.match(/do not/gi)).toHaveLength(4);
      expect(th.match(/ห้าม/g)).toHaveLength(4);
      expect(en.match(/immediately/g) ?? []).toHaveLength(immediate ? 1 : 0);
      expect(th.match(/ทันที/g) ?? []).toHaveLength(immediate ? 1 : 0);
      if (immediate) {
        expect(en).toMatch(/do not chew(?:(?!do not|[;.]).)*immediately/iu);
        expect(th).toMatch(/ห้ามเคี้ยว(?:(?!ห้าม|[;.]).)*ทันที/u);
      }
      expect(graph.sourceText).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("FULL621167 selected reference and vehicle ownership", () => {
  it("uses the selected recognition provider for a bound medication reference", () => {
    const locale = "qmr", original = getAdviceLocaleAdapter(locale), stock = getAdviceLocaleAdapter("en");
    const labels = { en: "it", th: "ยาอ้างอิงที่เลือก" };
    const provider = { ...stock, locale, medicationConditions: { ...stock.medicationConditions!,
      medicationTargetReferences: new Map([["it", labels]]) } };
    const savedProvider = JSON.stringify([provider, Array.from(provider.medicationConditions.medicationTargetReferences)]);
    try {
      registerAdviceLocaleAdapter(provider);
      for (const selected of [true, false]) {
        const source = "Swallow the capsule whole. Do not chew it.";
        const parsed = parseSig(source, selected ? { locale } : undefined), saved = JSON.stringify(parsed);
        const inputs = [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)];
        for (const input of inputs) {
          const before = JSON.stringify(input), member = importCanonicalCourse(input).stages[0].administrations[0];
          const graph = member.syntax!.instructionGraph!;
          expect(graph.sourceText).toBe(source);
          expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["swallow", "chew"]);
          expect(graph.actions[0].args).toContainEqual(expect.objectContaining({ conceptId: "medication-capsule" }));
          expect(graph.actions[1].polarity).toBe(AdvicePolarity.Negate);
          const reference = graph.actions[1].args.find(arg => arg.role === AdviceArgumentRole.Object)!;
          expect(reference).toMatchObject({ text: "it", normalized: "it",
            i18n: { en: "it", th: selected ? labels.th : "ยานี้" } });
          expect(reference.coding).toBeUndefined();
          expect(member.additionalInstructions).toContainEqual(expect.objectContaining({
            coding: expect.arrayContaining([expect.objectContaining({
              system: "http://snomed.info/sct", code: "418693002"
            })])
          }));
          expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
            .toBe("Swallow capsule whole. Do not chew it.");
          expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
            .toBe("กลืนยาแคปซูลทั้งแคปซูล. ห้ามเคี้ยว" + (selected ? labels.th : "ยานี้") + ".");
          expect(JSON.stringify(input)).toBe(before);
        }
        expect(JSON.stringify(parsed)).toBe(saved);
      }
      const unbound = parseInstructionActions("Do not chew it.", 0, { locale })[0].args[0];
      expect(unbound).toMatchObject({ text: "it", normalized: "it" });
      expect(unbound.i18n).toBeUndefined();
      expect(JSON.stringify([provider, Array.from(provider.medicationConditions.medicationTargetReferences)]))
        .toBe(savedProvider);
    } finally {
      registerAdviceLocaleAdapter({ ...original, locale });
    }
  });

  it.each([false, true])("retains one complete alternative vehicle with configured milk=%s", configured => {
    const source = "Sprinkle the granules with milk or with water";
    const options: ParseOptions | undefined = configured ? { instructionConceptMap: {
      milk: { code: "milk-local", display: "milk", role: AdviceArgumentRole.Substance,
        coding: { system: "urn:test:vehicle", code: "milk" }, i18n: { en: "milk", th: "นม" } }
    } } : undefined;
    const parsed = parseSig(source, options), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      const graph = member.syntax!.instructionGraph!, action = graph.actions[0];
      expect(graph.actions.map(frame => frame.predicate.lemma)).toEqual(["sprinkle"]);
      expect(action.args).toHaveLength(2);
      expect(action.args[0]).toMatchObject({ role: AdviceArgumentRole.Object, text: "the granules" });
      const vehicle = action.args[1];
      expect(vehicle).toMatchObject({ text: "milk or with water", relation: AdviceRelation.With,
        span: { start: source.indexOf("milk"), end: source.length } });
      expect(vehicle.role).toBe(AdviceArgumentRole.Substance);
      expect(vehicle.i18n).toMatchObject({ en: "milk or water", th: "นมหรือน้ำ" });
      expect(vehicle.components).toEqual([
        expect.objectContaining({ role: "head", text: "milk", coding: expect.objectContaining(configured
          ? { system: "urn:test:vehicle", code: "milk" }
          : { system: "http://snomed.info/sct", code: "70813002" }) }),
        { role: "qualifier", text: "or" },
        expect.objectContaining({ role: "head", text: "water", coding: expect.objectContaining({
          system: "http://snomed.info/sct", code: "11713004"
        }) })
      ]);
      expect(member.amounts).toBeUndefined();
      expect(member.schedule).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Sprinkle the granules with milk or water.");
      // The unknown granules keep the complete authored clause as the Thai fallback.
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe(source + ".");
      expect(graph.sourceText).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("retains an opaque alternative vehicle as one whole source argument", () => {
    const source = "Sprinkle the granules with applesauce or with water";
    for (const { input, before, member, graph } of views(source)) {
      const action = graph.actions[0];
      expect(graph.actions.map(frame => frame.predicate.lemma)).toEqual(["sprinkle"]);
      expect(action.args).toHaveLength(2);
      expect(action.args[1]).toMatchObject({ role: AdviceArgumentRole.Material,
        text: "applesauce or with water", normalized: "applesauce or with water", relation: AdviceRelation.With,
        span: { start: source.indexOf("applesauce"), end: source.length } });
      expect(action.args[1].coding).toBeUndefined();
      expect(member.amounts).toBeUndefined();
      expect(member.schedule).toBeUndefined();
      for (const locale of ["en", "th"]) {
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toBe(source + ".");
        expect(formatSig(input, "short", { locale, realizationMode: "normalized" })).toBe("");
      }
      const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toThrow(/prescribed quantity per administration is missing/);
      expect(graph.sourceText).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("FULL621209 selected Time and complement preservation", () => {
  const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
    frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } } };

  it.each([
    ["08:00", "08:00:00", "08:00:00", false],
    ["08:00", "08:00:00.000", "08:00:00.000", false],
    ["08:00:00.5", "08:00:00.500", "08:00:00.500", false],
    ["08:00:30.125", "08:00:30.125", "08:00:30.125", false],
    ["08:00:30", "08:00", "08:00", true, "15 minutes before 08:00:30", "15 นาทีก่อน08:00:30"],
    ["08:00:00.5", "08:00:00.125", "08:00:00.125", true],
    ["08:00:00", "08:00", "08:00", false],
    ["08:00:30", "08:00:30", "08:00:30", false],
    ["08:00", "15 minutes before 8 a.m.", "15 นาทีก่อน08:00", true],
    ["CM", "Breakfast", "อาหารเช้า", false],
    ["CM", "breakfast", "อาหารเช้า", false],
    ["CM", "15 minutes before breakfast", "15 นาทีก่อนอาหารเช้า", true]
  ] as const)("preserves the offset with %s and supplied label %s", (normalized, en, th, complete, expectedEn?: string, expectedTh?: string) => {
    const time = { role: AdviceArgumentRole.Time, text: normalized, normalized,
      relation: AdviceRelation.Before, quantity: { value: 15, unit: "min" }, i18n: { en, th } };
    const frame: AdviceFrame = { force: AdviceForce.Sequence,
      predicate: { lemma: "call", display: "Call", semanticClass: "counsel" },
      span: { start: 0, end: 0 }, sourceText: "", args: [
        { role: AdviceArgumentRole.Object, text: "the clinic", normalized: "the clinic",
          i18n: { en: "the clinic", th: "คลินิก" } }, time
      ] };
    const row: FhirDosage = { extension: [buildInstructionGraphExtension({
      sourceText: "", sourceLocale: "en", actions: [frame]
    })!] };
    for (const input of [importCanonicalCourse(fresh(row)), fresh(row), fresh(toDosageDetails([fresh(row)]))]) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts).toBeUndefined();
      expect(member.schedule).toBeUndefined();
      expect(member.syntax!.instructionGraph!.actions[0].args[1]).toMatchObject(time);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Call the clinic " + (expectedEn ?? (complete ? en : "15 minutes before " + en)) + (en.endsWith(".") ? "" : "."));
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("โทรติดต่อคลินิก" + (expectedTh ?? (complete ? th : "15 นาทีก่อน" + th)) + ".");
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(nextDueDosesDetailed(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toThrow(/prescribed quantity per administration is missing/);
      expect(input).toStrictEqual(before);
    }
  });

  it.each(["course-first", "offset-first"] as const)(
    "retains an equal-valued Activity offset independently of its course: %s", order => {
      const sourceText = "Apply 1 g 1 day after wound cleaning for 1 day";
      const cleaning = { system: "http://ncicb.nci.nih.gov/xml/owl/EVS/Thesaurus.owl", code: "C65076", display: "Clean" };
      const courseDuration = { role: AdviceArgumentRole.Duration, text: "1 day",
        relation: AdviceRelation.For, quantity: { value: 1, unit: "d" } };
      const offset = { role: AdviceArgumentRole.Duration, text: "1 day",
        relation: AdviceRelation.After, quantity: { value: 1, unit: "d" } };
      const durations = order === "course-first" ? [courseDuration, offset] : [offset, courseDuration];
      const frame: AdviceFrame = { force: AdviceForce.Instruction,
        predicate: { lemma: "apply", semanticClass: "administration", display: "Apply", i18n: { th: "ทา" },
          codings: [{ system: "http://snomed.info/sct", code: "738991002", display: "Apply" }] },
        relation: AdviceRelation.After, args: [
          { role: AdviceArgumentRole.Amount, text: "1 g", quantity: { value: 1, unit: "g" } }, ...durations,
          { role: AdviceArgumentRole.Activity, text: "wound cleaning", relation: AdviceRelation.After, coding: cleaning }
        ], span: { start: 0, end: sourceText.length }, sourceText, sequenceIndex: 0 };
      const row: FhirDosage = {
        doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
        method: { coding: [{ system: "http://snomed.info/sct", code: "738991002" }] },
        timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
          boundsDuration: { value: 1, unit: "d" }, extension: [{
            url: "urn:ezmedicationinput:StructureDefinition:medication-timing-activity-window",
            extension: [{ url: "relation", valueCode: "after" },
              { url: "activity", valueCodeableConcept: { text: "wound cleaning", coding: [cleaning] } }]
          }] } },
        extension: [buildInstructionGraphExtension({ sourceText, sourceLocale: "en",
          primaryOwnership: { administrationActionIndex: 0 }, actions: [frame] })!]
      };
      for (const input of [importCanonicalCourse(fresh(row)), fresh(row), fresh(toDosageDetails([fresh(row)]))]) {
        const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
        expect(member.syntax!.instructionGraph!.actions[0].args.filter(arg => arg.role === AdviceArgumentRole.Duration))
          .toMatchObject(durations);
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(en).toContain("Apply 1 g 1 day after wound cleaning");
        expect(en).toContain("for 1 day");
        expect(th).toContain("1 วันหลังwound cleaning");
        expect(th).toContain("เป็นเวลา 1 วัน");
        // The course bounds supply. A clinic default cannot locate wound cleaning.
        expect(nextDueDoses(input, query)).toEqual([]);
        expect(nextDueDosesDetailed(input, query)).toEqual([]);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 1, unit: "g", quantityKind: "maximum" });
        expect(input).toStrictEqual(before);
      }
    });

  it("already retains neutral meal advice with the explicitly selected sublingual route", () => {
    const parsed = parseSig("Take 1 tablet sublingually with or after food");
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input), members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["C"], ["PC"]]);
      expect(members[0].choice).toBeDefined();
      expect(members[1].choice).toBeDefined();
      expect(members[0].choice!.groupId).toBe(members[1].choice!.groupId);
      expect(members[0].choice!.branchId).not.toBe(members[1].choice!.branchId);
      for (const member of members) {
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(member.route?.coding).toContainEqual(expect.objectContaining({ code: "37839007" }));
        expect(member.additionalInstructions).toContainEqual(expect.objectContaining({
          text: "With or after food", coding: expect.arrayContaining([expect.objectContaining({ code: "311504000" })])
        }));
        expect(member.schedule?.recurrence?.frequency).toBeUndefined();
        expect(member.schedule?.recurrence?.period).toBeUndefined();
        expect(member.schedule?.recurrence?.clocks).toBeUndefined();
        const choice = member.choice!;
        expect(members.filter(other => canonicalChoiceSelected(other.choice,
          { [choice.groupId]: choice.branchId }))).toEqual([member]);
      }
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toMatch(/^Choose one: /u);
      expect(en).toContain("1 tablet sublingually");
      expect(en).toContain("With or after food.");
      expect(en).not.toContain("Take with or after food");
      expect(th).toMatch(/^เลือกอย่างใดอย่างหนึ่ง: /u);
      expect(th).toContain("1 เม็ด ใต้ลิ้น");
      expect(th).toContain("พร้อมหรือหลังอาหาร.");
      expect(th).not.toContain("รับประทานพร้อมหรือหลังอาหาร");
      expect(input).toStrictEqual(before);
    }
  });

  it("keeps mixed-governor alternative vehicles in one complete source-backed complement", () => {
    const source = "Sprinkle the granules in applesauce or with yogurt";
    for (const { input, member, graph } of views(source)) {
      const before = structuredClone(input), action = graph.actions[0];
      expect(graph.actions.map(frame => frame.predicate.lemma)).toEqual(["sprinkle"]);
      expect(action.args).toHaveLength(2);
      expect(action.args[1]).toMatchObject({ role: AdviceArgumentRole.Material,
        text: "applesauce or with yogurt", normalized: "applesauce or with yogurt", relation: AdviceRelation.In,
        span: { start: source.indexOf("applesauce"), end: source.length } });
      expect(action.args[1].coding).toBeUndefined();
      expect(member.amounts).toBeUndefined(); expect(member.schedule).toBeUndefined();
      for (const locale of ["en", "th"]) {
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toBe(source + ".");
      }
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toThrow(/prescribed quantity per administration is missing/);
      expect(graph.sourceText).toBe(source);
      expect(input).toStrictEqual(before);
    }
  });

  it.each([false, true])("keeps the final modifier-selected OR daughter structured: %s", immediate => {
    const source = "Do not crush, chew the tablet or " + (immediate ? "immediately " : "") + "swallow it";
    expect(parseInstructionActions(source).map(frame => frame.predicate.lemma)).toEqual(["crush", "chew", "swallow"]);
    for (const { input, member, graph } of views(source)) {
      const before = structuredClone(input);
      expect(graph.actions.map(frame => frame.predicate.lemma)).toEqual(["crush", "chew", "swallow"]);
      expect(graph.actions.map(frame => frame.polarity)).toEqual(Array(3).fill(AdvicePolarity.Negate));
      expect(graph.actions[1].args).toContainEqual(expect.objectContaining({ conceptId: "medication-tablet" }));
      const times = graph.actions.map(frame => frame.args.filter(arg => arg.role === AdviceArgumentRole.Time));
      expect(times[0]).toEqual([]); expect(times[1]).toEqual([]);
      expect(times[2]).toMatchObject(immediate ? [{ conceptId: "immediacy" }] : []);
      expect(member.amounts).toBeUndefined(); expect(member.schedule).toBeUndefined();
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.match(/Do not/g)).toHaveLength(3); expect(th.match(/ห้าม/g)).toHaveLength(3);
      expect(en.match(/immediately/g) ?? []).toHaveLength(immediate ? 1 : 0);
      expect(th.match(/ทันที/g) ?? []).toHaveLength(immediate ? 1 : 0);
      if (immediate) {
        expect(en).toMatch(/do not swallow(?:(?!do not|[;.]).)*immediately/iu);
        expect(th).toMatch(/ห้ามกลืน(?:(?!ห้าม|[;.]).)*ทันที/u);
      }
      expect(graph.sourceText).toBe(source); expect(input).toStrictEqual(before);
    }
  });
});

describe("FULL621260 negative measured Time ownership", () => {
  it.each(["measured", "unmeasured", "activity"] as const)("retains the complete Reinsert prohibition with %s", kind => {
    const time = kind === "activity" ? {
      role: AdviceArgumentRole.Activity, text: "exercise", normalized: "exercise", conceptId: "exercise",
      relation: AdviceRelation.Before, i18n: { en: "exercise", th: "ออกกำลังกาย" }
    } : {
      role: AdviceArgumentRole.Time, text: "08:00", normalized: "08:00", relation: AdviceRelation.Before,
      ...(kind === "measured" ? { quantity: { value: 15, unit: "min" } } : {}),
      i18n: { en: "08:00", th: "08:00" }
    };
    const frame: AdviceFrame = { force: AdviceForce.Instruction, polarity: AdvicePolarity.Negate,
      predicate: { lemma: "reinsert", display: "Reinsert", semanticClass: "manipulate" },
      relation: AdviceRelation.Before, span: { start: 0, end: 0 }, sourceText: "", args: [
        { role: AdviceArgumentRole.Object, text: "the ring", normalized: "the ring",
          i18n: { en: "the ring", th: "วงแหวน" } }, time
      ] };
    const row: FhirDosage = { extension: [buildInstructionGraphExtension({
      sourceText: "", sourceLocale: "en", actions: [frame]
    })!] };
    const saved = structuredClone(row);
    for (const input of [importCanonicalCourse(fresh(row)), fresh(row), fresh(toDosageDetails([fresh(row)]))]) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts).toBeUndefined();
      expect(member.schedule).toBeUndefined();
      expect(member.syntax!.instructionGraph!.actions[0]).toMatchObject({
        polarity: AdvicePolarity.Negate, relation: AdviceRelation.Before,
        args: expect.arrayContaining([expect.objectContaining(time)])
      });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toBe(kind === "measured" ? "Do not reinsert the ring 15 minutes before 08:00."
        : kind === "unmeasured" ? "Do not reinsert the ring before 08:00." : "Do not reinsert the ring before exercise.");
      expect(th).toBe(kind === "measured" ? "ห้ามใส่กลับวงแหวน15 นาทีก่อน08:00."
        : kind === "unmeasured" ? "ห้ามใส่กลับวงแหวนก่อน08:00." : "ห้ามใส่กลับวงแหวนก่อนออกกำลังกาย.");
      expect(nextDueDoses(input, { from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 })).toEqual([]);
      expect(input).toEqual(before);
    }
    expect(row).toEqual(saved);
  });
});


describe("FULL621755 executable Activity offset contract", () => {
  const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
    frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } } };
  it("imports a measured fresh-FHIR Activity offset without inventing an event time", () => {
    const sourceText = "Apply 1 g 1 day after wound cleaning for 1 day";
    const cleaning = { system: "http://ncicb.nci.nih.gov/xml/owl/EVS/Thesaurus.owl", code: "C65076", display: "Clean" };
    const frame: AdviceFrame = { force: AdviceForce.Instruction,
      predicate: { lemma: "apply", semanticClass: "administration", display: "Apply", i18n: { th: "ทา" },
        codings: [{ system: "http://snomed.info/sct", code: "738991002", display: "Apply" }] },
      relation: AdviceRelation.After, args: [
        { role: AdviceArgumentRole.Amount, text: "1 g", quantity: { value: 1, unit: "g" } },
        { role: AdviceArgumentRole.Duration, text: "1 day", relation: AdviceRelation.For, quantity: { value: 1, unit: "d" } },
        { role: AdviceArgumentRole.Duration, text: "1 day", relation: AdviceRelation.After, quantity: { value: 1, unit: "d" } },
        { role: AdviceArgumentRole.Activity, text: "wound cleaning", relation: AdviceRelation.After, coding: cleaning }
      ], span: { start: 0, end: sourceText.length }, sourceText, sequenceIndex: 0 };
    const row: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
      method: { coding: [{ system: "http://snomed.info/sct", code: "738991002" }] },
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
        boundsDuration: { value: 1, unit: "d" }, extension: [{
          url: "urn:ezmedicationinput:StructureDefinition:medication-timing-activity-window",
          extension: [{ url: "relation", valueCode: "after" },
            { url: "activity", valueCodeableConcept: { text: "wound cleaning", coding: [cleaning] } },
            { url: "offset", valueQuantity: { value: 1440, unit: "minutes", system: "http://unitsofmeasure.org", code: "min" } }]
        }] } },
      extension: [buildInstructionGraphExtension({ sourceText, sourceLocale: "en",
        primaryOwnership: { administrationActionIndex: 0 }, actions: [frame] })!]
    };
    const original = structuredClone(row);
    for (const input of [importCanonicalCourse(fresh(row)), fresh(row), fresh(toDosageDetails([fresh(row)]))]) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.schedule?.recurrence?.activityTiming).toContainEqual(expect.objectContaining({
        relation: "after", offset: 1440, activity: expect.objectContaining({ text: "wound cleaning", coding: cleaning })
      }));
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("Apply 1 g 1 day after wound cleaning");
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(input).toStrictEqual(before);
    }
    expect(row).toStrictEqual(original);
  });
});


describe("FULL625273 measured reference cadence punctuation", () => {
  for (const row of [
    { id: "B05 retains the measured reference with a comma before cadence", separator: ", " },
    { id: "B05 retains the measured reference without a comma before cadence", separator: " " }
  ]) it(row.id, () => {
    const source = "Swish 5 mL daily for 30 seconds after taking 1 tablet at 8 am" + row.separator + "twice daily, then spit out";
    for (const { input, before, member, graph } of views(source)) {
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
      expect(graph.actions.map(action => action.predicate.lemma)).toStrictEqual(["swish", "take", "spit"]);
      expect(hasUntranslatedText(input, "en")).toBe(false);
      expect(graph.actions[0].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Duration, quantity: expect.objectContaining({ value: 30, unit: "s" })
      }));
      expect(graph.actions[1].args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: expect.objectContaining({ value: 1, unit: "tab" }) }),
        expect.objectContaining({ role: AdviceArgumentRole.Time, normalized: "08:00:00" })
      ]));
      const cadence = graph.actions[1].args.find(argument =>
        argument.role === AdviceArgumentRole.Time && argument.text === "twice daily");
      expect(cadence).toBeDefined();
      expect(cadence?.span).toBeDefined();
      expect(source.slice(cadence!.span!.start, cadence!.span!.end)).toBe("twice daily");
      expect(graph.relations).toEqual(expect.arrayContaining([
        expect.objectContaining({ kind: AdviceRelation.After, fromActionIndex: 0, toActionIndex: 1 }),
        expect.objectContaining({ kind: AdviceRelation.Then, fromActionIndex: 0, toActionIndex: 2 })
      ]));
      const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
        timeZone: "UTC", frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } } };
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 10, unit: "mL" });
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toMatch(locale === "en"
          ? /\bswish\b(?:(?![.;]|\btak(?:e|ing)\b|\bspit\b).)*?\bfor\s+(?<![\d.])30\s+seconds\b/iu
          : /กลั้วปาก(?:(?![.;]|รับประทาน|บ้วนทิ้ง).)*?นาน\s*(?<![\d.])30\s*วินาที/u);
        const swish = text.match(locale === "en"
          ? /\bswish\b(?:(?![.;]|\btak(?:e|ing)\b|\bspit out\b).)*/iu
          : /กลั้วปาก(?:(?![.;]|รับประทาน|จากนั้น|บ้วนทิ้ง).)*/u)?.[0];
        expect(swish).toMatch(locale === "en" ? /(?<![\d.])5\s*mL\b/iu : /(?<![\d.])5\s*(?:มิลลิลิตร|มล\.?)/u);
        expect(swish).toMatch(locale === "en" ? /\bonce daily\b/iu : /วันละ(?:\s*1\s*)?ครั้ง/u);
        expect(swish).not.toMatch(/\btwice daily\b|วันละ\s*2\s*ครั้ง/iu);
        expect(text).toMatch(locale === "en" ? /\bspit out\b/iu : /บ้วนทิ้ง/u);
        if (locale === "en") {
          expect(text).not.toMatch(/\bbefore\b/iu);
          expect(text).toMatch(/\bafter\s+(?:taking|take)\b|\b(?:taking|take)\b[^;!?]*[;,]?\s*then\s+swish\b/iu);
        } else {
          expect(text).not.toContain("ก่อน");
          expect(text).toMatch(/หลัง(?:จาก)?\s*รับประทาน|รับประทาน[^;!?]*[;,]?\s*(?:จากนั้น|แล้ว)\s*กลั้วปาก/u);
        }
        const reference = text.match(locale === "en"
          ? /\b(?:taking|take)\b(?:(?!\bswish\b|\bspit\b|[;!?]).)*/iu
          : /รับประทาน(?:(?!กลั้วปาก|บ้วนทิ้ง|จากนั้น).)*/u)?.[0];
        expect(reference).toBeDefined();
        expect(reference).toMatch(locale === "en"
          ? /(?<![\d.])1\s+tablets?\b/iu : /(?<![\d.])1\s*เม็ด/u);
        expect(reference).toMatch(locale === "en"
          ? /\btwice\s+daily\b/iu : /twice\s+daily|วัน\s*ละ\s*2\s*ครั้ง/iu);
        expect(reference).toMatch(locale === "en"
          ? /(?<![\d:])0?8(?:[:.]00(?::00)?)?\s*a\.?m\.?\b/iu : /(?<![\d:])08:00(?::00)?(?![\d:])/u);
      }
      expect(graph.sourceText).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});

describe("FULL625815 clock-only withholding target", () => {
  for (const row of [
    {
      title: "I03 withholds only the selected 20:00 dose from a clock-only reference",
      source: "Take 1 tablet at 8 AM and 8 PM. If dizzy, do not take it at 8 PM"
    },
    {
      title: "I03 preserves the qualified evening reference beside its explicit clock",
      source: "Take 1 tablet at 8 AM and 8 PM. If dizzy, do not take it in the evening at 8 PM"
    }
  ]) it(row.title, () => {
    const parsed = parseSig(row.source);
    expect(parsed.warnings).toEqual([]);
    const inputs = [
      parsed.meta.canonical.course!,
      fresh(toFhirR5Dosages(parsed.fhir, parsed.course)),
      fresh(parsed.fhirNext)
    ];
    for (const input of inputs) {
      const before = structuredClone(input);
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      const members = course.stages[0].administrations;
      expect(members).toHaveLength(2);
      const morning = members.find(member => member.schedule?.recurrence?.clocks?.includes("08:00:00"));
      const evening = members.find(member => member.schedule?.recurrence?.clocks?.includes("20:00:00"));
      expect(morning?.schedule?.recurrence?.clocks).toStrictEqual(["08:00:00"]);
      expect(evening?.schedule?.recurrence?.clocks).toStrictEqual(["20:00:00"]);
      expect(morning?.predicate).toBeUndefined();
      expect(evening?.predicate).toMatchObject({
        kind: "not", condition: {
          kind: "state", name: "dizzy", expected: true,
          finding: { system: "http://snomed.info/sct", code: "404640003" }
        }
      });
      for (const member of members)
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      const graph = evening?.syntax?.instructionGraph;
      expect(graph?.relations).toContainEqual(expect.objectContaining({
        kind: AdviceRelation.If, targetBindingComplete: true
      }));
      const clock = graph?.actions[0].args.find(argument =>
        argument.role === AdviceArgumentRole.Time && argument.normalized === "20:00:00");
      expect(clock).toMatchObject({ text: "8 PM", relation: AdviceRelation.On });
      for (const dizzy of [false, true]) {
        const query = {
          from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
          timeZone: "UTC", limit: 4,
          frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } },
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { dizzy })
        };
        const expected = dizzy
          ? ["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00",
            "2027-01-03T08:00:00+00:00", "2027-01-04T08:00:00+00:00"]
          : ["2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
            "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"];
        expect(nextDueDoses(input, query)).toStrictEqual(expected);
        const detailed = nextDueDosesDetailed(input, query);
        expect(detailed.map(dose => dose.time)).toStrictEqual(expected);
        for (const dose of detailed)
          expect(dose.administration.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(calculateTotalUnits({
          dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day
        })).toStrictEqual({ totalUnits: dizzy ? 2 : 4, unit: "tab", quantityKind: "scheduled" });
      }
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).not.toBe("");
        if (locale === "en") {
          expect(text.startsWith("Take 1 tablet orally at 8:00 am.")).toBe(true);
          expect(text).toContain(row.source.includes("in the evening")
            ? "If dizzy, do not take it in the evening at 8 PM"
            : "If dizzy, do not take it at 8 PM");
          expect(text).toContain("Take 1 tablet orally at 8:00 pm unless dizziness");
        } else {
          expect(text.startsWith("รับประทานครั้งละ 1 เม็ด เวลา 08:00.")).toBe(true);
          expect(text).toMatch(/ถ้าเวียนศีรษะห้ามรับประทาน[^.;]*20:00/);
          expect(text).toContain("รับประทานครั้งละ 1 เม็ด เวลา 20:00 เว้นแต่ เวียนศีรษะ");
        }
      }
      expect(input).toStrictEqual(before);
    }
  });
});


describe("FULL626347 elapsed procedure clock ownership", () => {
  it("FULL6293349824 I14 preserves procedure limits separately from configurable BID reminders", () => {
    const source = "Rinse 10 mL for 30 seconds twice daily before 8 am and before 8 pm";
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts![0].quantity).toMatchObject({ value: 10, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
      const args = member.syntax!.instructionGraph!.actions[0].args;
      expect(args.filter(arg => arg.role === AdviceArgumentRole.Time)).toMatchObject([
        { relation: AdviceRelation.Before, normalized: "08:00:00" },
        { relation: AdviceRelation.Before, normalized: "20:00:00" }
      ]);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toMatch(/before 08:00.*before 20:00/iu);
      expect(input).toStrictEqual(before);
    }
    const plain = parseSig("Rinse 10 mL for 30 seconds twice daily");
    for (const input of [plain.meta.canonical.course!, fresh(toFhirR5Dosages(plain.fhir, plain.course)), fresh(plain.fhirNext)]) {
      const before = structuredClone(input);
      for (const clocks of [["07:30", "19:30"], ["09:00", "21:00"]]) {
        const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
          limit: 2, frequencyDefaults: { byCode: { BID: clocks }, byFrequency: { "freq:2/d": clocks } } };
        expect(nextDueDosesDetailed(input, query).map(dose => dose.time))
          .toEqual(clocks.map(clock => "2027-01-01T" + clock + ":00+00:00"));
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 20, unit: "mL" });
      }
      expect(input).toStrictEqual(before);
    }
  });

  it.each([
    ["before 8 am", ["06:00", "07:30"], ["09:00", "21:00"]],
    ["before 8 am and before 8 pm", ["07:30", "19:30"], ["09:00", "21:00"]],
    ["before 8 am and before 8 pm", ["07:30", "19:30"], ["07:30", "21:00"]],
    ["after 9 am", ["09:30", "21:00"], ["09:00", "21:00"]]
  ] as const)("checks daily rounds against the primary action's limits %s", (constraint, valid, invalid) => {
    const parsed = parseSig("Rinse 10 mL for 30 seconds twice daily " + constraint);
    const orderedAt = "2027-01-01T00:00:00Z";
    const options = (clocks: readonly string[]) => ({ orderedAt, from: orderedAt, timeZone: "UTC", limit: 2,
      frequencyDefaults: { byCode: { BID: [...clocks] }, byFrequency: { "freq:2/d": [...clocks] } } });
    for (const dosage of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      expect(nextDueDosesDetailed(dosage, options(valid)).map(d => d.time.slice(11, 16))).toEqual(valid);
      expect(calculateTotalUnits({ dosage, ...options(valid), durationValue: 1, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(20);
      const conflict = expect.objectContaining({ code: "timing-required" });
      expect(() => nextDueDosesDetailed(dosage, options(invalid))).toThrow(conflict);
      expect(() => nextDueDoses(dosage, options(invalid))).toThrow(conflict);
      expect(() => calculateTotalUnits({ dosage, ...options(invalid), durationValue: 1, durationUnit: FhirPeriodUnit.Day })).toThrow(conflict);
    }
  });

  it("updates a surviving clock's daily count after a bedtime dose replacement", () => {
    const parsed = parseSig("Take 1 tablet twice daily at 8 am and at bedtime for 1 week, then increase bedtime dose to 2 tablets");
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const stages = importCanonicalCourse(input).stages;
      const survivor = stages[1].administrations.find(member => member.schedule?.recurrence?.clocks?.length);
      expect(survivor?.schedule?.recurrence?.frequency).toBe(1);
      expect(survivor?.amounts?.[0].quantity?.value).toBe(1);
      const bedtime = stages[1].administrations.find(member => member.schedule?.recurrence?.anchors?.includes(EventTiming["Before Sleep"]));
      expect(bedtime?.amounts?.[0].quantity?.value).toBe(2);
      const successor = formatSig(input, "long", { locale: "en" }).split("Then").pop()!;
      expect(successor).not.toContain("twice daily");
      expect(successor).toMatch(/1 tablet[^;.]*at 8:00 am/i);
      expect(successor).toMatch(/2 tablets[^;.]*at bedtime/i);
    }
  });

  it("I06 retains every relative rinse clock without converting it to an absolute administration time", () => {
    const rows = [
      { source: "Rinse 10 mL for 30 seconds twice daily before 8 am and before 8 pm",
        times: ["08:00:00", "20:00:00"], text: ["8 am", "8 pm"] },
      { source: "Rinse 10 mL for 30 seconds twice daily before 8 am",
        times: ["08:00:00"], text: ["8 am"] }
    ];
    for (const row of rows) {
      const parsed = parseSig(row.source), original = structuredClone(parsed);
      expect(parsed.warnings).toStrictEqual([]);
      for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
        const before = structuredClone(input), course = importCanonicalCourse(input);
        expect(course.stages).toHaveLength(1);
        expect(course.stages[0].administrations).toHaveLength(1);
        const member = course.stages[0].administrations[0];
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
        expect(member.schedule?.recurrence?.clocks).toBeUndefined();
        const actions = member.syntax?.instructionGraph?.actions;
        expect(actions).toHaveLength(1);
        expect(actions?.[0].predicate.lemma).toBe("rinse");
        const args = actions![0].args;
        expect(args.filter(argument => argument.role === AdviceArgumentRole.Duration))
          .toMatchObject([{ text: "for 30 seconds", relation: AdviceRelation.For, quantity: { value: 30, unit: "s" } }]);
        const times = args.filter(argument => argument.role === AdviceArgumentRole.Time);
        expect(times.map(argument => ({ text: argument.text, normalized: argument.normalized, relation: argument.relation })))
          .toStrictEqual(row.times.map((normalized, index) => ({ text: row.text[index], normalized, relation: AdviceRelation.Before })));
        for (const time of times) {
          expect(time.span).toBeDefined();
          expect(row.source.slice(time.span!.start, time.span!.end)).toBe(time.text);
        }
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(en).toContain("Rinse 10 mL for 30 seconds");
        expect(en).toContain("twice daily");
        expect(th).toMatch(/ล้าง[^.;]*(?<![\d.])10\s*มิลลิลิตร/u);
        expect(th).toContain("30 วินาที");
        expect(th).toContain("วันละ 2 ครั้ง");
        expect(en).toContain(row.times.map(time => "before " + time).join(" and "));
        expect(th.replace(/\s+/gu, "")).toContain(row.times.map(time => "ก่อน" + time).join("และ"));
        if (row.times.length === 1) {
          expect(en).not.toContain("20:00");
          expect(th).not.toContain("20:00");
        }
        expect(course.instruction).toBe(row.source);
        expect(input).toStrictEqual(before);
      }
      expect(parsed).toStrictEqual(original);
    }
    // Only an unqualified BID instruction is evidence of the exact default clocks.
    const plain = parseSig("Rinse 10 mL for 30 seconds twice daily"), originalPlain = structuredClone(plain);
    expect(plain.warnings).toStrictEqual([]);
    for (const input of [plain.meta.canonical.course!, fresh(toFhirR5Dosages(plain.fhir, plain.course)), fresh(plain.fhirNext)]) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
      expect(member.syntax!.instructionGraph!.actions[0].args.filter(arg => arg.role === AdviceArgumentRole.Time))
        .toStrictEqual([]);
      for (const [clocks, expected] of [
        [["08:00", "20:00"], ["2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
          "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"]],
        [["07:00", "19:00"], ["2027-01-01T07:00:00+00:00", "2027-01-01T19:00:00+00:00",
          "2027-01-02T07:00:00+00:00", "2027-01-02T19:00:00+00:00"]]
      ]) {
        const options = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
          timeZone: "UTC", limit: 4,
          frequencyDefaults: { byCode: { BID: clocks }, byFrequency: { "freq:2/d": clocks } } };
        expect(nextDueDoses(input, options)).toStrictEqual(expected);
        const detailed = nextDueDosesDetailed(input, options);
        expect(detailed.map(dose => dose.time)).toStrictEqual(expected);
        for (const dose of detailed)
          expect(dose.administration.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toStrictEqual({ totalUnits: 40, unit: "mL", quantityKind: "scheduled" });
      }
      expect(input).toStrictEqual(before);
    }
    expect(plain).toStrictEqual(originalPlain);
  });
});

import {
  getMedicationLexerLocalePack as get628675Pack, registerMedicationLexerLocalePack as register628675Pack,
  listMedicationSurfaceSegmenters as segments628675
} from "../src/index";
import { splitMedicationScriptRuns as runs628675 } from "../src/lexer/surface-segmenter";
import { scanSurfaceTokens as scan628675 } from "../src/lexer/surface";

describe("Incremental6286757495 registered script boundaries", () => {
  it("I02 separates adjacent scripts without claiming word segmentation or changing the Thai BID dose", () => {
    const english = get628675Pack("en")!;
    const thai = segments628675().find(provider => provider.locale === "th")!;
    expect(thai).toBeDefined();
    const locale = "qxi", prior = get628675Pack(locale);
    const boundary = /[μก]/guy;
    boundary.lastIndex = 1;
    const pack = { locale, apply: english.apply };
    try {
      register628675Pack({ ...pack, scriptBoundary: boundary });
      const runs = runs628675("กμμBID");
      expect(runs.map(run => [run.text, run.offset])).toEqual([["ก", 0], ["μμ", 1], ["BID", 3]]);
      expect(runs[0].segmenter).toBe(thai);
      expect(runs[1].segmenter).toBeUndefined();
      expect(runs[2].segmenter).toBeUndefined();
      expect(scan628675(" กμμBID").map(t => [t.original, t.start, t.end]))
        .toEqual([["ก", 1, 2], ["μμ", 2, 4], ["BID", 4, 7]]);
      expect(segments628675().some(p => p.locale === locale)).toBe(false);
      expect(boundary.lastIndex).toBe(1);
      register628675Pack(pack);
      expect(runs628675("BIDμ").map(run => run.text)).toEqual(["BID", "μ"]);
      const interrupted = runs628675("ก1BID");
      expect(interrupted).toHaveLength(1);
      expect(interrupted[0].text).toBe("ก1BID");
      expect(interrupted[0].segmenter).toBe(thai);
      register628675Pack({ ...pack, scriptBoundary: /[A-Za-zÀ-ÖØ-öø-ÿ]/u });
      expect(runs628675("compriméélargiก").map(run => [run.text, run.offset]))
        .toEqual([["compriméélargi", 0], ["ก", 14]]);
      expect(scan628675("1 comprimé").map(t => [t.original, t.start, t.end]))
        .toEqual([["1", 0, 1], ["comprimé", 2, 10]]);
      register628675Pack({ ...pack, scriptBoundary: undefined });
      expect(runs628675("BIDμ").map(run => run.text)).toEqual(["BIDμ"]);
      register628675Pack({ ...english, scriptBoundary: undefined });
      expect(runs628675("กBID").map(run => run.text)).toEqual(["กBID"]);
    } finally {
      register628675Pack(prior ?? { ...pack, scriptBoundary: undefined });
      register628675Pack(english);
    }
    const source = "รับประทาน 1 เม็ดBID";
    const parsed = parseSig(source, { locale: "th" });
    expect(parsed.input).toBe(source);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const member = course.stages[0].administrations[0];
      expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});

describe("FULL6293349824 administration and observation boundaries", () => {
  it("I06 splits the prospective course from the final coordinated observation", () => {
    const condition = "if pulse is over 100 bpm or temperature is over 38 C for 2 hours";
    for (const bounded of [true, false]) {
      const source = "Give 5 mL every 6 hours " + condition + (bounded ? " for the next 2 days" : "");
      const parsed = parseSig(source);
      for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
        const before = structuredClone(input);
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
        const schedule = member.schedule?.recurrence;
        expect(schedule).toMatchObject({ period: 6, periodUnit: "h" });
        if (bounded) {
          expect(schedule?.courseLength?.value).toBe(2);
          expect(schedule?.courseLength?.code ?? schedule?.courseLength?.unit).toBe("d");
        } else expect(schedule?.courseLength).toBeUndefined();
        expect(member.predicate).toMatchObject({ kind: "any", conditions: [
          { kind: "measurement", name: "pulse", operation: "gt", value: 100, unit: "bpm" },
          { kind: "text", text: "temperature is over 38 C for 2 hours" }
        ] });
        for (const locale of ["en", "th"]) {
          const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
          expect(text).toContain("38 C for 2 hours");
          expect(text.match(locale === "en" ? /for 2 days/gu : /2\s*วัน/gu) ?? []).toHaveLength(bounded ? 1 : 0);
          if (bounded) expect(text).toContain(locale === "en" ? "every 6 hours for 2 days only if" : "ทุก 6 ชั่วโมง เป็นเวลา 2 วัน เฉพาะเมื่อ");
        }
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("I07 keeps the rinse onset distinct from the polite call's own trigger", () => {
    const source = "Rinse 10 mL twice daily for 30 seconds when pain starts, please call your doctor if bleeding continues.";
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(member.asNeeded).toBe(true);
      expect(member.syntax?.prn?.reason).toMatchObject({ triggerPhase: "onset", coding: { code: "22253000" } });
      const graph = member.syntax!.instructionGraph!;
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["rinse", "call"]);
      expect(graph.relations?.filter(edge => edge.kind === AdviceRelation.If || edge.kind === AdviceRelation.When))
        .toMatchObject([{ kind: AdviceRelation.If, toActionIndex: 1, condition: { text: "bleeding continues" } }]);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toMatch(/rinse 10 mL.*30 seconds.*twice daily.*onset of pain/iu);
      expect(en).toMatch(/(?:^|[.;,]\s*|\b(?:and|then)\s+)(?:please\s+)?call your doctor,? if bleeding continues(?=[.;]|$)/iu);
      expect(en.match(/pain/giu)).toHaveLength(1);
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toMatch(/30\s*วินาที.*เมื่อเริ่ม(?:มี)?(?:อาการ)?ปวด/u);
      expect(th).toMatch(/(?:^|[.;,]\s*|(?:และ|แล้ว|จากนั้น)\s*)(?:กรุณา)?โทร(?:ติดต่อ|หา|ปรึกษา)?(?:แพทย์|หมอ)(?:ของคุณ)?\s*(?:ถ้า|หาก)\s*(?:bleeding continues|(?:ยังมี)?เลือด(?:ออก)?(?:ต่อเนื่อง|ไม่หยุด))(?=[.;]|$)/u);
      expect(input).toStrictEqual(before);
    }
  });

  it("B01 retains the original spatial phrase when the target uses a normalized modifier", () => {
    const parsed = parseSig("Apply cream around WHOLE knee twice daily");
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.siteSpatialRelation).toMatchObject({
        sourceText: "around WHOLE knee", relationCoding: { code: "355648006" }, targetText: "whole knee"
      });
      expect(input).toStrictEqual(before);
    }
  });

  it("B02 keeps the weekday tablet inside the swish reference", () => {
    const source = "Swish 5 mL daily for 30 seconds after taking 1 tablet every Monday at 8 am, then spit out";
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.dayOfWeek).toBeUndefined();
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
      const graph = member.syntax!.instructionGraph!;
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["swish", "take", "spit"]);
      expect(graph.relations).toEqual(expect.arrayContaining([
        expect.objectContaining({ kind: AdviceRelation.After, fromActionIndex: 0, toActionIndex: 1 }),
        expect.objectContaining({ kind: AdviceRelation.Then, fromActionIndex: 0, toActionIndex: 2 })
      ]));
      expect(graph.actions[1].args.filter(arg => arg.role === AdviceArgumentRole.Time).map(arg => arg.text))
        .toEqual(["every Monday", "8 am"]);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toMatch(/^(?:Take|Taking) 1 tablet every Monday at (?:08:00|8 am);\s*then swish 5 mL for 30 seconds[^.;]*\bdaily;\s*then spit out\b/iu);
      expect(input).toStrictEqual(before);
    }
  });

  it("B07 keeps the event advice neutral for the buccal route on both alternatives", () => {
    const parsed = parseSig("Take 1 tablet buccally with or after meals");
    const rows = fresh(toFhirR5Dosages(parsed.fhir, parsed.course));
    expect(rows).toHaveLength(2);
    const components = fresh(parsed.fhirNext).step!.flatMap(step => step.component ?? []);
    expect(components.map(component => component.route?.coding?.[0]?.code)).toEqual(["54471007", "54471007"]);
    for (const row of rows) {
      expect(row.route?.coding?.[0].code).toBe("54471007");
      expect(row.additionalInstruction?.[0]).toMatchObject({ text: "With or after food", coding: [{ code: "311504000" }] });
      expect(JSON.stringify(row.additionalInstruction)).toContain("พร้อมหรือหลังอาหาร");
      expect(JSON.stringify(row.additionalInstruction)).not.toMatch(/รับประทานพร้อมหรือหลังอาหาร|Take with or after food/iu);
    }
  });
});

import { tokenize as tokens630268 } from "../src/parser";
import { ParserState as State630268 } from "../src/parser-state";
import type { HpsgClauseContext as Context630268 } from "../src/hpsg/rule-context";
import { timeOfDayRule as clockRule630268 } from "../src/hpsg/rules/timing-rules";

describe("FULL6302684421 clock and meal ownership", () => {
  function read(source: string, options?: ParseOptions) {
    const parsed = parseSig(source, options);
    return [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]
      .map(input => ({ input, members: importCanonicalCourse(input).stages.flatMap(stage => stage.administrations) }));
  }

  it("I06 keeps an Until clock on the conditional action and an At clock on the selected dose", () => {
    const prefix = "Take 1 tablet at 8 AM and 8 PM. If dizzy, do not take the dose ";
    for (const until of [true, false]) {
      const ending = until ? "until 8 PM" : "at 8 PM";
      for (const { input, members } of read(prefix + ending)) {
        expect(members.flatMap(m => m.schedule?.recurrence?.clocks ?? [])).toEqual(["08:00:00", "20:00:00"]);
        for (const m of members) expect(m.amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
        const graphs = members.map(m => m.syntax?.instructionGraph);
        expect(graphs.some(g => g?.relations?.some(edge => edge.kind === AdviceRelation.If) &&
          g.actions.some(action => action.polarity === AdvicePolarity.Negate && action.args.some(arg =>
            arg.role === AdviceArgumentRole.Time && arg.normalized === "20:00:00" &&
            arg.relation === (until ? AdviceRelation.Until : AdviceRelation.On))))).toBe(true);
        const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(text).toContain("If dizzy, do not take the dose " + ending);
        if (until) {
          for (const m of members) expect(m.predicate).toBeUndefined();
          expect(text).not.toMatch(/unless dizziness/iu);
        } else {
          expect(members).toHaveLength(2);
          expect(members[0].predicate).toBeUndefined();
          expect(members[1].predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "dizzy" } });
        }
      }
    }
  });

  it("I07 B03 counts every complete daily clock in a list and keeps alternatives separate", () => {
    const prefix = "Take 1 tablet daily at ";
    for (const [list, clocks] of [
      ["08:00, 14:00, and 20:00", ["08:00:00", "14:00:00", "20:00:00"]],
      ["08:00 and 14:00 and 20:00", ["08:00:00", "14:00:00", "20:00:00"]],
      ["08:00, 20:00", ["08:00:00", "20:00:00"]]
    ] as const) {
      for (const { members } of read(prefix + list)) {
        expect(members).toHaveLength(1);
        expect(members[0].amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(members[0].schedule?.recurrence).toMatchObject({ frequency: clocks.length, period: 1, periodUnit: "d", clocks });
      }
    }
    for (const { members } of read(prefix + "08:00 or 20:00")) {
      expect(members.map(m => m.schedule?.recurrence?.clocks)).toEqual([["08:00:00"], ["20:00:00"]]);
      expect(members[0].choice?.groupId).toBeDefined();
      expect(members[1].choice?.groupId).toBe(members[0].choice?.groupId);
      expect(members[1].choice?.branchId).not.toBe(members[0].choice?.branchId);
    }
  });

  it("B01 lets the lexical pack select dotted abbreviations without joining independent instructions", () => {
    const english = get628675Pack("en")!;
    expect(scan628675(" 8:30a.m.").map(t => [t.original, t.start, t.end])).toEqual([["8:30a.m.", 1, 9]]);
    expect(scan628675("BID.OS").map(t => t.original)).toEqual(["BID", ".", "OS"]);
    for (const { members } of read("Take 1 tablet at 8:30a.m.")) {
      expect(members[0].schedule?.recurrence?.clocks).toEqual(["08:30:00"]);
      expect(members[0].amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
    }
    const custom = { ...english, dottedAbbreviationLetter: /[αβ]/gu };
    try {
      register628675Pack(custom);
      expect(scan628675("α.β. A.B. 0.5").map(t => t.original)).toEqual(["α.β.", "A", ".", "B", ".", "0.5"]);
      register628675Pack({ locale: "en", apply: english.apply });
      expect(scan628675("α.β.").map(t => t.original)).toEqual(["α.β."]);
      const cleared = { ...custom, dottedAbbreviationLetter: undefined };
      register628675Pack(cleared);
      expect(scan628675("α.β.").map(t => t.original)).toEqual(["α", ".", "β", "."]);
    } finally {
      register628675Pack(english);
    }
  });

  it("B02 keeps a registered night feed whole while a bare night remains a daily event", () => {
    const options: ParseOptions = { instructionConceptMap: {
      "night feed": { code: "night-feed", display: "night feed", role: AdviceArgumentRole.MealState }
    } };
    for (const qualified of [true, false]) {
      const source = "Take 1 tablet every night" + (qualified ? " feed" : "");
      for (const { input, members } of read(source, options)) {
        expect(members).toHaveLength(1);
        expect(members[0].amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
        const recurrence = members[0].schedule?.recurrence;
        if (qualified) {
          expect(recurrence?.anchors).toBeUndefined();
          expect(recurrence?.frequency).toBeUndefined();
          expect(recurrence?.period).toBeUndefined();
          expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/every night feed/iu);
        } else expect(recurrence).toMatchObject({ period: 1, periodUnit: "d", anchors: ["NIGHT"] });
      }
    }
  });

  it("B04 keeps both clock limits local to the measured procedure without turning OR into AND", () => {
    for (const join of ["or", "and"]) {
      const limits = "after 7 am " + join + " before 9 pm";
      const source = "Swish 5 mL daily for 30 seconds " + limits;
      for (const { members } of read(source)) {
        expect(members).toHaveLength(1);
        const member = members[0];
        expect(member.amounts![0].quantity).toMatchObject({ value: 5, unit: "mL" });
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        expect(member.schedule?.recurrence?.clocks).toBeUndefined();
        const args = member.syntax!.instructionGraph!.actions[0].args;
        expect(args.find(a => a.role === AdviceArgumentRole.Duration)?.quantity).toMatchObject({ value: 30, unit: "s" });
        const times = args.filter(a => a.role === AdviceArgumentRole.Time);
        if (join === "or") {
          expect(times.map(a => a.text)).toEqual([limits]);
          expect(times[0].clockAlternatives).toMatchObject([
            { relation: AdviceRelation.After, time: "07:00:00" },
            { relation: AdviceRelation.Before, time: "21:00:00" }
          ]);
          for (const option of times[0].clockAlternatives!) expect(option.and ?? []).toEqual([]);
          expect(times[0].relation).toBeUndefined();
        } else expect(times).toMatchObject([
          { relation: AdviceRelation.After, normalized: "07:00:00" },
          { relation: AdviceRelation.Before, normalized: "21:00:00" }
        ]);
      }
      const tokens = tokens630268(source);
      const context: Context630268 = {
        state: new State630268(source, tokens), tokens, limit: tokens.length,
        dateSpans: [], clinicalCache: {},
        // This isolated lexical rule consumes no projection callbacks.
        deps: {} as Context630268["deps"]
      };
      for (const [hour, clock] of [["7", "07:00:00"], ["9", "21:00:00"]]) {
        const start = tokens.findIndex(token => token.original === hour);
        expect(start).toBeGreaterThan(0);
        expect(clockRule630268().match(context, start).map(sign => sign.synsem.head.schedule))
          .toMatchObject([{ attachmentClass: "procedure", timeOfDay: [clock] }]);
      }
    }
  });
});

describe("631776 independent graph meaning and registered action components", () => {
  const R = AdviceRelation, A = AdviceArgumentRole;
  const item = (sourceText: string, args: AdviceFrame["args"], warning = true): AdviceFrame => ({
    force: AdviceForce.Instruction, ...(warning ? { polarity: AdvicePolarity.Negate } : {}),
    predicate: warning ? { lemma: "drive", display: "Drive", semanticClass: "activity" }
      : { lemma: "reinsert", display: "Reinsert", semanticClass: "manipulate" },
    args, span: { start: 0, end: sourceText.length }, sourceText
  });
  type Graph = NonNullable<Parameters<typeof buildInstructionGraphExtension>[0]>;
  function inputs(graph: Graph, data: FhirDosage = {}) {
    const row: FhirDosage = { ...data, extension: [buildInstructionGraphExtension(graph)!] };
    return [importCanonicalCourse(fresh(row)), fresh(row), fresh(toDosageDetails([fresh(row)]))];
  }

  it("keeps an inline finding display even on a warning with only a bare source head", () => {
    for (const sourceText of ["", "Do not drive"]) {
      const action = item(sourceText, [{ role: A.Condition, text: "", relation: R.If,
        coding: { system: "urn:clinic", code: "orthostatic", display: "Dizziness on standing" } }]);
      for (const input of inputs({ sourceText, sourceLocale: "en", actions: [action] })) {
        const text = formatSig(input, "long", { locale: "en" });
        expect(text).toMatch(/do not drive/i);
        expect(text.match(/dizziness on standing/gi)).toHaveLength(1);
      }
    }
  });

  it("distinguishes the clock under equal measured condition offsets", () => {
    const at = (normalized: string | undefined, text = "") => inputs({ sourceText: "", sourceLocale: "en", actions: [item("", [])],
      relations: [{ kind: R.If, toActionIndex: 0, condition: { role: A.Condition, text: "dizziness" },
        conditionTiming: { role: A.Time, text, normalized, relation: R.Before,
          quantity: { value: 30, unit: "min" } } }] });
    const first = at("08:00"), later = at("10:00"), same = at("08:00:00");
    const qualified = "30 minutes before 08:00 on dialysis days";
    const typed = at("08:00", qualified), wording = at(undefined, qualified), conflict = at("10:00", qualified);
    const breakfast = at("CM"), dinner = at("CV");
    const early = at(undefined, "30 minutes before 08:00"), late = at(undefined, "30 minutes before 09:00");
    for (const [index, input] of first.entries()) {
      expect(compareDosages(typed[index], wording[index]).status).not.toBe("different");
      expect(compareDosages(conflict[index], wording[index]).status).not.toBe("equivalent");
      expect(compareDosages(input, later[index]).status).toBe("different");
      expect(compareDosages(early[index], late[index]).status).not.toBe("equivalent");
      expect(compareDosages(breakfast[index], dinner[index]).status).toBe("different");
      expect(compareDosages(input, same[index]).status).not.toBe("different");
    }
  });

  it.each([true, false])("shows unknown clock limits on communication, conditional=%s", conditional => {
    const time = { role: A.Time as const, text: conditional ? "" : "once daily", sourceExtensions: [
      { url: "beforeClockOption", _valueTime: { extension: [
        { url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown" }
      ] } }
    ] };
    const action = { ...item("", conditional ? [] : [time], false),
      predicate: { lemma: "contact", display: "Contact", semanticClass: "communicate" } };
    const graph: Graph = { sourceText: "", sourceLocale: "en", actions: [action],
      relations: conditional ? [{ kind: R.If, toActionIndex: 0,
        condition: { role: A.Condition, text: "dizziness" }, conditionTiming: time }] : [] };
    for (const input of inputs(graph)) {
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toMatch(/timing requires review/i);
      expect(text).toMatch(conditional ? /dizziness/i : /daily/i);
    }
  });

  it("retains a translated clock on a condition without scheduling the warning", () => {
    const graph: Graph = { sourceText: "", sourceLocale: "en", actions: [item("", [])],
      relations: [{ kind: R.If, toActionIndex: 0, condition: { role: A.Condition, text: "dizziness" },
        conditionTiming: { role: A.Time, text: "", i18n: { en: "08:00" } } }] };
    for (const input of inputs(graph)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.schedule).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en" })).toContain("08:00");
    }
  });

  it("retains a direct clock on the condition without scheduling the action", () => {
    for (const normalized of ["08:00:00", "08:00"]) {
      const timing = { role: A.Time, text: "", normalized };
      const graph: Graph = { sourceText: "", sourceLocale: "en", actions: [item("", [])],
        relations: [{ kind: R.If, toActionIndex: 0, condition: { role: A.Condition, text: "dizziness" },
          conditionTiming: timing }] };
      for (const input of inputs(graph)) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.syntax?.instructionGraph?.relations?.[0]?.conditionTiming).toMatchObject(timing);
        expect(member.schedule).toBeUndefined();
        expect(formatSig(input, "long", { locale: "en" }))
          .toMatch(/\bif dizziness (?:at )?0?8:00(?::00)?(?: am)?(?:[.;]|$)/iu);
      }
    }
  });

  it("retains a coded evening in the dizziness condition without scheduling the action", () => {
    const timing = { role: A.Time, text: "", normalized: "EVE" };
    const graph: Graph = { sourceText: "", sourceLocale: "en", actions: [item("", [])],
      relations: [{ kind: R.If, toActionIndex: 0, condition: { role: A.Condition, text: "dizziness" },
        conditionTiming: timing }] };
    for (const input of inputs(graph)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.syntax?.instructionGraph?.relations?.[0]?.conditionTiming).toMatchObject(timing);
      expect(member.schedule).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en" })).toMatch(/dizz\w*.*evening|evening.*dizz/i);
    }
  });

  it("preserves a window alongside its matching primary clock", () => {
    const args: AdviceFrame["args"] = [{ role: A.Time, text: "", normalized: "08:00:00",
      clockAlternatives: [{ relation: R.After, time: "07:00:00", and: [{ relation: R.Before, time: "09:00:00" }] }] }];
    const graph: Graph = { sourceText: "", sourceLocale: "en", primaryOwnership: { administrationActionIndex: 0 },
      actions: [item("", args, false)] };
    for (const input of inputs(graph, { timing: { repeat: { timeOfDay: ["08:00:00"] } } })) {
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toMatch(/after 0?7:00.*before 0?9:00/i);
      expect(text.match(/0?8:00/g)).toHaveLength(1);
    }
  });

  it.each([true, false])("requires complete typed time coverage before replay, warning %s", warning => {
    const label = warning ? "outside clinic hours" : "in the morning";
    const sourceText = (warning ? "Do not drive " : "Reinsert the ring ") + label;
    const action = item(sourceText, [{ role: A.Time, text: label, clockAlternatives: warning
      ? [{ relation: R.Before, time: "08:00:00" }, { relation: R.After, time: "20:00:00" }]
      : [{ relation: R.After, time: "07:00:00", and: [{ relation: R.Before, time: "09:00:00" }] }] }], warning);
    if (!warning) action.args.unshift({ role: A.Object, text: "the ring" });
    const graph: Graph = { sourceText, sourceLocale: "en", actions: [action] };
    for (const input of inputs(graph)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      const text = realizeInstructionGraph(member.syntax!.instructionGraph!, "en", { preferSourceText: true })!;
      expect(text.toLowerCase()).toContain(label);
      expect(text).toMatch(warning ? /before 08:00.*or after 20:00/i : /after 07:00.*and before 09:00/i);
    }
  });

  it("preserves independent warning wording when no single display owns the trigger", () => {
    const sourceText = "Do not drive until reviewed";
    for (const codings of [
      [{ system: "urn:clinic", code: "local" }],
      [{ system: "urn:clinic", code: "local", display: "First reading" },
        { system: "urn:clinic", code: "other", display: "Second reading" }]
    ]) {
      const frame = item(sourceText, [{ role: A.Condition, text: "", relation: R.If, codings }]);
      for (const input of inputs({ sourceText, sourceLocale: "en", actions: [frame] })) {
        const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
        const text = realizeInstructionGraph(graph, "en", { preferSourceText: true })!;
        expect(text).toBe(sourceText + " if unspecified");
      }
    }
  });

  it("compares a known second clock offset independently of a missing first unit", () => {
    const choices = (minutes: number) => inputs({ sourceText: "Do not drive", sourceLocale: "en", actions: [
      item("Do not drive", [{ role: A.Time, text: "before 08:00", clockAlternatives: [
        { relation: R.Before, time: "08:00:00", quantity: { value: 10 } },
        { relation: R.Before, time: "08:00:00", quantity: { value: minutes, unit: "min" } }
      ] }])
    ] });
    const options = { policy: { ordering: "preserve" } } as const;
    const left = choices(15), right = choices(30);
    for (const [index, dose] of left.entries()) {
      expect(compareDosages(dose, fresh(dose), options).status).toBe("indeterminate");
      expect(compareDosages(dose, right[index], options).status).toBe("different");
      expect(compareDosages(right[index], dose, options).status).toBe("different");
    }
  });

  it.each([undefined, "persists"] as const)("retains the standing qualifier and the SBP cutoff with aspect %s", aspect => {
    const text = "SBP < 90 mmHg", inline = "low blood pressure while standing", th = "ความดันต่ำขณะยืน";
    const sourceText = "Do not drive if " + inline;
    const action = item(sourceText, [{ role: A.Condition, relation: R.If, text: inline, i18n: { th } }]);
    const graph: Graph = { sourceText, sourceLocale: "en", actions: [action], relations: [{
      kind: R.If, text: "if " + inline, toActionIndex: 0, condition: { role: A.Condition, text, aspect,
        measurement: { kind: "measurement", name: "SBP", operation: "lt", value: 90, unit: "mmHg", text } }
    }] };
    for (const input of inputs(graph)) {
      const label = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(label).toContain(th);
      expect(label.match(/SBP < 90 mmHg/g)).toHaveLength(1);
      if (aspect) expect(label).toContain("ยัง");
    }
  });

  it("keeps a posture the normalized cutoff does not state", () => {
    const text = "SBP < 90 mmHg standing";
    const graph: Graph = { sourceText: "", sourceLocale: "en", actions: [item("", [])], relations: [{
      kind: R.If, toActionIndex: 0, condition: { role: A.Condition, text, normalized: "SBP < 90 mmHg",
        measurement: { kind: "measurement", name: "SBP", operation: "lt", value: 90, unit: "mmHg", text } }
    }] };
    for (const input of inputs(graph))
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("standing");
  });
  it("keeps medication administration route-neutral in a timed condition", () => {
    const text = "Administration of medication";
    const graph: Graph = { sourceText: "", sourceLocale: "en", actions: [item("", [])],
      relations: [{ kind: R.If, toActionIndex: 0, condition: { role: A.Condition, text: "dizziness" },
        conditionTiming: { role: A.Activity, relation: R.After, text, quantity: { value: 30, unit: "min" },
          coding: { code: "18629005", system: "http://snomed.info/sct", display: text } } }] };
    for (const input of inputs(graph)) {
      const label = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(label).toContain("30 นาทีหลังการให้ยา");
      expect(label).not.toContain("รับประทาน");
    }
  });

  it("does not collapse a mixed-unit lead to a bare clock choice", () => {
    const text = "45 minutes to 1 hour before 08:00 or after 20:00";
    const sourceText = "Do not drive " + text;
    const action = item(sourceText, [{ role: A.Time, text, span: { start: 13, end: sourceText.length }, clockAlternatives: [
      { relation: R.Before, time: "08:00:00" }, { relation: R.After, time: "20:00:00" }
    ] }]);
    for (const input of inputs({ sourceText, sourceLocale: "en", actions: [action] })) {
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("45 minutes to 1 hour");
    }
  });

  it("keeps a complete clock choice once and declines an unsupported relationless time", () => {
    const text = "before 08:00 or after 20:00";
    const sourceText = "Do not drive " + text;
    const action = item(sourceText, [{ role: A.Time, text, clockAlternatives: [
      { relation: R.Before, time: "08:00:00" }, { relation: R.After, time: "20:00:00" }
    ] }]);
    for (const input of inputs({ sourceText, sourceLocale: "en", actions: [action] })) {
      const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
      expect(realizeInstructionGraph(graph, "en", { preferSourceText: true })).toBe(sourceText);
    }
    for (const normalized of ["27:61", "08:00 ward", "unknown"]) {
      const graph: Graph = { sourceText: "", sourceLocale: "en", actions: [item("", [])],
        relations: [{ kind: R.If, toActionIndex: 0, condition: { role: A.Condition, text: "dizziness" },
          conditionTiming: { role: A.Time, text: "", normalized } }] };
      for (const input of inputs(graph)) {
        const relation = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!.relations![0];
        expect(relation.conditionTiming).toBeUndefined();
        expect(relation.sourceExtensions?.some(field => field.url === "conditionTiming")).toBe(true);
      }
    }
  });

  it("keeps the supplemental persistence qualifier uncoded", () => {
    for (const { graph } of views("1 tab po daily; stop if spotting and abdominal pain persist")) {
      const condition = graph.relations?.find(r => r.kind === R.If)?.condition;
      expect(JSON.stringify(condition)).toContain('"aspect":"persists"');
      expect(JSON.stringify(condition)).toContain('"text":"Persistence (finding)"');
      expect(JSON.stringify(condition)).not.toContain("130965009");
    }
  });

  it("requires source evidence for an oral technique on resolver-selected Double", async () => {
    const { ParserState } = await import("../src/parser-state");
    const { applyInstructionSemanticResolvers } = await import("../src/instruction-semantic-resolver");
    for (const [text, oral] of [
      ["ใช้ขนาดยาสองเท่าตามแผนของคลินิก", false],
      ["กินเพิ่มเป็นสองเท่าตามแผนของคลินิก", true],
      ["รับประทานเพิ่มเป็นสองเท่า ตามแผนของคลินิก", true],
      ["เพิ่มเป็นสองเท่า ตามแผนของคลินิก", false]
    ] as const) {
      for (const action of ["กินเพิ่มเป็นสองเท่า", "รับประทานเพิ่มเป็นสองเท่า", "double"]) {
        const state = new ParserState(text, []);
        state.primaryClause.instructionGraph = { sourceText: text, actions: [],
          opaqueSpans: [{ start: 0, end: text.length, text }] };
        applyInstructionSemanticResolvers(state, {
          instructionSemanticResolvers: request => ({ actions: [{ action, range: { start: 0, end: request.sourceText.length } }] })
        });
        const graph = state.primaryClause.instructionGraph;
        const frame = graph.actions.find(a => a.origin === "semantic-resolver");
        expect(frame?.predicate.lemma).toBe("double");
        expect(frame?.predicate.semanticComponents?.some(c => c.role === "technique" && c.coding.code === "26643006"))
          .toBe(oral);
        expect(frame?.predicate.semanticComponents?.some(c => c.role === "operation" && c.coding.code === "1305003")).toBe(true);
      }
    }
  });

  it("keeps the neutral Thai clinic instruction unrouted when a resolver selects an oral alias", () => {
    const result = parseSig("ใช้ขนาดยาสองเท่าตามแผนของคลินิก", {
      instructionSemanticResolvers: request => ({ actions: [{ action: "กินเพิ่มเป็นสองเท่า",
        range: { start: 0, end: request.sourceText.length } }] })
    });
    const frame = result.meta.canonical.clauses[0].instructionGraph?.actions.find(a => a.origin === "semantic-resolver");
    expect(frame?.predicate.lemma).toBe("double");
    for (const dosage of [result.meta.canonical.course!, fresh(result.fhir), fresh(result.fhirNext)]) {
      const text = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toMatch(/double/i);
      expect(text).not.toMatch(/by mouth/i);
    }
  });
});

const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
  timeZone: "UTC", limit: 2 };
function conditionCourseViews(course: CanonicalCourse) {
  const projected = projectCanonicalCourse(course);
  return [course, fresh(toFhirR5Dosages(projected.fhirNext)), fresh(projected.fhirNext)];
}
const preview = (input: Parameters<typeof formatSig>[0], locale: string) =>
  formatSig(input, "long", { locale, realizationMode: "normalized" });

const twiceDailyGargle = /^(?:ปัจจุบัน:\s*)?กลั้วคอ\s*10\s*มิลลิลิตร[^.;\n]*วันละ\s*2\s*ครั้ง/u;

describe("FULL621388 selected conditions and rendered audit ownership", () => {
  it.each(["unless", "if"] as const)("keeps the measured procedure's selected %s polarity", lead => {
    const source = "Gargle 10 mL BID for 30 seconds " + lead + " pain";
    const parsed = parseSig(source), saved = JSON.stringify(parsed);
    for (const input of conditionCourseViews(parsed.meta.canonical.course!)) {
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
      expect(members[0].schedule?.recurrence).toMatchObject({
        frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day
      });
      expect(Boolean(members[0].asNeeded)).toBe(lead === "if");
      if (lead === "if") {
        expect(members[0].syntax?.prn?.reason?.coding)
          .toMatchObject({ system: "http://snomed.info/sct", code: "22253000" });
        const en = preview(input, "en");
        expect(en).toMatch(/^Gargle\b[^.;]*\b(?:as needed for|if(?: you have)?) pain\b/iu);
        expect(en).not.toMatch(/\bunless\b[^.;]*\bpain\b/iu);
        const th = preview(input, "th");
        expect(th).toMatch(twiceDailyGargle);
        expect(th).toMatch(/ปวด|pain/iu);
      }
      if (lead === "unless") {
        expect(members[0].predicate).toMatchObject({
          kind: "not", condition: { kind: "state", name: "pain", expected: true, text: "pain" }
        });
        expect(preview(input, "en")).toMatch(/^Gargle 10 mL for 30 seconds twice daily unless pain\b/iu);
        const th = preview(input, "th");
        expect(th).toMatch(twiceDailyGargle);
        expect(th).toMatch(/เว้นแต่[^.]*pain/iu);
        expect(hasUntranslatedText(input, "th")).toBe(true);
        for (const pain of [false, true]) {
          const options = { ...query, evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { pain }) };
          expect(nextDueDoses(input, options)).toEqual(pain ? [] : [
            "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00"
          ]);
          expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
            .toMatchObject({ totalUnits: pain ? 0 : 40, unit: "mL", quantityKind: "scheduled" });
        }
      }
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    { tail: "in the evening after 8 PM", scheduled: "every evening at 8 PM", withheld: false },
    { tail: "in the evening at 8 PM", scheduled: "every evening at 8 PM", withheld: true },
    { tail: "after dinner", scheduled: "after dinner", withheld: true }
  ])("keeps $tail at its actual medication-target scope", ({ tail, scheduled, withheld }) => {
    const source = "Take 1 tablet " + scheduled + ". If dizzy, do not take it " + tail;
    const parsed = parseSig(source), saved = JSON.stringify(parsed);
    for (const input of conditionCourseViews(parsed.meta.canonical.course!)) {
      const before = JSON.stringify(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(Boolean(member.predicate)).toBe(withheld);
      if (withheld) expect(member.predicate).toMatchObject({
        kind: "not", condition: { kind: "state", finding: { code: "404640003" } }
      });
      if (tail === "in the evening after 8 PM") {
        expect(member.schedule?.recurrence?.clocks).toEqual(["20:00:00"]);
        expect(preview(input, "en")).toMatch(/\bif (?:you (?:are|feel) )?dizz(?:y|iness),?\s+do not take it[^.;]*after (?:8 PM|20:00)/iu);
        const options = { ...query, evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, { dizzy: true }) };
        expect(nextDueDoses(input, options)).toEqual([
          "2027-01-01T20:00:00+00:00", "2027-01-02T20:00:00+00:00"
        ]);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 2, unit: "tab" });
      }
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  const local: FhirCoding = { system: "urn:clinic:timing", code: "bedtime", display: "At bedtime" };
  const shorthand: FhirCoding = { system: "urn:ezmedicationinput:CodeSystem:timing-shorthand", code: "QHS" };
  it.each([
    { label: "local first", coding: [local, shorthand], untranslated: false },
    { label: "shorthand first", coding: [shorthand, local], untranslated: false },
    { label: "qualified shorthand", coding: [{ ...shorthand, display: "At bedtime on dialysis days" }], untranslated: true },
    { label: "shorthand only", coding: [shorthand], untranslated: false }
  ])("audits the selected timing wording with $label", ({ coding, untranslated }) => {
    const source: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { code: { coding: fresh(coding) } } };
    const saved = JSON.stringify(source);
    for (const input of conditionCourseViews(importCanonicalCourse(source))) {
      const before = JSON.stringify(input);
      const text = preview(input, "th");
      if (untranslated) expect(text).toContain("At bedtime on dialysis days");
      else { expect(text).not.toContain("At bedtime"); expect(text).toContain("ก่อนนอน"); }
      expect(hasUntranslatedText(input, "th")).toBe(untranslated);
      expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.code?.coding).toEqual(coding);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(source)).toBe(saved);
  });

  it("keeps an authored measured delay when the selected Time supplies only its anchor", () => {
    const text = "15 minutes after the first dose";
    for (const label of ["the first dose", "after the first dose", text]) {
      const graph: CanonicalInstructionGraph = { sourceLocale: "en", sourceText: "", actions: [{
        force: AdviceForce.Instruction, predicate: { lemma: "call", display: "Call", semanticClass: "communication" },
        sourceText: "", span: { start: 0, end: 0 }, args: [{ role: AdviceArgumentRole.Time, relation: AdviceRelation.After,
          text, quantity: { value: 15, unit: "min" }, i18n: { en: label, th: "ยาครั้งแรก" } }]
      }] };
      for (const input of conditionCourseViews(importCanonicalCourse([{ extension: [buildInstructionGraphExtension(graph)!] }]))) {
        const rendered = preview(input, "en").toLowerCase();
        expect(rendered).toContain(text);
        expect(preview(input, "th")).toContain(text);
        expect(rendered.match(/15/g)).toHaveLength(1);
      }
    }
  });

  it("retains a dialysis exception after a partial measured clock label", () => {
    const anchor = "15 minutes before 08:00 on Mondays", complete = anchor + " except on dialysis days";
    for (const label of [anchor, complete]) {
      const graph: CanonicalInstructionGraph = { sourceLocale: "en", sourceText: "", actions: [{
        force: AdviceForce.Instruction, predicate: { lemma: "call", display: "Call", semanticClass: "communication" },
        sourceText: "", span: { start: 0, end: 0 }, args: [{ role: AdviceArgumentRole.Time, relation: AdviceRelation.Before,
          normalized: "08:00", text: complete, quantity: { value: 15, unit: "min" }, i18n: { en: label } }]
      }] };
      for (const input of conditionCourseViews(importCanonicalCourse([{ extension: [buildInstructionGraphExtension(graph)!] }]))) {
        const rendered = preview(input, "en");
        expect(rendered).toContain(complete);
        expect(rendered.match(/15/g)).toHaveLength(1);
      }
    }
  });

  it("keeps the measured lead once with a restricted clock label", () => {
    const anchor = "08:00 only on Mondays", complete = "15 minutes before " + anchor;
    for (const label of [anchor, complete]) {
      const graph: CanonicalInstructionGraph = { sourceLocale: "en", sourceText: "", actions: [{
        force: AdviceForce.Instruction, predicate: { lemma: "call", display: "Call", semanticClass: "communication" },
        sourceText: "", span: { start: 0, end: 0 }, args: [{ role: AdviceArgumentRole.Time, relation: AdviceRelation.Before,
          normalized: "08:00", text: label, quantity: { value: 15, unit: "min" }, i18n: { en: label } }]
      }] };
      for (const input of conditionCourseViews(importCanonicalCourse([{ extension: [buildInstructionGraphExtension(graph)!] }]))) {
        const rendered = preview(input, "en");
        expect(rendered).toContain(complete);
        expect(rendered.match(/15/g)).toHaveLength(1);
      }
    }
  });

  function clinicCall(body: string, condition: NonNullable<CanonicalInstructionGraph["relations"]>[number]["condition"],
      translation?: string, retainRelation = false) {
    const call = "Call the clinic", source = call + " if " + body;
    const graph: CanonicalInstructionGraph = { sourceLocale: "en", sourceText: source,
      actions: [{ force: AdviceForce.Instruction, sourceText: call, span: { start: 0, end: call.length },
        predicate: { lemma: "call", display: "Call", semanticClass: "communication" },
        args: [{ role: AdviceArgumentRole.Object, text: "the clinic", i18n: { th: "คลินิก" } }] }],
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0, span: { start: call.length + 1, end: source.length },
        ...(retainRelation ? { text: "if " + body } : {}), condition }] };
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      extension: [buildInstructionGraphExtension(graph)!] };
    if (translation) row.additionalInstruction = [{ text: source, _text: withPrimitiveTranslation(undefined, "th", translation) }];
    return conditionCourseViews(importCanonicalCourse([fresh(row)]));
  }

  it("checks the actual Thai trigger on a translated clinic call", () => {
    for (const label of ["โทรติดต่อคลินิก", "โทรติดต่อคลินิกถ้าผื่นหรือบวม", "โทรติดต่อคลินิกถ้ามีผื่นหรือบวม"]) {
      for (const input of clinicCall("rash or swelling", { operator: "any", operands: [
        { role: AdviceArgumentRole.Condition, text: "rash", i18n: { th: "ผื่น" } },
        { role: AdviceArgumentRole.Condition, text: "swelling", i18n: { th: "บวม" } }
      ] }, label)) {
        const result = preview(input, "th");
        expect(result).toMatch(/(?:^|[.;]\s*)โทรติดต่อคลินิก\s*\(?ถ้า(?:มี)?ผื่น\s*หรือ\s*บวม\)?(?=[.;]|$)/u);
        expect(result.match(/ผื่น|บวม/gu)).toEqual(["ผื่น", "บวม"]);
        expect(hasUntranslatedText(input, "th")).toBe(false);
      }
    }
  });

  it("uses a translated display only when it owns the whole finding", () => {
    const display = "Dizziness while standing", th = "เวียนศีรษะขณะยืน";
    for (const [text, translated] of [["", true], ["", false], [display + " in AM", true]] as const) {
      const coding: FhirCoding = { system: "urn:clinic:findings", code: "dizzy", display };
      if (translated) coding._display = withPrimitiveTranslation(undefined, "th", th);
      for (const input of clinicCall(text || display, { role: AdviceArgumentRole.Condition, text, coding })) {
        expect(preview(input, "th")).toContain(text || (translated ? th : display));
        expect(hasUntranslatedText(input, "th")).toBe(!!text || !translated);
      }
    }
  });

  it("recognizes the same pressure threshold under its full name without covering another measurement", () => {
    const text = "systolic blood pressure is below 90 mmHg";
    for (const name of ["sbp", "systolic blood pressure", "diastolic blood pressure"]) {
      for (const input of clinicCall(text, { role: AdviceArgumentRole.Condition, text,
        measurement: { kind: "measurement", name, operation: "lt", value: 90, unit: "mmHg", text }
      }, undefined, true)) {
        expect(preview(input, "en").match(/90/g)).toHaveLength(name === "diastolic blood pressure" ? 2 : 1);
      }
    }
  });

  it("inflects both observation names when a plural verb closes two symptoms", () => {
    for (const body of ["headaches and nausea persist", "headaches persist and nausea persists"]) {
      for (const input of conditionCourseViews(parseSig("Take 1 tablet daily only when " + body).meta.canonical.course!)) {
        const predicate = importCanonicalCourse(input).stages[0].administrations[0].predicate!;
        for (const first of [false, true]) for (const second of [false, true])
          expect(evaluateMedicationCondition(predicate, { "headaches persist": first, "nausea persists": second }))
            .toBe(first && second);
      }
    }
  });

  it("keeps a timed guard with the selected clinic call in a longer instruction", () => {
    const source = "If dizzy, call the clinic", start = source.indexOf("call");
    const graph: CanonicalInstructionGraph = { sourceText: source, sourceLocale: "en",
      actions: [{ force: AdviceForce.Instruction, sourceText: source.slice(start), span: { start, end: source.length },
        predicate: { lemma: "call", display: "Call", semanticClass: "communication" },
        args: [{ role: AdviceArgumentRole.Object, text: "the clinic" }] }],
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: "If dizzy", span: { start: 0, end: 8 },
        condition: { role: AdviceArgumentRole.Condition, text: "dizzy" },
        conditionTiming: { role: AdviceArgumentRole.Time, text: "breakfast", normalized: "CM",
          relation: AdviceRelation.Before } }] };
    for (const selected of ["Sit down. " + source, source + ". Sit down", "Sit down. " + source + ". Rest"]) {
      const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } },
        extension: [buildInstructionGraphExtension(graph)!],
        additionalInstruction: [{ text: source, _text: withPrimitiveTranslation(undefined, "en", selected) }] };
      for (const input of conditionCourseViews(importCanonicalCourse([row]))) {
        const rendered = preview(input, "en").toLowerCase();
        expect(rendered).toMatch(/if dizzy, call the clinic\s*\([^)]*before breakfast\)/u);
        expect(rendered.match(/sit down|call the clinic|rest/gu)).toEqual(
          selected.toLowerCase().match(/sit down|call the clinic|rest/gu));
        expect(rendered.match(/breakfast/gu)).toHaveLength(1);
      }
    }
  });

  it.each([false, true])("audits actual uncoded graph condition wording, translated=%s", translated => {
    const body = "menstrual bleeding is present";
    const source = "If " + body + ", call the clinic.";
    const start = source.indexOf("call");
    const graph: CanonicalInstructionGraph = { sourceText: source, sourceLocale: "en",
      actions: [{ force: AdviceForce.Instruction,
        predicate: { lemma: "call", display: "Call", semanticClass: "communication", i18n: { th: "ติดต่อ" } },
        args: [{ role: AdviceArgumentRole.Object, text: "the clinic", i18n: { th: "คลินิก" } }],
        span: { start, end: source.length - 1 }, sourceText: "call the clinic" }],
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: "If " + body,
        span: { start: 0, end: 3 + body.length },
        condition: { role: AdviceArgumentRole.Condition, text: body, conceptId: "menstruation-present",
          span: { start: 3, end: 3 + body.length }, ...(translated ? { i18n: { th: "มีเลือดประจำเดือน" } } : {}) }
      }] };
    const sourceDose: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      extension: [buildInstructionGraphExtension(graph)!] };
    const saved = JSON.stringify(sourceDose);
    for (const input of conditionCourseViews(importCanonicalCourse(sourceDose))) {
      const before = JSON.stringify(input);
      expect(preview(input, "th")).toContain(translated ? "มีเลือดประจำเดือน" : body);
      expect(hasUntranslatedText(input, "th")).toBe(!translated);
      expect(hasUntranslatedText(input, "en")).toBe(false);
      const retained = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!.relations![0].condition!;
      expect(retained).toMatchObject({ text: body, conceptId: "menstruation-present" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(sourceDose)).toBe(saved);
  });
});


describe("complete typed conditions across fresh projections", () => {
  const dizziness = { system: "http://snomed.info/sct", code: "404640003" };
  const nausea = { ...dizziness, code: "422587007" };
  const role = AdviceArgumentRole.Condition as const;
  const name = "dizziness";
  const state = { kind: "state", text: name, name, expected: true } as const;
  type Predicate = Parameters<typeof evaluateMedicationCondition>[0];
  const course = (predicate: Predicate): CanonicalCourse => ({ kind: "course", stages: [{ administrations: [{
    kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }], predicate
  }] }] });

  it("uses the plural observation for chills with a shared persistence guard", () => {
    for (const term of ["chills", "palpitations"]) for (const body of [term + " or fever persist", term + " persist or fever persists"]) {
      const parsed = parseSig("Take 1 tablet daily only when " + body);
      for (const input of conditionCourseViews(parsed.meta.canonical.course!)) {
        const options = { ...query, frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } },
          evaluateCondition: (condition: Predicate) =>
            evaluateMedicationCondition(condition, { [term + " persist"]: true, "fever persists": false }) };
        expect(nextDueDoses(input, options)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      }
    }
  });

  it("distinguishes the observation name from an additional posture qualifier", () => {
    for (const text of [name, "dizziness while standing"]) for (const input of conditionCourseViews(course({ ...state, text, finding: dizziness }))) {
      expect(preview(input, "th")).toContain("เวียนศีรษะ");
      if (text !== name) expect(preview(input, "th")).toContain(text);
      expect(hasUntranslatedText(input, "th")).toBe(text !== name);
    }
  });

  it("keeps posture evidence beside a repeated observation coding", () => {
    const observation = (text: string) => {
      const wire = fresh(projectCanonicalCourse(course({ ...state, finding: dizziness })).fhirNext);
      wire.step![0].component![0].condition![0].details = { coding: [fresh(dizziness)], text };
      return wire;
    };
    const a = observation("dizziness while standing"), b = observation("dizziness while seated");
    expect(compareDosages(a, fresh(a)).status).toBe("equivalent");
    for (const [left, right] of [[a, b], [b, a]]) {
      expect(compareDosages(left, right).status).toBe("indeterminate");
      expect(compareDosages(left, right, { policy: { unknownContent: "exact" } }).status).toBe("different");
    }
  });

  it("compares a single registered wording Coding identically on either carrier", () => {
    const r6 = (value: Predicate) => fresh(projectCanonicalCourse(course(value)).fhirNext);
    const plain = r6(state);
    for (const coding of [{ coding: dizziness }, { codings: [dizziness] }, { codings: [dizziness, dizziness] }]) {
      const coded = r6({ ...state, wording: { role, text: name, ...coding } });
      expect(compareDosages(coded, plain).status).toBe("equivalent");
      expect(compareDosages(plain, coded).status).toBe("equivalent");
      expect(compareDosages(coded, plain, { policy: { unknownContent: "exact" } }).status).toBe("different");
    }
    const extra = r6({ ...state, wording: { role, text: name, codings: [dizziness, nausea] } });
    expect(compareDosages(extra, plain).status).toBe("indeterminate");
  });

  it("does not merge different observations carrying the same local finding", () => {
    const order = (text: string) => fresh(projectCanonicalCourse(course({
      ...state, text, name: text,
      finding: { system: "urn:clinic", code: "rash" },
      wording: { role, text }
    })).fhirNext);
    const shower = order("rash after showering"), exercise = order("rash after exercise");
    expect(importCanonicalCourse(shower).stages[0].administrations[0].predicate)
      .toMatchObject({ kind: "state", name: "rash after showering" });
    expect(compareDosages(shower, exercise).status).toBe("indeterminate");
    expect(combineMultilingualDosages({ en: shower, th: exercise }).ok).toBe(false);
    expect(combineMultilingualDosages({ th: exercise, en: shower }).ok).toBe(false);
    expect(combineMultilingualDosages({ en: shower, th: fresh(shower) }).ok).toBe(true);
  });

  it("keeps different lateralized wording codes under the same broad eye finding", () => {
    const eye = (code: string) => fresh(projectCanonicalCourse(course({ ...state, name: "eye pain", text: "eye pain",
      finding: { system: "urn:clinic", code: "eye-pain" },
      wording: { role, text: "eye pain", coding: { system: "urn:clinic", code } }
    })).fhirNext);
    const left = eye("left-eye-pain"), right = eye("right-eye-pain");
    expect(compareDosages(left, right).status).toBe("indeterminate");
    expect(compareDosages(right, left, { policy: { unknownContent: "exact" } }).status).toBe("different");
    expect(compareDosages(left, eye("left-eye-pain")).status).toBe("equivalent");
  });

  const pressure = { kind: "measurement", name: "SBP", operation: "lt", value: 90, unit: "mmHg",
    text: "SBP < 90 mmHg" } as const;
  it("resolves the registered observation only after the exact key", () => {
    expect(evaluateMedicationCondition(pressure, { "systolic blood pressure": 85 })).toBe(true);
    expect(evaluateMedicationCondition(pressure, { sbp: 94, "systolic blood pressure": 85 })).toBe(false);
    expect(evaluateMedicationCondition(pressure, { SBP: 92, sbp: 85 })).toBe(false);
    expect(evaluateMedicationCondition({ ...pressure, name: "Clinic" }, { clinic: 85 })).toBeUndefined();
  });

  it("distinguishes an omitted measurement display from an unmodeled child", () => {
    const wire = buildConditionExtension({ role, text: "pressure", measurement: { ...pressure, text: "" } });
    expect(isModeledConditionExtension(wire)).toBe(true);
    const node = wire.extension!.find(field => field.url === "measurement")!;
    node.id = "qualifier";
    expect(isModeledConditionExtension(wire)).toBe(false);
    delete node.id;
    node.extension!.push({ url: "posture", valueString: "standing" });
    expect(isModeledConditionExtension(wire)).toBe(false);
  });

  function call(condition: NonNullable<CanonicalInstructionGraph["relations"]>[number]["condition"], text?: string) {
    const graph: CanonicalInstructionGraph = { sourceLocale: "en", sourceText: "", actions: [{
      force: AdviceForce.Instruction, predicate: { lemma: "call", semanticClass: "communication", display: "Call" },
      sourceText: "", args: [], span: { start: 0, end: 0 }
    }], relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text, condition }] };
    return conditionCourseViews(importCanonicalCourse([{ extension: [buildInstructionGraphExtension(graph)!] }]));
  }

  it("preserves the posture and separately typed persistence within one OR guard", () => {
    const operands = [{ role, text: name, coding: dizziness, i18n: { th: "เวียนศีรษะ" }, aspect: "persists" as const },
      { role, text: "nausea", coding: nausea, i18n: { th: "คลื่นไส้" } }];
    const body = "if dizziness while standing or nausea";
    for (const input of call({ operator: "any", operands }, body)) {
      expect(preview(input, "th")).toContain("while standing");
      expect(preview(input, "th")).toContain("ยังเวียนศีรษะ หรือ คลื่นไส้");
      expect(preview(input, "en").match(/persists/g)).toHaveLength(1);
    }
    for (const input of call({ operator: "any", operands }, "if dizziness while standing persists or nausea"))
      expect(preview(input, "en").match(/persists/g)).toHaveLength(1);
  });

  it("retains a dialysis qualifier supplied only by the OR node once", () => {
    const operands = [{ role, text: name, coding: dizziness, i18n: { th: "เวียนศีรษะ" } },
      { role, text: "nausea", coding: nausea, i18n: { th: "คลื่นไส้" } }];
    const body = "dizziness or nausea", text = body + " after dialysis";
    const daily = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } }
    };
    const rows = [text, body, undefined].map(qualifier => {
      const graph: CanonicalInstructionGraph = { sourceLocale: "en", sourceText: "", actions: [{
        force: AdviceForce.Instruction, predicate: { lemma: "call", semanticClass: "communication", display: "Call" },
        sourceText: "", args: [], span: { start: 0, end: 0 }
      }], relations: [{ kind: AdviceRelation.If, toActionIndex: 0,
        condition: { operator: "any", operands, text: qualifier } }] };
      return [{ ...daily, extension: [buildInstructionGraphExtension(graph)!] }];
    });
    expect(compareDosages(rows[0], rows[1]).status).toBe("different");
    expect(compareDosages(rows[1], rows[2]).status).toBe("equivalent");
    for (const label of [undefined, "If " + body, "if " + text]) for (const input of call({ operator: "any", operands, text }, label)) {
      expect(preview(input, "en")).toMatch(/dizziness or nausea after dialysis/i);
      expect(preview(input, "th")).toMatch(/เวียนศีรษะ หรือ คลื่นไส้|dizziness or nausea/i);
      expect(preview(input, "en").match(/after dialysis/g)).toHaveLength(1);
      expect(preview(input, "th").match(/after dialysis/g)).toHaveLength(1);
      expect(hasUntranslatedText(input, "th")).toBe(true);
    }
    for (const input of call({ operator: "any", operands, text: body })) {
      expect(preview(input, "th")).toContain("เวียนศีรษะ หรือ คลื่นไส้");
      expect(hasUntranslatedText(input, "th")).toBe(false);
    }
  });

  it("retains the onset observation while finding the rash with its article or subject", () => {
    for (const name of ["a rash develops", "you develop a rash", "a rash occurs"]) {
      const parsed = parseSig("Take 1 tablet daily only when " + name);
      for (const input of conditionCourseViews(parsed.meta.canonical.course!)) {
        const condition = importCanonicalCourse(input).stages[0].administrations[0].predicate!;
        expect(condition).toMatchObject({ kind: "state", name, text: name,
          finding: { system: "http://snomed.info/sct", code: "271807003" }, wording: { text: name } });
        expect(evaluateMedicationCondition(condition, { rash: true, [name]: false })).toBe(false);
        expect(evaluateMedicationCondition(condition, { rash: false, [name]: true })).toBe(true);
        expect(preview(input, "en")).toContain(name);
        expect(hasUntranslatedText(input, "th")).toBe(true);
      }
    }
  });

  it("flags the retained Thai pressure abbreviation in English while allowing neutral units", () => {
    for (const unit of ["มม.ปรอท", "mmHg", "mm[Hg]"]) {
      const source = course({ ...pressure, unit, text: "SBP < 90 " + unit });
      for (const input of conditionCourseViews(source)) {
        expect(preview(input, "en")).toContain("< 90 " + unit);
        expect(hasUntranslatedText(input, "en")).toBe(unit === "มม.ปรอท");
      }
    }
  });

  it("applies persistence once to a measured trigger, including supplied wording", () => {
    for (const th of [undefined, "SBP < 90 mmHg", "ยังSBP < 90 mmHg"]) {
      for (const input of call({ role, text: pressure.text, measurement: pressure,
        aspect: "persists", ...(th ? { i18n: { th } } : {}) })) {
        const text = preview(input, "th");
        expect(text).toMatch(/ยัง\s*SBP < 90 mmHg/iu);
        expect(text.match(/ยัง/gu)).toHaveLength(1);
        expect(text.match(/90/gu)).toHaveLength(1);
        expect(preview(input, "en").match(/persists/giu)).toHaveLength(1);
      }
    }
    for (const input of call({ role, text: pressure.text, measurement: pressure })) {
      expect(preview(input, "th")).not.toContain("ยัง");
      expect(preview(input, "en")).not.toContain("persists");
    }
  });

  it("covers only the primary's own textless comparison", () => {
    for (const value of [90, 80]) {
      const coding = { system: "http://snomed.info/sct", code: "738991002", display: "Apply" };
      const text = "SBP < " + value + " mmHg";
      const graph: CanonicalInstructionGraph = {
        sourceLocale: "en", sourceText: "Apply 1 g", primaryOwnership: { administrationActionIndex: 0 },
        actions: [{ force: AdviceForce.Instruction,
          predicate: { lemma: "apply", semanticClass: "administration", display: "Apply", codings: [coding] },
          span: { start: 0, end: 9 }, sourceText: "Apply 1 g",
          args: [{ role: AdviceArgumentRole.Amount, text: "1 g", quantity: { value: 1, unit: "g" } }] }],
        relations: [{ kind: AdviceRelation.If, toActionIndex: 0,
          condition: { role, text, measurement: { ...pressure, text, value } } }]
      };
      const primaryConditions: InstructionGraphPrimaryCondition[] = [];
      realizeInstructionGraph(graph, "en", {
        omitRenderedAction: graph.actions[0],
        omitCanonicalAdministration: { ...parseSig("Apply 1 g").meta.canonical.clauses[0],
          clinicalAdjuncts: { condition: pressure } },
        primaryConditions
      });
      const label = attachInstructionGraphPrimaryConditions("Apply 1 g only if SBP < 90 mmHg.", primaryConditions, "en", true);
      expect(primaryConditions).toHaveLength(value === 90 ? 0 : 1);
      expect(label.match(/90 mmHg/gu), label).toHaveLength(1);
      expect(label.includes("80 mmHg")).toBe(value === 80);
    }
  });

  it("renders a translated pressure name with its live cutoff exactly once", () => {
    const th = "ความดันโลหิตตัวบน";
    for (const input of call({ role, text: pressure.text, measurement: pressure, i18n: { th } })) {
      expect(preview(input, "th")).toContain(th + " < 90 mmHg");
      expect(preview(input, "th").match(/90/g)).toHaveLength(1);
      expect(hasUntranslatedText(input, "th")).toBe(false);
    }
  });

  it("uses a complete translated comparison even for a locally named unit", () => {
    const text = "pain score > 7 points", th = "คะแนนความปวดมากกว่าเจ็ดคะแนน";
    const _valueString = withPrimitiveTranslation(undefined, "th", th);
    for (const input of call({ role, text: "", measurement: { kind: "measurement", name: "pain score",
      operation: "gt", unit: "points", value: 7, text }, sourceExtensions: [{ url: "measurement",
        extension: [{ url: "text", valueString: text, _valueString }] }] })) {
      expect(preview(input, "th")).toContain(th);
      expect(preview(input, "th")).not.toContain("points");
      expect(hasUntranslatedText(input, "th")).toBe(false);
    }
  });

  it("recognizes a translated complete cutoff and still qualifies a translated observation name", () => {
    for (const text of ["SBP", "SBP < 90 mmHg"]) {
      const translated = "the top blood pressure number" + (text === "SBP" ? "" : " is below ninety millimeters of mercury");
      const _valueString = withPrimitiveTranslation(undefined, "en-GB", translated);
      for (const input of call({ role, text: "", measurement: { kind: "measurement", name: "sbp",
        operation: "lt", unit: "mmHg", value: 90, text }, sourceExtensions: [{ url: "measurement",
          extension: [{ url: "text", valueString: text, _valueString }] }] })) {
        expect(preview(input, "en-GB")).toBe("Call if " + translated + (text === "SBP" ? " < 90 mmHg." : "."));
        expect(hasUntranslatedText(input, "en-GB")).toBe(false);
      }
    }
  });
});

describe("FULL621511 shared typed medication guard qualifiers", () => {
  it.each([
    { body: "a rash or itching persists", keys: ["a rash persists", "itching persists"], aspects: ["persists", "persists"], thai: "ยังมีผื่น หรือ ยังคัน" },
    { body: "rash or itching persists", keys: ["rash persists", "itching persists"], aspects: ["persists", "persists"], thai: "ยังมีผื่น หรือ ยังคัน" },
    { body: "rash or itching worsens", keys: ["rash worsens", "itching worsens"], aspects: ["worsens", "worsens"], thai: "ผื่นมากขึ้น หรือ คันมากขึ้น" },
    { body: "rash develops or itching persists", keys: ["rash develops", "itching persists"], aspects: [undefined, "persists"], thai: "rash develops หรือ ยังคัน" },
    { body: "rash or itching", keys: ["rash", "itching"], aspects: [undefined, undefined], thai: "มีผื่น หรือ คัน" }
  ])("retains qualifier scope in the shared guard for $body", ({ body, keys, aspects, thai }) => {
    const source = "Take 1 tablet daily only when " + body;
    const parsed = parseSig(source);
    for (const input of conditionCourseViews(parsed.meta.canonical.course!)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day });
      const predicate = member.predicate;
      expect(predicate).toMatchObject({ kind: "any" });
      if (predicate?.kind !== "any") throw new Error("Expected selected medication disjunction");
      expect(predicate.conditions).toHaveLength(2);
      expect(predicate.conditions.map(condition => condition.kind === "state" ? condition.wording?.aspect : undefined)).toEqual(aspects);
      for (const condition of predicate.conditions) expect(condition).toMatchObject({ kind: "state", expected: true });
      expect(predicate.conditions.map(condition => condition.kind === "state" ? condition.name : undefined)).toEqual(keys);
      for (const left of [false, true]) for (const right of [false, true]) {
        const state = { [keys[0]]: left, [keys[1]]: right };
        const options = { ...query,
          frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } },
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, state) };
        expect(nextDueDoses(input, options)).toEqual(left || right ? [
          "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
        ] : []);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: left || right ? 2 : 0, unit: "tab" });
      }
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      if (aspects[0] === "persists") expect(english).toMatch(/\brash(?: persists)? or itching persists\b/iu);
      else if (aspects[0] === "worsens") expect(english).toMatch(/\brash(?: worsens)? or itching worsens\b/iu);
      else expect(english).toContain(body);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(thai);
      if (aspects[0]) {
        expect(predicate.conditions[0]).toMatchObject({ kind: "state", text: body.split(" or ")[0] });
        const observations = { rash: true, [keys[0]]: false, [keys[1]]: false };
        expect(evaluateMedicationCondition(predicate, observations)).toBe(false);
        const options = { ...query,
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, observations) };
        expect(nextDueDoses(input, options)).toEqual([]);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 0, unit: "tab" });
      }
    }
  });
});


describe("FULL621621 counted events and complete temporal ownership", () => {
  const eventQuery = { ...query, limit: 4, eventClock: { CM: "08:00", CD: "12:00", CV: "18:00" } };
  const activityOptions = { instructionConceptMap: { physiotherapy: {
    role: AdviceArgumentRole.Activity, display: "physiotherapy",
    coding: { system: "https://example.test/procedures", code: "physiotherapy" },
    i18n: { en: "physiotherapy", th: "กายภาพบำบัด" }
  } } };
  it.each([
    { end: "physiotherapy", anchor: "coded-event" },
    { end: "physiotherapy ends", anchor: "unresolved" }
  ])("keeps an authored $anchor course end beside NEXT meal positions", ({ end, anchor }) => {
    const source = "Take 1 tablet the next day before meals until " + end;
    const parsed = parseSig(source, activityOptions);
    for (const input of conditionCourseViews(parsed.meta.canonical.course!)) {
      const course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence?.anchors).toEqual(["AC"]);
      expect(member.schedule?.recurrence?.count).toBeUndefined();
      expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(member.phaseEnd).toMatchObject({ anchor, description: "until " + end });
      expect(course.stages[0].start).toMatchObject({
        anchor: "treatment-day-start", displacement: { value: 1, unit: "d" }
      });
      const english = preview(input, "en");
      expect(english).not.toContain("for 1 day");
      expect(english).toContain("until " + end);
      expect(() => nextDueDoses(input, eventQuery)).toThrow(/requires a treatment-start offset/);
      expect(() => calculateTotalUnits({ dosage: input, ...eventQuery,
        durationValue: 3, durationUnit: FhirPeriodUnit.Day })).toThrow(/requires a treatment-start offset/);
    }
  });

  it("retains twice every meal as an authored per-event count without a daily interval", () => {
    for (const phrase of ["twice every meal", "twice per meal"]) {
      const source = "Take 1 tablet " + phrase, parsed = parseSig(source);
      for (const input of conditionCourseViews(parsed.meta.canonical.course!)) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(member.schedule?.recurrence?.frequency).toBeUndefined();
        expect(member.schedule?.recurrence?.period).toBeUndefined();
        expect(member.schedule?.recurrence?.anchors).toBeUndefined();
        for (const locale of ["en", "th"]) expect(preview(input, locale).toLowerCase()).toContain(phrase);
        expect(nextDueDoses(input, eventQuery)).toEqual([]);
        expect(() => calculateTotalUnits({ dosage: input, ...eventQuery,
          durationValue: 3, durationUnit: FhirPeriodUnit.Day })).toThrow(/no executable frequency/);
      }
    }
  });

  it("preserves the selected daily interval of a named breakfast count", () => {
    for (const connector of ["every", "per"]) {
      const parsed = parseSig("Take 1 tablet twice " + connector + " breakfast");
      for (const input of conditionCourseViews(parsed.meta.canonical.course!)) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(member.schedule?.recurrence).toMatchObject({
          frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day, anchors: ["CM"]
        });
        // One breakfast clock cannot locate two independent administrations.
        // Keep the useful authored suggestion; execution must not count one.
        expect(preview(input, "en")).toMatch(/twice daily.*breakfast/iu);
        expect(preview(input, "th")).toMatch(/วันละ 2 ครั้ง.*อาหารเช้า/u);
        expect(() => nextDueDoses(input, eventQuery))
          .toThrow(expect.objectContaining({ code: "timing-required" }));
        expect(() => nextDueDosesDetailed(input, eventQuery))
          .toThrow(expect.objectContaining({ code: "timing-required" }));
        expect(() => calculateTotalUnits({ dosage: input, ...eventQuery,
          durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toThrow(expect.objectContaining({ code: "timing-required" }));
      }
    }
  });

  it.each([
    { events: "breakfast", anchors: [["ACM"], ["PCM"]], clocks: ["08:00"], total: 2 },
    { events: "breakfast and dinner", anchors: [["ACM", "ACV"], ["PCM", "PCV"]], clocks: ["08:00", "18:00"], total: 4 }
  ])("keeps the complete $events list in both unmeasured alternatives", ({ events, anchors, clocks, total }) => {
    const source = "Take 1 tablet before or after " + events, parsed = parseSig(source);
    for (const input of conditionCourseViews(parsed.meta.canonical.course!)) {
      const course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual(anchors);
      expect(members.map(member => [member.amounts![0].quantity?.value, member.amounts![0].quantity?.unit]))
        .toEqual([[1, "tab"], [1, "tab"]]);
      expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
      expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
      for (const [memberIndex, member] of members.entries()) {
        const choice = member.choice!;
        const selectedClocks = memberIndex === 0
          ? clocks.length === 1 ? ["07:30"] : ["07:30", "17:30"]
          : clocks.length === 1 ? ["08:30"] : ["08:30", "18:30"];
        const options = { ...eventQuery, limit: clocks.length * 2,
          eventClock: { ACM: "07:30", PCM: "08:30", ACV: "17:30", PCV: "18:30" },
          alternativeChoices: { [choice.groupId]: choice.branchId } };
        expect(nextDueDoses(input, options)).toEqual([1, 2].flatMap(day =>
          selectedClocks.map(clock => "2027-01-0" + day + "T" + clock + ":00+00:00")));
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: total, unit: "tab" });
      }
      for (const locale of ["en", "th"]) {
        const text = preview(input, locale);
        expect(text).toContain(locale === "en" ? "before breakfast" : "ก่อนอาหารเช้า");
        expect(text).toContain(locale === "en" ? "after breakfast" : "หลังอาหารเช้า");
        const choicePrefix = locale === "en" ? "Choose one: " : "เลือกอย่างใดอย่างหนึ่ง: ";
        const alternatives = (text.split(choicePrefix)[1] ?? "").split(/\.\s/u, 1)[0]
          .split(locale === "en" ? /\s+or\s+/iu : /\s+หรือ\s+/u);
        expect.soft(alternatives).toHaveLength(2);
        for (const option of alternatives) {
          expect.soft(option.trim()).toMatch(locale === "en" ? /^take\s+1\s+tablet\b/iu : /^(?:ปัจจุบัน:\s*)?รับประทาน(?:ครั้งละ)?\s*1\s*เม็ด/u);
          const amounts = option.match(locale === "en" ? /\d+(?:\.\d+)?\s+tablets?\b/giu : /\d+(?:\.\d+)?\s*เม็ด/gu);
          expect.soft(amounts?.map(value => value.replace(/\s+/gu, ""))).toEqual([locale === "en" ? "1tablet" : "1เม็ด"]);
        }
        expect.soft(alternatives[0]).toContain(locale === "en" ? "before breakfast" : "ก่อนอาหารเช้า");
        expect.soft(alternatives[1]).toContain(locale === "en" ? "after breakfast" : "หลังอาหารเช้า");
        if (clocks.length === 2) {
          expect.soft(alternatives[0]).toContain(locale === "en" ? "before dinner" : "ก่อนอาหารเย็น");
          expect.soft(alternatives[1]).toContain(locale === "en" ? "after dinner" : "หลังอาหารเย็น");
        }
        if (clocks.length === 2) {
          expect(text).toContain(locale === "en" ? "before dinner" : "ก่อนอาหารเย็น");
          expect(text).toContain(locale === "en" ? "after dinner" : "หลังอาหารเย็น");
        }
      }
    }
  });

  it("retains a complete configured qualified meal list as one authored alternative", () => {
    const source = "Take 1 tablet before or after breakfast and dinner with milk";
    const parsed = parseSig(source, { instructionConceptMap: { "dinner with milk": {
      role: AdviceArgumentRole.MealState, code: "dinner-with-milk", display: "dinner with milk"
    } } });
    for (const input of conditionCourseViews(parsed.meta.canonical.course!)) {
      const course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].choice).toBeUndefined();
      expect(members[0].schedule?.recurrence?.anchors).toBeUndefined();
      expect(preview(input, "en").toLowerCase()).toContain("before or after breakfast and dinner with milk");
      expect(nextDueDoses(input, eventQuery)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...eventQuery,
        durationValue: 3, durationUnit: FhirPeriodUnit.Day })).toThrow(/no executable frequency/);
    }
  });

  it.each(["exercise ends", "exercise"])("keeps the fronted %s adjunct with Call", event => {
    const source = "Take 1 tablet daily, before " + event + " call your doctor", parsed = parseSig(source);
    for (const input of conditionCourseViews(parsed.meta.canonical.course!)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts![0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day });
      expect(member.schedule?.recurrence?.activityTiming).toBeUndefined();
      const en = preview(input, "en");
      expect(en).toMatch(new RegExp("before " + event + "[, ]+call your doctor", "iu"));
      expect(en).not.toMatch(/\. Ends\b/u);
      expect(nextDueDoses(input, { ...eventQuery, limit: 2 })).toEqual([
        "2027-01-01T09:00:00+00:00", "2027-01-02T09:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...eventQuery,
        durationValue: 2, durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: 2, unit: "tab" });
    }
  });
});


describe("FULL621755 value-equivalent targets and leading measured choices", () => {
  it.each([
    { standing: "08:00", target: "08:00:00.0", matched: true },
    { standing: "08:00:00.5", target: "08:00:00.500", matched: true },
    { standing: "08:00:00.5", target: "08:00:00.125", matched: false },
    { standing: "08:00", target: "08:00:30", matched: false }
  ])("binds $target to $standing by clock value", ({ standing, target, matched }) => {
    const source = "Take 1 tablet at " + standing + " daily for 2 days. Hold " + target + " if dizzy.";
    const parsed = parseSig(source);
    for (const input of conditionCourseViews(parsed.meta.canonical.course!)) {
      const course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(Boolean(members[0].predicate)).toBe(matched);
      for (const dizzy of [false, true]) {
        const options = { ...query, evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, { dizzy }) };
        const due = nextDueDoses(input, options);
        expect(due).toHaveLength(matched && dizzy ? 0 : 2);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: matched && dizzy ? 0 : 2, unit: "tab" });
      }
    }
  });

  it.each([
    { phrase: "30 minutes before or after breakfast", offsets: [30, 30], clocks: ["07:30", "08:30"] },
    { phrase: "before or 30 minutes after breakfast", offsets: [undefined, 30], clocks: ["08:00", "08:30"] }
  ])("keeps the two displacement owners in $phrase", ({ phrase, offsets, clocks }) => {
    const parsed = parseSig("Take 1 tablet " + phrase);
    for (const input of conditionCourseViews(parsed.meta.canonical.course!)) {
      const course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["ACM"], ["PCM"]]);
      expect(members.map(member => member.schedule?.recurrence?.offset)).toEqual(offsets);
      expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
      expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
      members.forEach((member, index) => {
        const choice = member.choice!;
        const options = { ...query, eventClock: { CM: "08:00" },
          alternativeChoices: { [choice.groupId]: choice.branchId } };
        expect(nextDueDoses(input, options)).toEqual([1, 2].map(day =>
          "2027-01-0" + day + "T" + clocks[index] + ":00+00:00"));
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 2, unit: "tab" });
      });
      expect(preview(input, "en")).toContain("30 minutes");
      expect(preview(input, "th")).toContain("30 นาที");
      const enPreview = preview(input, "en"), thPreview = preview(input, "th");
      const measuredBefore = offsets[0] === 30;
      expect(enPreview).toContain(measuredBefore ? "30 minutes before breakfast" : "30 minutes after breakfast");
      if (measuredBefore && offsets[1] === 30) expect(enPreview).toContain("30 minutes after breakfast");
      else expect(enPreview).not.toContain(measuredBefore ? "30 minutes after breakfast" : "30 minutes before breakfast");
      expect(enPreview).toContain(measuredBefore ? "after breakfast" : "before breakfast");
      expect(thPreview).toContain(measuredBefore ? "ก่อนอาหารเช้า 30 นาที" : "หลังอาหารเช้า 30 นาที");
      if (measuredBefore && offsets[1] === 30) expect(thPreview).toContain("หลังอาหารเช้า 30 นาที");
      else expect(thPreview).not.toContain(measuredBefore ? "หลังอาหารเช้า 30 นาที" : "ก่อนอาหารเช้า 30 นาที");
      expect(thPreview).toContain(measuredBefore ? "หลังอาหารเช้า" : "ก่อนอาหารเช้า");
      expect(enPreview).toBe(measuredBefore
        ? "Choose one: Take 1 tablet orally 30 minutes before breakfast or Take 1 tablet orally 30 minutes after breakfast."
        : "Choose one: Take 1 tablet orally before breakfast or Take 1 tablet orally 30 minutes after breakfast.");
      expect(thPreview).toMatch(measuredBefore
        ? /^เลือกอย่างใดอย่างหนึ่ง: (?:ปัจจุบัน: )?รับประทานครั้งละ 1 เม็ด ก่อนอาหารเช้า 30 นาที(?:[.;]| หรือ )/u
        : /^เลือกอย่างใดอย่างหนึ่ง: (?:ปัจจุบัน: )?รับประทานครั้งละ 1 เม็ด ก่อนอาหารเช้า(?:[.;]| หรือ )/u);
      expect(thPreview).toMatch(/ หรือ (?:ปัจจุบัน: )?รับประทานครั้งละ 1 เม็ด หลังอาหารเช้า 30 นาที(?:[.;]|$)/u);
      expect(thPreview.match(/ หรือ /gu) ?? []).toHaveLength(1);
      expect(thPreview).not.toContain(" และ ");
    }
  });

  it("keeps a leading measure with an authored qualified shared event", () => {
    const source = "Take 1 tablet 30 minutes before or after breakfast with milk";
    const parsed = parseSig(source, { instructionConceptMap: { "breakfast with milk": {
      role: AdviceArgumentRole.MealState, code: "breakfast-with-milk", display: "breakfast with milk"
    } } });
    for (const input of conditionCourseViews(parsed.meta.canonical.course!)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.choice).toBeUndefined();
      expect(member.schedule?.recurrence?.anchors).toBeUndefined();
      expect(preview(input, "en")).toContain("30 minutes before or after breakfast with milk");
      expect(nextDueDoses(input, query)).toEqual([]);
    }
  });
});

describe("FULL621954 strict measured withholding target", () => {
  it.each([
    { wording: "more than 30 minutes", withheld: [false, true] },
    { wording: "at least 30 minutes", withheld: [true, true] },
    { wording: "less than 1 hour", withheld: [true, false] },
    { wording: "at most 1 hour", withheld: [true, true] }
  ])("keeps the exact boundary of $wording before breakfast", ({ wording, withheld }) => {
    const source = "Take 1 tablet 30 minutes or 1 hour before breakfast. Hold the dose " +
      wording + " before breakfast if dizzy.";
    const parsed = parseSig(source);
    for (const input of conditionCourseViews(parsed.meta.canonical.course!)) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations)
        .filter(member => member.choice);
      expect(members).toHaveLength(2);
      expect(members.map(member => member.schedule?.recurrence?.offset)).toEqual([30, 60]);
      expect(members.map(member => member.amounts?.[0].quantity?.value)).toEqual([1, 1]);
      for (const [index, member] of members.entries()) for (const dizzy of [false, true]) {
        const choice = member.choice!;
        const options = { ...query, eventClock: { CM: "08:00" },
          alternativeChoices: { [choice.groupId]: choice.branchId },
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { dizzy }) };
        const expected = dizzy && withheld[index] ? [] : [1, 2].map(day =>
          "2027-01-0" + day + "T" + (index === 0 ? "07:30" : "07:00") + ":00+00:00");
        expect(nextDueDoses(input, options)).toEqual(expected);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: expected.length, unit: "tab" });
      }
    }
  });
});


describe("FULL622223 normalized shared persistence observation keys", () => {
  it.each(["persists", "PERSISTS"])("keeps both selected observation operands for %s", suffix => {
    const source = "Take 1 tablet daily only when rash or itching " + suffix;
    const parsed = parseSig(source);
    for (const input of conditionCourseViews(parsed.meta.canonical.course!)) {
      const course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.predicate).toMatchObject({ kind: "any", conditions: [
        { kind: "state", name: "rash persists" }, { kind: "state", name: "itching persists" }
      ] });
      for (const observations of [
        { "rash persists": true, "itching persists": false },
        { "rash persists": false, "itching persists": true }
      ]) {
        expect(evaluateMedicationCondition(member.predicate!, observations)).toBe(true);
        const selected = { ...query, evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, observations) };
        expect(nextDueDoses(input, selected)).toHaveLength(2);
      }
      expect(evaluateMedicationCondition(member.predicate!, { "rash persists": false, "itching persists": false })).toBe(false);
      expect(evaluateMedicationCondition(member.predicate!, { rash: true, itching: true })).toBeUndefined();
      expect(course.instruction).toBe(source);
    }
  });
});

describe("FULL622901 selected persistence finding identity", () => {
  const sourceCases = [
  {
    "id": "shared-or",
    "source": "Take 1 tablet daily only when rash or itching persists",
    "operator": "any"
  },
  {
    "id": "explicit-or",
    "source": "Take 1 tablet daily only when rash persists or itching persists",
    "operator": "any"
  },
  {
    "id": "shared-and",
    "source": "Take 1 tablet daily only when rash and itching persists",
    "operator": "all"
  },
  {
    "id": "explicit-and",
    "source": "Take 1 tablet daily only when rash persists and itching persists",
    "operator": "all"
  },
  {
    "id": "exact-coded-override",
    "source": "Take 1 tablet daily only when rash persists or itching persists",
    "operator": "any",
    "options": {
      "prnReasonMap": {
        "rash persists": {
          "text": "rash persists",
          "coding": {
            "system": "urn:clinic:findings",
            "code": "persistent-rash",
            "display": "Clinic persistent rash"
          }
        }
      }
    }
  },
  {
    "id": "exact-uncoded-override",
    "source": "Take 1 tablet daily only when rash persists or itching persists",
    "operator": "any",
    "options": {
      "prnReasonMap": {
        "rash persists": {
          "text": "rash persists"
        }
      }
    }
  }
];
  const sourceViews = (source: string, options?: ParseOptions) => {
    const parsed = parseSig(source, options);
    return { parsed, inputs: [parsed.meta.canonical.course!,
      fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)] };
  };
  it.each(["or", "and"] as const)("keeps explicit and shared %s persistence clinically equivalent", connector => {
    const shared = sourceCases.find(item => item.id === "shared-" + connector)!;
    const explicit = sourceCases.find(item => item.id === "explicit-" + connector)!;
    const left = sourceViews(shared.source), right = sourceViews(explicit.source);
    for (let index = 0; index < left.inputs.length; index++) {
      for (const input of [left.inputs[index], right.inputs[index]]) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.predicate).toMatchObject({ kind: connector === "or" ? "any" : "all", conditions: [
          { kind: "state", name: "rash persists", expected: true,
            wording: { aspect: "persists", coding: { system: "http://snomed.info/sct",
              code: "271807003", display: "Eruption of skin" } } },
          { kind: "state", name: "itching persists", expected: true,
            wording: { aspect: "persists", coding: { system: "http://snomed.info/sct",
              code: "418363000", display: "Itching of skin" } } }
        ] });
        if (!member.predicate || !("conditions" in member.predicate))
          throw new Error("Expected selected Boolean persistence guard");
        // Preserve the established storage contract while comparing its typed meaning.
        expect(member.predicate.conditions.map(condition => {
          if (condition.kind !== "state") throw new Error("Expected selected persistence state");
          return { present: Object.prototype.hasOwnProperty.call(condition, "finding"),
            value: condition.finding };
        })).toStrictEqual(input === left.inputs[index] ? [
          { present: true, value: { system: "http://snomed.info/sct", code: "271807003", display: "Eruption of skin" } },
          { present: false, value: undefined }
        ] : [{ present: false, value: undefined }, { present: false, value: undefined }]);
        for (const first of [false, true]) for (const second of [false, true]) {
          expect(evaluateMedicationCondition(member.predicate!, { "rash persists": first, "itching persists": second }))
            .toBe(connector === "or" ? first || second : first && second);
        }
      }
      const comparison = compareDosages(left.inputs[index], right.inputs[index], { mode: "clinical" });
      expect(comparison).toEqual({ status: "equivalent", differences: [] });
      const a = importCanonicalCourse(left.inputs[index]).stages[0].administrations[0].predicate!;
      const b = importCanonicalCourse(right.inputs[index]).stages[0].administrations[0].predicate!;
      if (!("conditions" in a) || !("conditions" in b)) throw new Error("Expected selected Boolean persistence guard");
      expect(a.conditions[0]).toMatchObject({ text: "rash" });
      expect(b.conditions[0]).toMatchObject({ text: "rash persists" });
    }
  });
  it.each(["exact-coded-override", "exact-uncoded-override"])("keeps %s ahead of selected morphology", id => {
    const fixture = sourceCases.find(item => item.id === id)!;
    const observed = sourceViews(fixture.source, fixture.options);
    for (const input of observed.inputs) {
      const predicate = importCanonicalCourse(input).stages[0].administrations[0].predicate!;
      if (!("conditions" in predicate)) throw new Error("Expected selected Boolean persistence guard");
      const first = predicate.conditions[0];
      expect(first).toMatchObject({ kind: "state", name: "rash persists", expected: true, text: "rash persists" });
      if (first.kind !== "state") throw new Error("Expected selected rash state");
      if (id === "exact-coded-override")
        expect(first.finding).toEqual({ system: "urn:clinic:findings", code: "persistent-rash", display: "Clinic persistent rash" });
      else expect(first.finding).toBeUndefined();
    }
  });
});

describe("FULL6252731992 Thai selected pain polarity", () => {
  it.each(["if", "unless"] as const)("B09 gives the selected %s pain relation its Thai polarity", lead => {
    const source = "Gargle 10 mL BID for 30 seconds " + lead + " pain";
    const parsed = parseSig(source);
    for (const input of conditionCourseViews(parsed.meta.canonical.course!)) {
      const course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day });
      expect(Boolean(member.asNeeded)).toBe(lead === "if");
      const th = preview(input, "th");
      expect(th).toMatch(twiceDailyGargle);
      if (lead === "if") {
        expect(member.syntax?.prn?.reason?.coding).toMatchObject({ system: "http://snomed.info/sct", code: "22253000" });
        const affirmative = /^(?:ปัจจุบัน:\s*)?กลั้วคอ\s*10\s*มิลลิลิตร\s*นาน\s*30\s*วินาที\s*วันละ\s*2\s*ครั้ง\s*ใช้เมื่อปวด(?=[.]?$|;\s*ข้อความเดิม:)/u;
        for (const negation of ["ไม่", "ไม่ควร "])
          expect("กลั้วคอ 10 มิลลิลิตร นาน 30 วินาที วันละ 2 ครั้ง " + negation + "ใช้เมื่อปวด.").not.toMatch(affirmative);
        expect(th).toMatch(affirmative);
        expect(th).not.toMatch(/เว้นแต่[^.;]*(?:ปวด|pain)/u);
      } else {
        expect(member.predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "pain", expected: true, text: "pain" } });
        expect(th).toMatch(/เว้นแต่[^.;]*(?:ปวด|pain)/u);
        const gargleUnlessPain = /^กลั้วคอ[^.;\n]*นาน\s*(?<![\d.])30\s*วินาที[^.;\n]*เว้นแต่\s*(?:ปวด|pain)(?=[.;]|$)/u;
        expect("ห้ามกลั้วคอ 10 มิลลิลิตร นาน 30 วินาที วันละ 2 ครั้ง เว้นแต่ pain.").not.toMatch(gargleUnlessPain);
        expect(th).toMatch(gargleUnlessPain);
        expect(th).not.toMatch(/(?:ใช้)?เมื่อ\s*(?:ปวด|pain)/iu);
      }
    }
  });
});

describe("Meal positions, clock windows and bounded monitoring", () => {
  const events = { ...query, eventClock: { CM: "08:00", CV: "18:00" } };
  const instructions = (p: ReturnType<typeof parseSig>) =>
    [p.meta.canonical.course!, fresh(toFhirR5Dosages(p.fhir, p.course)), fresh(p.fhirNext)];

  it.each([
    ["before breakfast and dinner", ["ACM", "ACV"]],
    ["after breakfast and immediately after dinner", ["PCM", "PCV"]],
    ["before breakfast", ["ACM"]]
  ] as const)("counts daily immediately %s", (phrase, when) => {
    const p = parseSig("Take 1 tablet daily immediately " + phrase);
    expect(p.meta.canonical.clauses[0].schedule).toMatchObject({ frequency: when.length, when, offset: 0 });
    for (const dosage of instructions(p)) {
      expect(calculateTotalUnits({ dosage, ...events, durationValue: 1, durationUnit: FhirPeriodUnit.Day }).totalUnits)
        .toBe(when.length);
    }
  });

  it.each([
    ["9 and 11 pm", "21:00:00", "23:00:00"],
    ["08:00 and 11 pm", "08:00:00", "23:00:00"],
    ["08:30 and 11 pm", "08:30:00", "23:00:00"],
    ["8:30 and 11 pm", "20:30:00", "23:00:00"],
    ["8:30 am and 11 pm", "08:30:00", "23:00:00"],
    ["13:00 and 2 pm", "13:00:00", "14:00:00"],
    ["12:15 and 1 am", "00:15:00", "01:00:00"],
    ["11:30 and 1 am", "23:30:00", "01:00:00"],
    ["11 and 1 am", "23:00:00", "01:00:00"],
    ["9 am and 11 pm", "09:00:00", "23:00:00"]
  ])("preserves the authored clock interval between %s", (phrase, start, end) => {
    const p = parseSig("Take 1 tablet daily between " + phrase);
    const window = { start, end, endInclusive: true };
    expect(p.meta.canonical.clauses[0].schedule).toMatchObject({ frequency: 1, clockWindow: window });
    for (const wire of [fresh(toFhirR5Dosages(p.fhir, p.course)), fresh(p.fhirNext)]) {
      expect(importCanonicalCourse(wire).stages[0].administrations[0].schedule?.recurrence?.clockWindow).toEqual(window);
    }
  });

  it("keeps the end of monitoring with its own observation", () => {
    const p = parseSig("Take 1 tablet now, then monitor for bleeding every 6 hours for 3 days");
    for (const dosage of instructions(p)) {
      expect(preview(dosage, "en")).toContain("bleeding every 6 hours for 3 days");
      expect(nextDueDoses(dosage, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(1);
    }
  });

  it("inherits the adjusted dinner offset separately from breakfast in each meal choice", () => {
    const p = parseSig("Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner for 7 days, " +
      "then increase only the before-dinner dose to 2 tablets 45 minutes before dinner for 7 days, " +
      "then take 3 tablets at the same times");
    for (const dosage of instructions(p)) for (const after of [false, true]) {
      const options = { ...events, from: "2027-01-15T00:00:00Z",
        alternativeChoices: { "event-choice-1": after ? "branch-2" : "branch-1" } };
      const due = nextDueDosesDetailed(dosage, options);
      expect(due.map(dose => [dose.time, dose.administration.amounts?.[0].quantity?.value])).toEqual(
        (after ? ["09:00", "19:00"] : ["07:30", "17:15"]).map(clock => ["2027-01-15T" + clock + ":00+00:00", 3]));
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(6);
    }
  });
});

describe("Unmeasured range governors after a complete amount", () => {
  it.each(["between 9 and 11", "between 9 and 11 on Fridays"])(
    "retains the numeric phrase %s outside the body site", phrase => {
      const p = parseSig("Take 1 tablet daily " + phrase);
      const first = p.meta.canonical.clauses[0];
      expect(first.site).toBeUndefined();
      for (const dosage of [p.meta.canonical.course!, fresh(toFhirR5Dosages(p.fhir, p.course)), fresh(p.fhirNext)]) {
        const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(members[0].target).toBeUndefined();
        expect(members[0].syntax?.site).toBeUndefined();
        expect(members[0].schedule?.recurrence?.clockWindow).toBeUndefined();
        expect(preview(dosage, "en")).toMatch(/between 9 and 11/i);
      }
    });

  it("keeps a genuine anatomical complement", () => {
    const p = parseSig("Apply between the toes daily");
    expect(p.meta.canonical.clauses[0].site?.text).toMatch(/toe/i);
  });
});

describe("Meal positions on the successor's own weekday", () => {
  it.each(["at the same times on Mondays", "on Monday at the same times"])(
    "keeps both selected positions %s", tail => {
      const p = parseSig("Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner for 7 days, " +
        "then increase only the before-dinner dose to 2 tablets 45 minutes before dinner for 7 days, " +
        "then take 3 tablets " + tail);
      for (const dosage of [p.meta.canonical.course!, fresh(toFhirR5Dosages(p.fhir, p.course)), fresh(p.fhirNext)]) {
        const first = importCanonicalCourse(dosage).stages[0].administrations;
        expect(first).toHaveLength(2);
        for (const [i, member] of first.entries()) {
          const choice = member.choice!;
          const q = { ...query, from: "2027-01-15T00:00:00Z", eventClock: { CM: "08:00", CV: "18:00" },
            alternativeChoices: { [choice.groupId]: choice.branchId }, limit: 4 };
          const expected = ["18", "25"].flatMap(day =>
            (i ? ["09:00", "19:00"] : ["07:30", "17:15"]).map(at => "2027-01-" + day + "T" + at + ":00+00:00"));
          expect(nextDueDoses(dosage, q)).toEqual(expected);
          expect(nextDueDosesDetailed(dosage, q).map(dose => [dose.time, dose.administration.amounts?.[0].quantity]))
            .toMatchObject(expected.map((time: string) => [time, { value: 3, unit: "tab" }]));
          expect(calculateTotalUnits({ ...q, dosage, durationValue: 14, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(12);
        }
      }
    });
});

describe("Purpose wording that qualifies the measured medicine", () => {
  const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
  const week = { durationValue: 7, durationUnit: FhirPeriodUnit.Day };

  it.each(["for evening use", "for 8 pm use", "for 8 pm use only", "labelled for 8 pm use", "labelled for evening use"])(
    "retains one unscheduled tablet with the whole qualification %s", purpose => {
      const parsed = parseSig("Take 1 tablet " + purpose + ".");
      expect(parsed.meta.leftoverText).toBeUndefined();
      expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 1, unit: "tab" });
      expect(parsed.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      for (const dosage of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
        expect(nextDueDoses(dosage, query)).toEqual([]);
        expect(() => calculateTotalUnits({ dosage, ...query, ...week }))
          .toThrow(expect.objectContaining({ code: "timing-required" }));
        const text = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
        expect(text).toMatch(/take 1 tablet/i);
        expect(text.toLowerCase().split(purpose)).toHaveLength(2);
      }
    }
  );

  it("keeps a real weekday after the nominal clock", () => {
    const parsed = parseSig("Take 1 tablet for 8 am use on Mondays.");
    for (const dosage of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      expect(calculateTotalUnits({ dosage, ...query, ...week }).totalUnits).toBe(1);
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/for 8 am use/i);
    }
  });

  it("keeps an independent cadence outside the product label", () => {
    const parsed = parseSig("Take 1 tablet labelled for evening use twice daily.");
    expect(parsed.fhir[0].timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(parsed.fhir[0].timing?.repeat?.when).toBeUndefined();
    for (const dosage of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)])
      expect(calculateTotalUnits({ dosage, ...query, ...week }).totalUnits).toBe(14);
  });

  it("keeps a real indication and a separately measured directive", () => {
    const parsed = parseSig("Take 1 tablet for pain in the evening. Use 1 drop in each eye daily.");
    expect(parsed.meta.canonical.clauses[0].prn?.reason?.text).toMatch(/pain/i);
    expect(parsed.fhir).toHaveLength(2);
    expect(parsed.fhir[1].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "drop" });
  });
});

describe("Signed medication purpose and separate administration", () => {
  const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };

  it.each(["for morning use", "for 8 pm use", "labelled for 8 pm use only"])(
    "keeps one negative action and its measured object %s", purpose => {
      const source = "Do not take 1 tablet " + purpose + ".";
      const parsed = parseSig(source);
      const actions = parsed.meta.canonical.clauses[0].instructionGraph!.actions;
      expect(actions).toHaveLength(1);
      expect(actions[0].polarity).toBe(AdvicePolarity.Negate);
      expect(actions[0].args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: expect.objectContaining({ value: 1, unit: "tab" }) }),
        expect.objectContaining({ role: AdviceArgumentRole.Object, text: purpose })
      ]));
      expect(parsed.fhir[0].timing).toBeUndefined();
      for (const dosage of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
        expect(nextDueDoses(dosage, query)).toEqual([]);
        expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toBe(source);
      }
    }
  );

  it("keeps the separate cadence inside the warning", () => {
    const parsed = parseSig("Do not take 1 tablet for 8 pm use twice daily.");
    const warning = parsed.meta.canonical.clauses[0].instructionGraph!.actions[0];
    expect(warning.polarity).toBe(AdvicePolarity.Negate);
    expect(warning.args.find(arg => arg.role === AdviceArgumentRole.Time)?.text).toBe("twice daily");
    expect(parsed.fhir[0].timing).toBeUndefined();
  });

  it("preserves a later imperative with its own dose and sites", () => {
    const parsed = parseSig("Do not take 1 tablet for 8 pm use. Use 2 drops in each eye daily.");
    for (const dosage of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(28);
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/use 2 drops/i);
    }
  });
});

describe("Named exceptions and alternate weeks on a new dose", () => {
  const base = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-18T00:00:00Z",
    timeZone: "UTC", durationValue: 14, durationUnit: FhirPeriodUnit.Day,
    eventClock: { CM: "08:00", CV: "18:00" } };
  function courses(source: string) {
    const p = parseSig(source);
    return [p.meta.canonical.course!, fresh(toFhirR5Dosages(p.fhir, p.course)), fresh(p.fhirNext)];
  }

  it("keeps the evening clock independent of a replaced breakfast choice in the third phase", () => {
    const source = "Take 1 tablet twice daily 30 minutes before or 1 hour after breakfast at 20:00 for 7 days, " +
      "then increase only the breakfast dose to 2 tablets for 7 days, then take 3 tablets at the same times for 7 days.";
    for (const dosage of courses(source)) {
      const alternatives = importCanonicalCourse(dosage).stages[0].administrations.filter(a => a.choice);
      expect(alternatives).toHaveLength(2);
      for (const [index, member] of alternatives.entries()) {
        const choice = member.choice!;
        const query = { ...base, limit: 2, alternativeChoices: { [choice.groupId]: choice.branchId } };
        const expected = [index ? "09:00" : "07:30", "20:00"];
        expect(nextDueDosesDetailed(dosage, query).map(d => [d.time, d.administration.amounts?.[0].quantity?.value]))
          .toEqual(expected.map(t => ["2027-01-18T" + t + ":00+00:00", 3]));
      }
    }
  });

  it("retains both unified meal positions on alternate Mondays", () => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner for 7 days, " +
      "then increase only the before-dinner dose to 2 tablets 30 minutes before dinner for 7 days, " +
      "then take 3 tablets at the same times every other Monday";
    for (const dosage of courses(source)) {
      const members = importCanonicalCourse(dosage).stages[0].administrations;
      expect(members).toHaveLength(2);
      for (const [i, member] of members.entries()) {
        const choice = member.choice!;
        const options = { ...base, limit: 4, alternativeChoices: { [choice.groupId]: choice.branchId } };
        const times = i ? ["09:00", "19:00"] : ["07:30", "17:30"];
        expect(nextDueDoses(dosage, options)).toEqual(["01-18", "02-01"].flatMap(day =>
          times.map(t => "2027-" + day + "T" + t + ":00+00:00")));
      }
    }
  });

  it.each([
    ["every Monday except the morning dose", "dinner"],
    ["every Monday except the evening dose", "breakfast"],
    ["every other Monday", "both"],
    ["every 2 weeks on Monday", "both"]
  ] as const)("keeps the chosen phase positions %s", (tail, retained) => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner for 7 days, " +
      "then increase only the before-dinner dose to 2 tablets 45 minutes before dinner for 7 days, " +
      "then take 3 tablets at the same times " + tail;
    for (const dosage of courses(source)) {
      const original = importCanonicalCourse(dosage).stages[0].administrations;
      expect(original).toHaveLength(2);
      for (const [i, member] of original.entries()) {
        const choice = member.choice!;
        const options = { ...base, limit: 2, alternativeChoices: { [choice.groupId]: choice.branchId } };
        const breakfast = i ? "09:00" : "07:30", dinner = i ? "19:00" : "17:15";
        const times = retained === "both" ? [breakfast, dinner] : [retained === "dinner" ? dinner : breakfast];
        const days = retained === "both" ? ["01-18", "02-01"] : ["01-18", "01-25"];
        const expected = days.flatMap(day => times.map(t => "2027-" + day + "T" + t + ":00+00:00"));
        const query = { ...options, limit: expected.length };
        expect(nextDueDoses(dosage, query)).toEqual(expected);
        expect(nextDueDosesDetailed(dosage, query).map(dose => [dose.time, dose.administration.amounts?.[0].quantity]))
          .toMatchObject(expected.map((time: string) => [time, { value: 3, unit: "tab" }]));
        expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(6);
        expect(nextDueDoses(dosage, { ...options, from: "2027-01-11T00:00:00Z" })).toEqual(
          [breakfast, dinner].map(t => "2027-01-11T" + t + ":00+00:00"));
      }
    }
  });

  it("counts the remaining daily event and shared clock after a morning exception", () => {
    const source = "Take 1 tablet three times daily 30 minutes before or 1 hour after breakfast and dinner at 20:00 " +
      "for 7 days, then take 2 tablets at the same times except the morning dose";
    for (const dosage of courses(source)) {
      const stages = importCanonicalCourse(dosage).stages;
      const choices = stages[0].administrations.filter(member => member.choice);
      expect(choices).toHaveLength(2);
      const common = stages[1].administrations.filter(member => !member.choice);
      expect(common.map(member => member.schedule?.recurrence?.clocks)).toEqual([["20:00:00"]]);
      for (const [index, member] of choices.entries()) {
        const choice = member.choice!;
        const query = { ...base, limit: 2, alternativeChoices: { [choice.groupId]: choice.branchId } };
        const dinner = index ? "19:00" : "17:30";
        expect(nextDueDoses(dosage, query)).toEqual([
          "2027-01-18T" + dinner + ":00+00:00", "2027-01-18T20:00:00+00:00"
        ]);
        expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(56);
      }
    }
  });

  it("excludes the named clock while keeping both meals of the chosen option for 14 days", () => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner at 20:00 for 7 days, " +
      "then take 2 tablets at the same times for 7 days, " +
      "then take 3 tablets at the same times every Monday except the 20:00 dose for 14 days";
    for (const dosage of courses(source)) {
      const stages = importCanonicalCourse(dosage).stages;
      const choices = stages[0].administrations.filter(member => member.choice);
      expect(choices).toHaveLength(2);
      for (const [index, member] of choices.entries()) {
        const choice = member.choice!;
        const query = { ...base, limit: 5, alternativeChoices: { [choice.groupId]: choice.branchId } };
        const times = index ? ["09:00", "19:00"] : ["07:30", "17:30"];
        const expected: string[] = [];
        for (const day of ["18", "25"]) for (const time of times)
          expected.push("2027-01-" + day + "T" + time + ":00+00:00");
        expect(nextDueDoses(dosage, query)).toEqual(expected);
        expect(nextDueDosesDetailed(dosage, query).map(dose => dose.time)).toEqual(expected);
        expect(calculateTotalUnits({ ...query, dosage, durationValue: 21 }).totalUnits).toBe(12);
      }
    }
  });

  it("applies a Monday exception only to the referenced successor clocks", () => {
    const change = " for 14 days, then take 2 tablets at the same times every Monday except the morning dose";
    const expected = ["2027-01-18T20:00:00+00:00", "2027-01-25T20:00:00+00:00"];
    for (const dosage of courses("Take 1 tablet at 8 am and 8 pm" + change)) {
      const q = { ...base, limit: 2 };
      expect(nextDueDoses(dosage, q)).toEqual(expected);
      expect(nextDueDosesDetailed(dosage, q).map(item => item.time)).toEqual(expected);
      expect(calculateTotalUnits({ ...base, dosage }).totalUnits).toBe(4);
      expect(nextDueDoses(dosage, { ...q, from: base.orderedAt })).toEqual([
        "2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"
      ]);
    }
    for (const dosage of courses("Take 1 tablet at 8 am" + change))
      expect(nextDueDoses(dosage, { ...base, limit: 2 })).toEqual([]);
  });

  it.each(["", "twice daily ", "BID "])("removes the named dose from the local %sclock pair", cadence => {
    const source = "Take 1 tablet " + cadence + "at 8 am and 8 pm every Monday except the morning dose";
    const expected = ["2027-01-18T20:00:00+00:00", "2027-01-25T20:00:00+00:00"];
    for (const dosage of courses(source)) {
      expect(nextDueDoses(dosage, { ...base, limit: 2 })).toEqual(expected);
      expect(nextDueDosesDetailed(dosage, { ...base, limit: 2 }).map(item => item.time)).toEqual(expected);
      expect(calculateTotalUnits({ ...base, dosage }).totalUnits).toBe(2);
      const recurrence = importCanonicalCourse(dosage).stages[0].administrations[0].schedule?.recurrence;
      expect(recurrence?.clocks).toEqual(["20:00:00"]);
      if (cadence) expect(recurrence?.frequency).toBe(1);
      const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toMatch(/8:00 pm.*Monday/i);
      expect(en).not.toMatch(/8:00 am|twice daily|BID/i);
      expect(th).toMatch(/20:00.*จันทร์/u);
      expect(th).not.toMatch(/08:00|วันละสองครั้ง/u);
    }
  });

  it("leaves an incomplete set of counted positions unresolved", () => {
    const source = "Take 1 tablet three times daily at 8 am and 8 pm every Monday except the morning dose";
    for (const dosage of courses(source)) {
      expect(nextDueDoses(dosage, { ...base, limit: 2 })).toEqual([]);
      expect(() => calculateTotalUnits({ ...base, dosage }).totalUnits).toThrow(
        expect.objectContaining({ code: "condition-allocation-unresolved" }));
    }
  });

  it("keeps a dose exception unallocated when no schedule position is available", () => {
    const source = "Take 1 tablet daily except the morning dose";
    for (const dosage of courses(source)) {
      expect(nextDueDoses(dosage, { ...base, limit: 2 })).toEqual([]);
      expect(() => calculateTotalUnits({ ...base, dosage })).toThrow(
        expect.objectContaining({ code: "condition-allocation-unresolved" }));
    }
  });
});

describe("Accompaniment of a measured warning", () => {
  it.each([[AdviceRelation.With, "ร่วมกับน้ำ"], [AdviceRelation.Without, "โดยไม่มีน้ำ"]])(
    "preserves %s water on the negative frame", (relation, thai) => {
      const source = "Do not take 1 tablet for morning use " + relation + " water.";
      const parsed = parseSig(source);
      const actions = parsed.meta.canonical.clauses[0].instructionGraph!.actions;
      expect(actions).toHaveLength(1);
      expect(actions[0].polarity).toBe(AdvicePolarity.Negate);
      expect(actions[0].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Substance, text: "water", relation
      }));
      for (const dosage of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
        expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toBe(source);
        expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" })).toContain(thai);
      }
    }
  );

  it("keeps an explicit second prohibition's bedtime local", () => {
    const parsed = parseSig("Do not take 1 tablet for morning use or do not take 1 capsule at bedtime.");
    const actions = parsed.meta.canonical.clauses[0].instructionGraph!.actions;
    expect(actions.map(a => a.polarity)).toEqual([AdvicePolarity.Negate, AdvicePolarity.Negate]);
    expect(actions.map(action => action.args.filter(a => a.role === AdviceArgumentRole.Time).map(a => a.text)))
      .toEqual([[], ["bedtime"]]);
  });
});

describe("Alternate weekday list and authored period count", () => {
  it.each([
    ["every other Monday and Thursday", ["04", "07", "18", "21"]],
    ["once every 2 weeks on Monday and Thursday", ["04", "18"]]
  ] as const)("uses the full typed calendar of %s", (cadence, dates) => {
    const p = parseSig("Take 1 tablet " + cadence + " at 8 am.");
    const q = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
      timeZone: "UTC", durationValue: 28, durationUnit: FhirPeriodUnit.Day, limit: dates.length };
    const due = dates.map(day => "2027-01-" + day + "T08:00:00+00:00");
    for (const dosage of [p.meta.canonical.course!, fresh(toFhirR5Dosages(p.fhir, p.course)), fresh(p.fhirNext)]) {
      expect(nextDueDoses(dosage, q)).toEqual(due);
      expect(nextDueDosesDetailed(dosage, q).map(item => item.time)).toEqual(due);
      expect(calculateTotalUnits({ ...q, dosage }).totalUnits).toBe(dates.length);
      const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
      if (cadence === "once every 2 weeks on Monday and Thursday") {
        expect(en).toMatch(/^Take 1 tablet orally every 2 weeks at 8:00 am on (?:one of these days \(Monday and Thursday\)|Monday or Thursday)\.$/u);
        expect(th).toBe("รับประทานครั้งละ 1 เม็ด ทุก 2 สัปดาห์ เวลา 08:00 ในวันจันทร์ หรือ วันพฤหัสบดี.");
      } else {
        expect(en).toBe("Take 1 tablet orally twice every 2 weeks at 8:00 am on Monday and Thursday.");
        expect(th).toBe("รับประทานครั้งละ 1 เม็ด 2 ครั้ง ทุก 2 สัปดาห์ เวลา 08:00 ในวันจันทร์ และ วันพฤหัสบดี.");
      }
    }
  });
});

describe("An explicit need before a timed medicine purpose", () => {
  const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };

  it.each(["for evening use", "for 8 pm use", "for morning pain", "for morning sickness"])(
    "keeps the need without setting a fixed time %s", tail => {
      const parsed = parseSig("Take 1 tablet as needed " + tail + ".");
      expect(parsed.fhir[0].asNeeded).toBe(true);
      expect(parsed.fhir[0].timing).toBeUndefined();
      expect(parsed.fhir[0].doseAndRate?.[0].doseQuantity?.value).toBe(1);
      for (const dosage of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
        expect(nextDueDoses(dosage, query)).toEqual([]);
        expect(() => calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
          .toThrow(expect.objectContaining({ code: "timing-required" }));
        const text = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
        expect(text.toLowerCase()).toContain(tail);
        expect(text).toMatch(/as needed/i);
        expect(text).not.toMatch(/then use/i);
      }
    }
  );

  it("keeps the full evening adjunct outside a pain indication", () => {
    const parsed = parseSig("Take 1 tablet as needed for pain in the evening.");
    expect(parsed.fhir).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0].prn?.reason?.text).toBe("pain");
    expect(parsed.fhir[0].timing?.repeat?.when).toEqual([EventTiming.Evening]);
    for (const dosage of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Take 1 tablet orally in the evening as needed for pain.");
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
        .toMatch(/ตอนเย็น.*ปวด/u);
    }
  });

  it("retains a morning dose reference without issuing another time or indication", () => {
    const parsed = parseSig("Take 1 tablet as needed for the morning dose.");
    expect(parsed.fhir).toHaveLength(1);
    expect(parsed.fhir[0].asNeeded).toBe(true);
    expect(parsed.fhir[0].timing).toBeUndefined();
    expect(parsed.meta.canonical.clauses[0].prn?.reason).toBeUndefined();
    for (const dosage of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toThrow(expect.objectContaining({ code: "timing-required" }));
      const text = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toMatch(/as needed/i);
      expect(text).toMatch(/for the morning dose/i);
      expect(text).not.toMatch(/in the morning/i);
    }
  });

  it("keeps an exact clinic indication spanning the daypart", () => {
    for (const text of ["pain in the evening", "the morning dose", "nausea at morning meal"]) {
      const parsed = parseSig("Take 1 tablet as needed for " + text + ".", {
        prnReasonMap: {
          "nausea at morning": { text: "nausea at morning", coding: { system: "urn:clinic", code: "P1" } },
          [text]: { text, coding: { system: "urn:clinic", code: "P2", display: "Clinic reason" } }
        }
      });
      expect(parsed.meta.canonical.clauses[0].prn?.reason).toMatchObject({ text, coding: { code: "P2" } });
      expect(parsed.fhir[0].timing).toBeUndefined();
      for (const dosage of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
        expect(nextDueDoses(dosage, query)).toEqual([]);
        expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
          .toBe("Take 1 tablet orally as needed for " + text + ".");
      }
    }
  });

  it("keeps a separately measured and scheduled eye dose off the oral tablet", () => {
    const parsed = parseSig("Take 1 tablet as needed for 8 pm use 2 drops in each eye daily.");
    expect(parsed.fhir.map(row => row.doseAndRate?.[0].doseQuantity?.value)).toEqual([1, 2]);
    expect(parsed.fhir[0].site).toBeUndefined();
    expect(parsed.fhir[0].asNeeded).toBe(true);
    expect(parsed.fhir[0].timing).toBeUndefined();
    expect(parsed.fhir[1].site).toBeDefined();
    for (const dosage of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const text = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toMatch(/1 tablet orally as needed/i);
      expect(text).toMatch(/2 drops once daily in each eye/i);
    }
  });

  it("retains a real course after the need", () => {
    const parsed = parseSig("Take 1 tablet as needed for 2 days.");
    expect(parsed.fhir[0].asNeeded).toBe(true);
    expect(parsed.meta.canonical.clauses[0].prn?.reason).toBeUndefined();
    expect(formatSig(parsed.meta.canonical.course!, "long", { locale: "en", realizationMode: "normalized" }))
      .toMatch(/for 2 days/i);
  });

  it("preserves a caller-declared indication without issuing its final noun as a directive", () => {
    const text = "evening use";
    const parsed = parseSig("Take 1 tablet as needed for evening use.", {
      prnReasonMap: { [text]: { text, coding: { system: "urn:clinic", code: "P1", display: "Selected reason" } } }
    });
    expect(parsed.meta.canonical.clauses[0].prn?.reason).toMatchObject({ text, coding: { code: "P1" } });
    for (const dosage of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)])
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Take 1 tablet orally as needed for evening use.");
  });
});

describe("A product qualifier on the measured dose", () => {
  it.each([
    ["Take 1 tablet", "for external use"],
    ["Apply 1 patch", "for external use only"],
    ["Use 1 drop", "for external use only"],
    ["Take 1 tablet", "for oral use only"],
    ["Take 1 tablet", "for hospital use only"]
  ])("preserves the product wording in %s %s", (dose, purpose) => {
    const parsed = parseSig(dose + " " + purpose + ".");
    expect(parsed.fhir).toHaveLength(1);
    expect(parsed.fhir[0].asNeeded).toBeUndefined();
    expect(parsed.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const dosage of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const text = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      expect(text.toLowerCase()).toContain(purpose);
      expect(text).not.toMatch(/as needed|then use/i);
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
        .not.toMatch(/จากนั้นใช้|ใช้เมื่อจำเป็น/);
    }
  });

  it("keeps the complete restriction on one negated action", () => {
    const source = "Do not take 1 tablet for external use only.";
    const parsed = parseSig(source);
    expect(parsed.meta.canonical.clauses[0].instructionGraph?.actions).toMatchObject([
      { predicate: { lemma: "take" }, polarity: "negate" }
    ]);
    expect(parsed.fhir[0].doseAndRate).toBeUndefined();
    for (const dosage of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)])
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toBe(source);
  });

  it("retains the first route and an independently measured eye dose", () => {
    const parsed = parseSig("Apply 1 patch for external use only. Use 2 drops in each eye daily.");
    expect(parsed.fhir.map(d => d.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([1, 2]);
    expect(parsed.fhir.map(d => d.route?.text)).toEqual(["topical", "ophthalmic"]);
    expect(parsed.fhir[0].timing).toBeUndefined();
    expect(parsed.fhir[1].timing?.repeat?.frequency).toBe(1);
    expect(parsed.fhir[1].site).toBeDefined();
  });

  it("preserves an explicit need on the qualified product", () => {
    const parsed = parseSig("Apply 1 patch as needed for external use only.");
    expect(parsed.fhir[0].asNeeded).toBe(true);
    for (const dosage of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const text = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toMatch(/as needed/i);
      expect(text).toMatch(/for external use only/i);
    }
  });

  it("keeps the restrictor before the separate daily schedule", () => {
    const parsed = parseSig("Take 1 tablet for oral use only daily.");
    expect(parsed.meta.leftoverText).toBeUndefined();
    expect(parsed.fhir[0].timing?.repeat?.frequency).toBe(1);
    for (const dosage of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)])
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/for oral use only/i);
  });

  it("keeps a measured eye dose independent immediately after the oral-use qualifier", () => {
    const parsed = parseSig("Take 1 tablet for oral use 2 drops in each eye daily.");
    expect(parsed.fhir.map(d => d.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([1, 2]);
    expect(parsed.fhir[0].asNeeded).toBeUndefined();
    expect(parsed.fhir[0].site).toBeUndefined();
    expect(parsed.fhir[0].timing).toBeUndefined();
    expect(parsed.fhir[1].site).toBeDefined();
    expect(parsed.fhir[1].timing?.repeat?.frequency).toBe(1);
    for (const dosage of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const text = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toMatch(/for oral use/i);
      expect(text).toMatch(/2 drops once daily in each eye/i);
    }
  });
});

describe("A timed precaution on a separate instruction", () => {
  const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
  const week = { ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  it.each([
    ["in the morning", "Use caution at night", "NIGHT"],
    ["at 8 am", "Use caution at 9 pm", "21:00:00"]
  ])(
    "keeps a single morning dose with %s and %s", (schedule, warning, time) => {
      const parsed = parseSig("Take 1 tablet " + schedule + ". " + warning + ".");
      expect(parsed.meta.canonical.clauses[0].instructionGraph?.actions).toMatchObject([{
        predicate: { lemma: "use" },
        args: [{ role: AdviceArgumentRole.Object, text: "caution" }, { role: AdviceArgumentRole.Time, normalized: time }]
      }]);
      for (const dosage of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
        expect(nextDueDoses(dosage, query)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage, ...week }).totalUnits).toBe(7);
        for (const locale of ["en", "th"])
          expect(formatSig(dosage, "long", { locale, realizationMode: "normalized" })).toContain(warning);
      }
    });
  it("leaves a duration without a cadence when only the precaution mentions the evening", () => {
    const parsed = parseSig("Take 1 tablet for 2 days. Use caution in the evening.");
    for (const dosage of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage, ...week })).toThrow(expect.objectContaining({ code: "timing-required" }));
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Take 1 tablet orally for 2 days. Use caution in the evening.");
    }
  });
  it("keeps the evening on a measured Use with its own site", () => {
    const parsed = parseSig("Use 1 drop in each eye in the evening.");
    for (const dosage of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      expect(nextDueDoses(dosage, query)[0]).toBe("2027-01-04T19:00:00+00:00");
      expect(calculateTotalUnits({ dosage, ...week }).totalUnits).toBe(14);
    }
  });
});

describe("A prohibited administration with a selected site", () => {
  const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
  const forms = (parsed: ReturnType<typeof parseSig>) =>
    [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)];

  it.each([
    ["Do not instill in both eyes daily.", "daily", "ห้ามหยอดในตาทั้งสองข้างทุกวัน."],
    ["Do not instill in the left eye twice daily.", "twice daily", "ห้ามหยอดในตาซ้ายวันละ 2 ครั้ง."],
    ["Do not use in the right eye daily. Do not drive.", "daily", "ห้ามใช้ในตาขวาทุกวัน. ห้ามขับรถ."],
    ["Do not instill in both ears every 8 hours.", "every 8 hours", "ห้ามหยอดในหูทั้งสองข้างทุก 8 ชั่วโมง."],
    ["Do not instill in each eye every morning.", "every morning", "ห้ามหยอดในตาทั้งสองข้างทุกวัน ตอนเช้า."],
    ["Do not instill in both eyes q8h.", "q8h", "ห้ามหยอดในตาทั้งสองข้างทุก 8 ชั่วโมง."],
    ["ห้ามหยอดในตาทั้งสองข้างทุกวัน", "ทุกวัน", "ห้ามหยอดในตาทั้งสองข้างทุกวัน."]
  ] as const)("keeps the cadence in the warning for %s", (source, time, thai) => {
    const parsed = parseSig(source);
    const action = parsed.meta.canonical.clauses[0].instructionGraph!.actions[0];
    expect(action.polarity).toBe(AdvicePolarity.Negate);
    expect(action.args.some(a => a.role === AdviceArgumentRole.Site)).toBe(true);
    expect(action.args.find(a => a.role === AdviceArgumentRole.Time)?.text).toBe(time);
    expect(parsed.fhir[0].timing).toBeUndefined();
    for (const input of forms(parsed)) {
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(nextDueDosesDetailed(input, query)).toEqual([]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe(time === "ทุกวัน" ? "Do not instill in both eyes daily." : source);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe(thai);
    }
  });

  it("preserves a real site administration and keeps the warning's daily interval off the following dose", () => {
    for (const input of forms(parseSig("Instill in both eyes daily.")))
      expect(nextDueDoses(input, query)).toEqual(["2027-01-04T09:00:00+00:00", "2027-01-05T09:00:00+00:00"]);
    const warning = "Do not instill in both eyes daily. ";
    for (const dosage of forms(parseSig(warning + "Take 1 tablet twice daily."))) {
      expect(nextDueDoses(dosage, query)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"]);
      expect(calculateTotalUnits({ ...query, dosage, durationValue: 7, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(14);
    }
    for (const dosage of forms(parseSig(warning + "Take 1 capsule as needed for pain."))) {
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe(warning + "Take 1 capsule orally as needed for pain.");
      expect(() => calculateTotalUnits({ ...query, dosage, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });
});

describe("A measured prohibition owns its local cadence", () => {
  const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
  it.each([
    ["Do not take 1 tablet daily.", "daily"],
    ["Do not take 1 tablet daily. Do not drive.", "daily"],
    ["Do not take 1 tablet twice daily. Do not drive.", "twice daily"],
    ["Do not take 1 tablet every 8 hours. Do not drive.", "every 8 hours"],
    ["Do not use 1 drop in each eye daily. Do not drive.", "daily"],
    ["ห้ามรับประทาน 1 เม็ด วันละ 2 ครั้ง", "วันละ 2 ครั้ง"]
  ])("keeps the amount and time inside %s", (source, time) => {
    const parsed = parseSig(source);
    const warning = parsed.meta.canonical.clauses[0].instructionGraph!.actions[0];
    expect(warning.polarity).toBe(AdvicePolarity.Negate);
    expect(warning.args.find(arg => arg.role === AdviceArgumentRole.Amount)?.quantity?.value).toBe(1);
    expect(warning.args.find(arg => arg.role === AdviceArgumentRole.Time)?.text).toBe(time);
    expect(parsed.fhir[0].timing).toBeUndefined();
    if (source.includes("each eye")) {
      for (const options of [undefined, { locale: "en" }]) {
        const applied = parseSig("Do not instill 1 drop in each eye daily.", options);
        for (const input of [applied.meta.canonical.course!, fresh(applied.fhir), fresh(applied.fhirNext)]) {
          expect(nextDueDoses(input, query)).toEqual([]);
          expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
            .toBe("Do not instill 1 drop in each eye daily.");
          expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
            .toBe("ห้ามหยอดตาข้างละ 1 หยด ทุกวัน.");
        }
      }
    }
    const locale = time === "วันละ 2 ครั้ง" ? "th" : "en";
    for (const dosage of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(formatSig(dosage, "long", { locale, realizationMode: "normalized" })).toBe(
        locale === "th" ? source + "." : source);
    }
  });

  it.each([
    ["Do not instill 2 drops in each eye daily.", "ห้ามหยอดตาข้างละ 2 หยด ทุกวัน."],
    ["Do not instill 2 drops in each ear twice daily.", "ห้ามหยอดหูข้างละ 2 หยด วันละ 2 ครั้ง."],
    ["Do not instill 1 drop in the left eye daily.", "ห้ามหยอด 1 หยดในตาซ้ายทุกวัน."]
  ])("preserves the selected quantity and anatomy in %s", (source, thai) => {
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(source);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe(thai);
    }
  });

  it("distinguishes a binding one-day maximum from the same cadence without it", () => {
    const order = "Take 1 tablet every 8 hours as needed for pain.";
    for (const maximum of [false, true]) {
      const p = parseSig(order + (maximum ? " Do not exceed 2 tablets in 24 hours." : ""));
      for (const dosage of [p.meta.canonical.course!, fresh(p.fhir), fresh(p.fhirNext)]) {
        const supply = calculateTotalUnits({ dosage, from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
          timeZone: "UTC", durationValue: 1, durationUnit: FhirPeriodUnit.Day });
        expect(supply).toMatchObject({ totalUnits: maximum ? 2 : 3, unit: "tab" });
      }
    }
  });

  it.each([
    ["Do not take 1 tablet daily. Take 1 tablet twice daily.", 14],
    ["Take 1 tablet twice daily. Do not exceed 2 tablets per day.", 14],
    ["Take 1 tablet every 8 hours as needed for pain. Do not exceed 3 tablets in 24 hours.", 21],
    ["Take 1 tablet at 8 am and 8 pm daily. Do not take the morning dose on Sunday.", 13]
  ] as const)("retains the independent administration and limits in %s", (source, total) => {
    const parsed = parseSig(source);
    for (const dosage of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      if (source === "Take 1 tablet every 8 hours as needed for pain. Do not exceed 3 tablets in 24 hours.") {
        expect(importCanonicalCourse(dosage).stages[0].administrations[0].limits).toMatchObject([{
          scope: "period", amount: { value: 3, unit: "tab" }, period: { value: 24, unit: "h" }
        }]);
      }
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(total);
      if (source === "Take 1 tablet twice daily. Do not exceed 2 tablets per day.") {
        const member = importCanonicalCourse(dosage).stages[0].administrations[0];
        expect(member.limits).toMatchObject([{ scope: "period",
          amount: { value: 2, unit: "tab" }, period: { value: 1, unit: "d" } }]);
      }
    }
  });

  it.each(["Do not take the medication every 8 hours.", "Do not take 1 tablet daily as needed for pain."])(
    "preserves the complete warning without a positive schedule in %s", source => {
      const parsed = parseSig(source);
      expect(parsed.fhir[0].asNeeded).toBeUndefined();
      for (const dosage of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
        expect(nextDueDoses(dosage, query)).toEqual([]);
        expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toBe(source);
        expect(formatSig(dosage, "short", { locale: "en", realizationMode: "normalized" })).toBe("");
      }
    }
  );

  it("keeps the need qualifier on the action it modifies", () => {
    const warning = parseSig("Do not take 1 tablet daily as needed for pain. Take 1 capsule every morning.");
    const permission = parseSig("Do not take 1 tablet daily. Take 1 capsule as needed for pain.");
    const sequence = parseSig("Do not take 1 tablet when needed then take 2 capsules each morning.");
    for (const dosage of [sequence.meta.canonical.course!, fresh(sequence.fhir), fresh(sequence.fhirNext)]) {
      const label = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      expect(label).toContain("Do not take 1 tablet when needed.");
      expect(label).toContain("Take 2 capsules");
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(14);
    }
    expect(warning.fhir[0].asNeeded).toBeUndefined();
    expect(permission.fhir[0].asNeeded).toBe(true);
    expect(permission.fhir[0].timing).toBeUndefined();
    for (const dosage of [warning.meta.canonical.course!, fresh(warning.fhir), fresh(warning.fhirNext)]) {
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(7);
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" })).toContain("as needed for pain");
    }
  });
});

describe("Measured rinse limits and independently supplied round ownership", () => {
  const base = "Rinse 10 mL for 30 seconds twice daily ";
  const start = "2027-01-04T00:00:00Z";
  const rounds = (...clocks: string[]) => ({ from: start, orderedAt: start, timeZone: "UTC", limit: clocks.length,
    frequencyDefaults: { byCode: { [clocks.length === 1 ? "QD" : "BID"]: clocks },
      byFrequency: { ["freq:" + clocks.length + "/d"]: clocks } } });
  const invalid = expect.objectContaining({ code: "timing-required" });

  it.each([
    ["15 minutes before 08:00 or 20:00", "19:45", "19:55"],
    ["15 minutes before 08:00 or half an hour after 17:00", "17:30", "17:31"]
  ])("enforces each measured alternative in %s", (limits, second, early) => {
    for (const { input, graph } of views(base + limits)) {
      const options = graph.actions[0].args.find(arg => arg.clockAlternatives)?.clockAlternatives;
      expect(options?.[0].quantity).toMatchObject({ value: 15, unit: "min" });
      expect(options?.[1].quantity).toMatchObject(second === "19:45" ?
        { value: 15, unit: "min" } : { value: 0.5, unit: "h" });
      expect(nextDueDoses(input, rounds("07:45", second)).map(t => t.slice(11, 16))).toEqual(["07:45", second]);
      const query = rounds("07:45", early);
      expect(() => nextDueDosesDetailed(input, query)).toThrow(invalid);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day })).toThrow(invalid);
    }
  });

  it.each(["20:00", "before 20:00", "after 17:00"])("resets the shared offset only at a new governor in %s", right => {
    for (const { graph } of views("Reinsert the ring 15 minutes before 08:00 or " + right)) {
      const options = graph.actions[0].args.find(arg => arg.clockAlternatives)?.clockAlternatives;
      expect(options?.[0].quantity?.value).toBe(15);
      expect(options?.[1].quantity?.value).toBe(right === "20:00" ? 15 : undefined);
    }
  });

  it.each(["span", "index", "empty", "disjoint"])("resolves the supplied round owner from %s", owner => {
    const sourceText = "Rinse before 09:00";
    const action: AdviceFrame = { force: AdviceForce.Instruction,
      predicate: { lemma: "rinse", semanticClass: "cleanse", display: "Rinse" },
      span: { start: 0, end: sourceText.length }, sourceText, args: [
        { role: AdviceArgumentRole.Time, relation: AdviceRelation.Before, text: "09:00", normalized: "09:00:00" }
      ] };
    const graph: CanonicalInstructionGraph = { sourceText: sourceText + ". Apply.", actions: [action],
      primaryAdministrationSpan: owner === "disjoint" ? { start: 20, end: 25 } : { start: 0, end: 5 },
      ...(owner === "index" ? { primaryOwnership: { administrationActionIndex: 0 } } :
        owner === "empty" ? { primaryOwnership: {} } : {}) };
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 10, unit: "mL" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      extension: [buildInstructionGraphExtension(graph)!] };
    for (const input of [fresh(row), fresh([row])]) {
      expect(nextDueDoses(input, rounds("08:00"))[0]).toContain("T08:00");
      if (owner === "index" || owner === "span") {
        expect(() => nextDueDoses(input, rounds("10:00"))).toThrow(invalid);
        expect(() => calculateTotalUnits({ dosage: input, ...rounds("10:00"),
          durationValue: 1, durationUnit: FhirPeriodUnit.Day })).toThrow(invalid);
      } else expect(nextDueDoses(input, rounds("10:00"))[0]).toContain("T10:00");
    }
  });

  it("keeps a shared conjunctive offset off the preceding ring object", () => {
    for (const { graph } of views("Reinsert the ring 15 minutes before 08:00 and 20:00")) {
      const args = graph.actions[0].args;
      expect(args.find(arg => arg.role === AdviceArgumentRole.Object)?.text).toBe("the ring");
      expect(args.filter(arg => arg.role === AdviceArgumentRole.Time).map(arg => arg.quantity?.value)).toEqual([15, 15]);
    }
  });
});

describe("Clinic qualifications on a spatial site and an IV route", () => {
  const system = "http://snomed.info/sct";
  const daily = { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } };
  const nominal = "ข้อศอกซ้ายด้านนอก";
  for (const kind of ["same", "stock", "independent"]) it.each([5, 6])(
    "preserves the " + kind + " spatial target in R%s", version => {
    const text = "left elbow";
    const coding = [{ system, code: "368148009", display: text,
      ...(kind !== "stock" ? { _display: withPrimitiveTranslation(undefined, "th", nominal) } : {}) }];
    const target = kind === "independent" ? { text: "right wrist" } : { text };
    const site = { text, coding, extension: [{ url: "urn:ezmedicationinput:body-site-spatial-relation",
      extension: [{ url: "relationText", valueString: "above" },
        { url: "target", valueCodeableConcept: target }] }] };
    const row = { method: { text: "Apply" }, doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
      site, timing: daily };
    const input = version === 5 ? fresh(row) :
      fresh({ step: [{ component: [{ ...row, site: { concept: site } }] }] });
    const output = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    const label = kind === "stock" ? "ข้อศอกซ้าย" : nominal;
    expect(output.split(label), output).toHaveLength(2);
    expect(output).toContain("เหนือ" + (kind === "independent" ? "ข้อมือขวา" : label));
  });

  it.each([true, false])("keeps a Thai-only line technique with the IV route when present %s", qualified => {
    const text = "Intravenous route", line = "ผ่านสายให้น้ำเกลือเดิม";
    const coding = [{ system, code: "47625008", display: text,
      ...(qualified ? { _display: withPrimitiveTranslation(undefined, "th", line) } : {}) }];
    const row = { doseAndRate: [{ doseQuantity: { value: 500, unit: "mL" } }],
      route: { text, coding }, timing: daily };
    for (const input of [fresh(row), fresh({ step: [{ component: [row] }] })]) {
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toMatch(/intravenous|\bIV\b/i);
      expect(en.split(line)).toHaveLength(qualified ? 2 : 1);
      expect(hasUntranslatedText(input, "en")).toBe(qualified);
      expect(hasUntranslatedText(input, "th")).toBe(false);
      if (qualified)
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(line);
    }
  });
});

describe("Independent time and condition wording on imported actions", () => {
  const R = AdviceRelation, A = AdviceArgumentRole;
  function inputs(args: AdviceFrame["args"], relations?: CanonicalInstructionGraph["relations"], warning = false) {
    const action: AdviceFrame = warning ? {
      force: AdviceForce.Warning, polarity: AdvicePolarity.Negate, span: { start: 0, end: 12 },
      sourceText: "Do not drive", predicate: { lemma: "drive", display: "Drive", semanticClass: "activity" }, args
    } : {
      force: AdviceForce.Sequence, span: { start: 0, end: 0 }, sourceText: "",
      predicate: { lemma: "call", display: "Call", semanticClass: "counsel" },
      args: [{ role: A.Object, text: "the clinic", i18n: { en: "the clinic", th: "คลินิก" } }, ...args]
    };
    const graph: CanonicalInstructionGraph = { actions: [action], sourceText: "", sourceLocale: "en", relations };
    const row: FhirDosage = { extension: [buildInstructionGraphExtension(graph)!] };
    return [importCanonicalCourse(fresh(row)), fresh(row), fresh(toDosageDetails([fresh(row)]))];
  }

  it.each(["08:00 every other Monday", "15 minutes before 08:00 every other Monday"])(
    "keeps one complete measured lead for %s", label => {
      for (const input of inputs([{ role: A.Time, text: label, normalized: "08:00", relation: R.Before,
        quantity: { value: 15, unit: "min" }, i18n: { en: label } }])) {
        expect(preview(input, "en")).toMatch(/^Call the clinic 15 minutes before 08:00 every other Monday\.$/iu);
      }
    });

  it.each(["dressing change", "the dressing change", "30 minutes after changing the dressing"])(
    "keeps the complete measured event for %s", label => {
      const text = "30 minutes after the dressing change";
      for (const input of inputs([{ role: A.Time, text, relation: R.After,
        quantity: { value: 30, unit: "min" }, i18n: { en: label } }])) {
        expect(preview(input, "en")).toBe("Call the clinic " + (label.startsWith("30 ") ? label : text) + ".");
      }
    });

  it.each([false, true])("retains both bounds with the offset known %s", known => {
    const quantity = known ? { value: 15, unit: "min" } : { unit: "min", fieldMetadata: {
      value: { _valueDecimal: { extension: [{ url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason",
        valueCode: "unknown" }] } }
    } };
    for (const input of inputs([{ role: A.Time, text: "", clockAlternatives: [{ relation: R.After, time: "07:00:00",
      and: [{ relation: R.Before, time: "09:00:00", quantity }] }] }])) {
      const en = preview(input, "en"), th = preview(input, "th");
      expect(en).toMatch(/after 07:00.*before 09:00/i);
      expect(th).toMatch(/หลัง.*07:00.*ก่อน.*09:00/);
      if (known) {
        expect(en).toContain("15 minutes before");
        expect(en).not.toMatch(/review/i);
      } else {
        expect(en).toMatch(/requires review/i);
        expect(th).toContain("ต้องตรวจสอบ");
        expect(en).not.toMatch(/\b0 minutes/);
      }
    }
  });

  it.each(["09:00:00.000", "09:00:01"])("compares precise bounds without changing %s", time => {
    const text = "before 09:00 or after 17:00";
    for (const input of inputs([{ role: A.Time, text, clockAlternatives: [
      { relation: R.Before, time }, { relation: R.After, time: "17:00:00" }] }])) {
      const en = preview(input, "en");
      expect(en).toContain(text);
      expect(en.match(/17:00/g)).toHaveLength(time.endsWith(".000") ? 1 : 2);
      if (time.endsWith("01")) expect(en).toContain(time);
      const frame = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!.actions[0];
      expect(frame.args.find(arg => arg.role === A.Time)?.clockAlternatives?.[0].time).toBe(time);
    }
  });

  it.each([false, true])("keeps the inline qualifier with a worsening renderer present %s", available => {
    const adapter = getInstructionActionLocaleAdapter("en");
    const condition = { role: A.Condition, text: "dizziness" }, inline = "dizziness while standing";
    try {
      if (!available) registerInstructionActionLocaleAdapter({ ...adapter, renderConditionWorsening: undefined });
      for (const input of inputs([{ ...condition, text: "dizziness worsens", relation: R.If, i18n: { en: inline } }],
        [{ kind: R.If, toActionIndex: 0, text: "if dizziness worsens", condition: { ...condition, aspect: "worsens" } }], true)) {
        const en = preview(input, "en");
        expect(en.match(/dizziness while standing/gi)).toHaveLength(1);
        expect(en.match(/worsens/gi)).toHaveLength(1);
        expect(en).toMatch(/^Do not drive if /i);
      }
    } finally { if (!available) registerInstructionActionLocaleAdapter(adapter); }
  });

  it.each(["first", "last", "agree", "conflict"])("uses a unanimous supplied display with translation %s", mode => {
    const display = "Dizziness on standing", th = "เวียนศีรษะขณะยืน";
    const coding = { system: "urn:clinic:findings", code: "dizzy", display };
    const translated = (wording: string) => ({ ...coding, _display: withPrimitiveTranslation(undefined, "th", wording) });
    const codings = [mode === "last" ? coding : translated(th),
      mode === "first" ? coding : translated(mode === "conflict" ? "เวียนศีรษะ" : th)];
    for (const input of inputs([], [{ kind: R.If, toActionIndex: 0, condition: { role: A.Condition, text: "", codings } }])) {
      const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
      expect(graph.relations![0].condition).toMatchObject({ codings: [coding, coding] });
      expect(preview(input, "th")).toContain(mode === "conflict" ? display : th);
    }
  });

  it("uses the registered site cadence provider for a complete literal or retains the source", () => {
    const locale = "qv", previous = getInstructionActionLocaleAdapter(locale);
    const cadence = "each clinic day", full = "Do not instill 1 drop in each eye " + cadence;
    const graph: CanonicalInstructionGraph = { sourceText: full, sourceLocale: "en", actions: [{
      force: AdviceForce.Warning, polarity: AdvicePolarity.Negate, relation: R.In,
      predicate: { lemma: "instill", display: "Instill", semanticClass: "administer" },
      sourceText: full, span: { start: 0, end: full.length }, args: [
        { role: A.Amount, text: "1 drop", quantity: { value: 1, unit: "drop" }, span: { start: 15, end: 21 } },
        { role: A.Site, text: "each eye", span: { start: 25, end: 33 } },
        { role: A.Time, text: cadence, span: { start: full.indexOf(cadence), end: full.length } }
      ]
    }] };
    const seen: string[] = [];
    try {
      for (const accepted of [true, false]) {
        const provider = { ...getInstructionActionLocaleAdapter("en"), locale, cadenceAdjunct(text: string) {
          seen.push(text);
          return accepted && text === cadence ? "QV clinic cadence" : undefined;
        } };
        registerInstructionActionLocaleAdapter(provider);
        const wording = realizeInstructionGraph(graph, locale, { preferSourceText: false });
        expect(wording).toContain(accepted ? "QV clinic cadence" : cadence);
        expect(wording).not.toMatch(/at (?:QV clinic cadence|each clinic day)/);
      }
      expect(seen).toEqual([cadence, cadence]);
    } finally { registerInstructionActionLocaleAdapter({ ...previous, locale }); }
  });
});

describe("Independent qualifications in clinical agreement", () => {
  const clinical = { mode: "clinical" } as const;
  const daily = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
  function eye(display: string, other?: string): import("../src/types").FhirR6DosageInstruction {
    const coding = { system: "urn:clinic:observations", code: "eye-pain", display };
    const codes = other ? [coding, { ...coding, display: other }] : [coding];
    return { step: [{ component: [{ doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: daily }, condition: [{ code: { text: "eye pain" }, valueBoolean: true, text: "eye pain", extension: [{
        url: "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
        extension: [{ url: "predicate", extension: [
          { url: "kind", valueCode: "state" }, { url: "name", valueString: "eye pain" },
          { url: "text", valueString: "eye pain" }, { url: "expected", valueBoolean: true },
          { url: "wording", extension: [
            { url: "role", valueCode: "condition" }, { url: "text", valueString: "eye pain" },
            ...codes.map(valueCoding => ({ url: "argumentCoding", valueCoding }))
          ] }
        ] }]
      }] }]
    }] }] };
  }

  it("retains laterality carried only by the repeated finding display", () => {
    const left = eye("left eye pain"), right = eye("right eye pain");
    expect(importCanonicalCourse(left).stages[0].administrations[0].predicate).toMatchObject({
      kind: "state", wording: { codings: [{ code: "eye-pain", display: "left eye pain" }] }
    });
    expect(compareDosages(left, eye("left eye pain"), clinical).status).toBe("equivalent");
    expect(compareDosages(eye("Pain in eye"), eye("ปวดตา"), clinical).status).toBe("equivalent");
    expect(compareDosages(left, right, clinical).status).toBe("indeterminate");
    expect(compareDosages(right, left, clinical).status).toBe("indeterminate");
  });

  it("pairs displays by meaning when the same finding is repeated in a different order", () => {
    const a = eye("eye pain", "left eye pain");
    expect(compareDosages(a, eye("left eye pain", "eye pain"), clinical).status).toBe("equivalent");
    expect(compareDosages(a, eye("eye pain", "right eye pain"), clinical).status).toBe("indeterminate");
  });

  function round(normalized: string, reverse = false): import("../src/types").FhirR6DosageInstruction {
    const options = ["07:00:00", "08:00:00"].map(time => ({ relation: AdviceRelation.After as const, time }));
    const graph: CanonicalInstructionGraph = { sourceLocale: "en", sourceText: "",
      primaryOwnership: { administrationActionIndex: 0 }, actions: [{
        force: AdviceForce.Sequence, span: { start: 0, end: 0 }, sourceText: "",
        predicate: { lemma: "rinse", display: "Rinse" },
        args: [{ role: AdviceArgumentRole.Time, text: "", relation: AdviceRelation.Before,
          normalized, clockAlternatives: reverse ? options.reverse() : options }]
      }] };
    return { step: [{ component: [{ timing: { repeat: daily }, doseAndRate: [{ doseQuantity: { value: 10, unit: "mL" } }],
      extension: [buildInstructionGraphExtension(graph)!] }] }] };
  }

  it("compares the independent upper limit as well as the choice of lower limits", () => {
    const early = round("10:00:00"), late = round("11:00:00");
    const query = { from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 1,
      frequencyDefaults: { byFrequency: { "freq:1/d": ["10:30"] } } };
    expect(nextDueDoses(late, query)).toEqual(["2027-01-01T10:30:00+00:00"]);
    expect(() => nextDueDoses(early, query)).toThrow(/time limits/i);
    expect(compareDosages(late, round("11:00", true), clinical).status).toBe("equivalent");
    expect(compareDosages(early, late, clinical).status).toBe("different");
  });

  function call(posture: string, value = 90, leaf = false, commonLabel = false): import("../src/types").FhirR6DosageInstruction {
    const text = "SBP < " + value + " mmHg";
    const graph: CanonicalInstructionGraph = { sourceLocale: "en", sourceText: "", actions: [{
      force: AdviceForce.Instruction, predicate: { lemma: "call", semanticClass: "communication", display: "Call" },
      sourceText: "", args: [], span: { start: 0, end: 0 }
    }], relations: [{ kind: AdviceRelation.If, toActionIndex: 0, condition: {
      role: AdviceArgumentRole.Condition, text: "", measurement: { kind: "measurement", name: "sbp",
        operation: "lt", unit: "mmHg", value, text },
      i18n: leaf ? { "en-GB": posture + " " + text } : commonLabel ? { "en-GB": text } : undefined,
      sourceExtensions: leaf ? undefined : [{ url: "measurement", extension: [{ url: "text", valueString: text,
        _valueString: withPrimitiveTranslation(undefined, "en-GB", posture + " " + text) }] }]
    } }] };
    return { step: [{ component: [{ timing: { repeat: daily }, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      extension: [buildInstructionGraphExtension(graph)!] }] }] };
  }

  it("compares the underlying measurement translation even with identical leaf labels in exact mode", () => {
    const exact = { policy: { unknownContent: "exact" as const } };
    const standing = call("standing", 90, false, true);
    expect(compareDosages(standing, call("seated", 90, false, true), exact).status).toBe("different");
    expect(compareDosages(standing, fresh(standing), exact).status).toBe("equivalent");
  });

  it("compares a compound qualifier with no scalar text", () => {
    const label = (posture: string) => {
      const graph: CanonicalInstructionGraph = { sourceLocale: "en", sourceText: "", actions: [{
        force: AdviceForce.Instruction, predicate: { lemma: "call", semanticClass: "communication", display: "Call" },
        sourceText: "", args: [], span: { start: 0, end: 0 }
      }], relations: [{ kind: AdviceRelation.If, toActionIndex: 0, condition: {
        operator: "all", operands: ["dizziness", "nausea"].map(text => ({ role: AdviceArgumentRole.Condition, text })),
        sourceExtensions: [{ url: "text", _valueString: withPrimitiveTranslation(undefined, "en",
          "dizziness and nausea while " + posture) }]
      } }] };
      return { step: [{ component: [{ timing: { repeat: daily }, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], extension: [buildInstructionGraphExtension(graph)!] }] }] };
    };
    const standing = label("standing");
    expect(JSON.stringify(standing)).toContain("while standing");
    expect(compareDosages(standing, label("seated"), clinical).status).toBe("indeterminate");
    expect(compareDosages(standing, label("standing"), clinical).status).toBe("equivalent");
  });

  it("keeps the rendered pressure posture separate from the numeric cutoff", () => {
    const standing = call("standing"), seated = call("seated");
    expect(compareDosages(call("standing", 90, true), call("seated", 90, true), clinical).status).toBe("indeterminate");
    expect(preview(standing, "en-GB")).toContain("standing SBP < 90 mmHg");
    expect(preview(seated, "en-GB")).toContain("seated SBP < 90 mmHg");
    expect(compareDosages(standing, call("standing"), clinical).status).toBe("equivalent");
    expect(compareDosages(standing, call("seated", 80), clinical).status).toBe("different");
    expect(compareDosages(standing, seated, clinical).status).toBe("indeterminate");
  });
});

it.each(["ตาทั้งสองข้าง ข้างละ", "ตา ข้างละ", "ตาข้างละ", "ตาทั้งสองข้าง", "ตาแต่ละข้าง"])(
  "keeps the oral need separate from a measured instillation in %s", site => {
    const eye = "หยอด" + site + " 2 หยด วันละครั้ง";
    const options = { locale: "th" };
    const parsed = parseSig("รับประทาน 1 เม็ด เมื่อมีอาการปวด " + eye, options);
    expect(parsed.fhir.map(row => row.doseAndRate?.[0].doseQuantity?.value)).toEqual([1, 2]);
    const [tablet, drops] = parsed.fhir;
    expect(tablet.asNeeded).toBe(true);
    expect(tablet.site).toBeUndefined();
    expect(tablet.timing).toBeUndefined();
    expect(drops.asNeeded).not.toBe(true);
    expect(drops.site?.coding?.[0]?.code).toBe("40638003");
    expect(drops.timing?.repeat?.frequency).toBe(1);
    for (const dosage of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const text = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toMatch(/1 tablet orally as needed for pain/i);
      expect(text).toMatch(/2 drops once daily in each eye/i);
    }
    const single = parseSig(eye, options);
    for (const dosage of [single.meta.canonical.course!, fresh(single.fhir), fresh(single.fhirNext)]) {
      expect(calculateTotalUnits({ dosage, durationValue: 7, durationUnit: FhirPeriodUnit.Day,
        orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
        frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } } })).toMatchObject({ totalUnits: 28, unit: "drop" });
    }
  }
);

it("keeps the tablet clock separate from the following daily dose in each eye", () => {
  const result = parseSig("รับประทาน 1 เม็ด เวลา 20:00 น. หยอดตาทั้งสองข้าง ข้างละ 2 หยด วันละครั้ง", { locale: "th" });
  expect(result.fhir.map(row => row.doseAndRate?.[0].doseQuantity?.value)).toEqual([1, 2]);
  expect(result.fhir[0].timing?.repeat?.timeOfDay).toEqual(["20:00:00"]);
  expect(result.fhir[0].site).toBeUndefined();
  expect(result.fhir[1].site?.coding?.[0]?.code).toBe("40638003");
  expect(result.fhir[1].timing?.repeat?.frequency).toBe(1);
  expect(result.fhir[1].timing?.repeat?.timeOfDay).toBeUndefined();
});

describe("per-target labels and measured directions after export", () => {
  it.each(["ตาทั้งสองข้าง", "ตาสองข้าง", "ตา 2 ข้าง"])(
    "keeps the distribution outside the lookup for %s while consuming it with the dose", head => {
      const source = "หยอด" + head + " ข้างละ 2 หยด วันละครั้ง";
      const p = parseSig(source, { locale: "th" });
      expect(p.meta.leftoverText).toBeFalsy();
      const range = p.meta.canonical.clauses[0].site!.range!;
      expect(source.slice(range.start, range.end)).toBe(head);
      for (const dosage of [p.meta.canonical.course!, fresh(p.fhir), fresh(p.fhirNext)]) {
        const member = importCanonicalCourse(dosage).stages[0].administrations[0];
        expect(member.targetCount).toBe(2);
        expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "drop" });
        const from = "2027-01-04T00:00:00Z";
        expect(calculateTotalUnits({ dosage, orderedAt: from, from, timeZone: "UTC",
          durationValue: 2, durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: 8, unit: "drop" });
      }
    }
  );

  it.each([
    ["1", "en", "Take 1 tablet daily.", "th", "รับประทานครั้งละ 1 เม็ด วันละครั้ง.", "Take with food."],
    ["1", "th", "รับประทาน 1 เม็ด วันละครั้ง", "en", "Take 1 tablet orally once daily.", "รับประทานพร้อมอาหาร"],
    ["2", "th", "หยอดตาข้างละ 2 หยด วันละครั้ง", "en", "Instill 2 drops once daily in each eye.", "หยอดตาข้างละ 2 หยด หลังอาหาร"],
    ["2", "en", "Instill 2 drops into each eye once daily.", "th", "หยอดตาข้างละ 2 หยด วันละครั้ง.", "Instill after breakfast."]
  ])("retains a dose of %s across projections from %s for %s", (amount, locale, source, target, expected, supplied) => {
    const p = parseSig(source, { locale });
    const c = p.meta.canonical.course!;
    const wire = projectCanonicalCourse(c);
    const options = { locale: target, realizationMode: "normalized" as const };
    expect(formatSig(c, "long", options)).toBe(expected);
    for (const view of [p.fhir, p.fhirNext, wire.fhir, wire.fhirNext]) {
      const dosage = fresh(view);
      const a = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(a.amounts?.[0]?.quantity?.value).toBe(Number(amount));
      expect(formatSig(dosage, "long", options)).toBe(expected);
    }
    const independent = { ...wire.fhirNext, renderedInstruction: supplied };
    const preview = formatSig(fresh(independent), "long", options);
    expect(preview).toContain(supplied);
    expect(preview).toContain(expected.slice(0, -1));
  });
});

// Selected clinical wording additions
import { measurementConditionWordingCovered as coversReading } from "../src/instruction-graph";

describe("Selected clinical wording and temporal complements", () => {
  const empty = { start: 0, end: 0 };
  const role = AdviceArgumentRole.Condition as const;
  const label = (input: Parameters<typeof formatSig>[0], locale = "en") =>
    formatSig(input, "long", { locale, realizationMode: "normalized" });
  function graphViews(graph: CanonicalInstructionGraph) {
    const row: FhirDosage = { extension: [buildInstructionGraphExtension(graph)!] };
    const details = fresh(toDosageDetails([row]));
    return [importCanonicalCourse(fresh(row)), fresh(row), details, fresh(toFhirR5Dosages(details)[0])];
  }
  const phrase = "45 minutes to 1 hour before 08:00";
  function reinsert(clock: string, negative: boolean, text = phrase) {
    return graphViews({ sourceLocale: "en", sourceText: "", actions: [{
      force: AdviceForce.Instruction, ...(negative ? { polarity: AdvicePolarity.Negate } : {}),
      predicate: { lemma: "reinsert", display: "Reinsert", semanticClass: "manipulate" },
      relation: AdviceRelation.Before, span: empty, sourceText: "",
      args: [{ role: AdviceArgumentRole.Object, text: "the ring", i18n: { th: "วงแหวน" } },
        { role: AdviceArgumentRole.Time, relation: AdviceRelation.Before, normalized: clock, text }]
    }] });
  }
  it.each(["08:00", "08:00:00"])("keeps the full mixed-unit lead before %s", clock => {
    for (const input of reinsert(clock, false)) {
      expect(label(input)).toContain(phrase);
      expect(label(input)).toMatch(/(?:^|[.;]\s*)reinsert the ring\b/iu);
      expect(importCanonicalCourse(input).stages[0].administrations[0].syntax?.instructionGraph?.actions[0].args[1])
        .toMatchObject({ normalized: clock, text: phrase });
    }
  });
  it.each(["08:00", "08:00:00"])("retains the same complete lead under negation at %s", clock => {
    for (const input of reinsert(clock, true)) {
      expect(label(input)).toBe("Do not reinsert the ring " + phrase + ".");
      expect(label(input, "th")).toContain("ห้ามใส่กลับวงแหวน");
      expect(label(input, "th")).toContain(phrase);
    }
  });
  it("keeps one governor on a bare clock and rejects another clock as evidence", () => {
    for (const input of reinsert("08:00", true, "08:00")) {
      expect(label(input)).toBe("Do not reinsert the ring before 08:00.");
      expect(label(input, "th")).toBe("ห้ามใส่กลับวงแหวนก่อน08:00.");
    }
    for (const clock of ["08:00:01", "09:00"]) for (const input of reinsert(clock, false)) {
      expect(label(input)).not.toContain(phrase);
      expect(label(input)).toContain(clock);
    }
  });
  const call: AdviceFrame = { force: AdviceForce.Caution, sourceText: "", span: empty, args: [],
    predicate: { lemma: "call", display: "Call", semanticClass: "communicate" } };
  const pressure = { kind: "measurement", name: "SBP", operation: "lt", value: 90,
    unit: "mmHg", text: "SBP < 90 mmHg" } as const;
  it.each(["SBP < 90 mmHg", "SBP < 90 mmHg persists", "SBP stays below 90 mmHg"])(
    "states both the comparison and its persistence exactly once for %s", wording => {
      const condition = { role, text: wording, measurement: pressure, aspect: "persists" as const };
      for (const input of graphViews({ sourceLocale: "en", sourceText: "", actions: [call],
        relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: "If " + wording, condition }] })) {
        expect(label(input).match(/\b(?:persists|stays)\b/giu)).toHaveLength(1);
        expect(label(input).match(/90/gu)).toHaveLength(1);
        expect(label(input)).toContain(wording);
      }
    });
  it.each(["or", "and"])("keeps two caution actions under one guard joined by %s without connector metadata", connector => {
    const lead = "If dizziness persists", head = "call the clinic", tail = "seek urgent care";
    const sourceText = lead + ", " + head + " " + connector + " " + tail;
    const actions = [head, tail].map((text, index) => ({ force: AdviceForce.Caution,
      predicate: { lemma: index ? "seek" : "call", semanticClass: "communicate", display: index ? "Seek" : "Call" },
      span: { start: sourceText.indexOf(text), end: sourceText.indexOf(text) + text.length }, sourceText: text,
      args: [{ role: AdviceArgumentRole.Object, text: index ? "urgent care" : "the clinic" }] }));
    const relations = actions.map((_, toActionIndex) => ({ kind: AdviceRelation.If, toActionIndex,
      span: { start: 0, end: lead.length }, text: lead,
      condition: { role, text: "dizziness", aspect: "persists" as const } }));
    for (const input of graphViews({ sourceText, sourceLocale: "en", actions, relations })) {
      const en = label(input);
      expect(en.match(/dizziness persists/giu)).toHaveLength(1);
      expect(en.toLowerCase()).toContain(head + " " + connector + " " + tail);
    }
  });
  it("uses the installed partitive meaning and retains an independent administered amount", () => {
    const original = get628675Pack("en")!;
    const render = (name: string) => realizeInstructionGraph({ sourceLocale: "en", sourceText: "", actions: [{
      predicate: { lemma: "chew", display: "Chew", semanticClass: "manipulate" },
      force: AdviceForce.Instruction, span: empty, sourceText: "", args: [
        { role: AdviceArgumentRole.Amount, text: "2 tablets", quantity: { value: 2, unit: "tab" } },
        { role: AdviceArgumentRole.Object, text: name }
      ]
    }] }, "en", { preferSourceText: false });
    register628675Pack({ ...original, apply(tokens, input) {
      return original.apply(tokens, input).map(token => token.lower === "partx" ? { ...token, canonical: "of" } : token);
    } });
    try {
      for (const connector of ["of", "partx"])
        expect(render("2 tablets " + connector + " calcium carbonate")).toBe("Chew 2 tablets " + connector + " calcium carbonate");
      expect(render("10 mg per 2 tablets")).toContain("2 tablets 10 mg per 2 tablets");
    } finally { register628675Pack(original); }
  });
  it("ends Call at its own cadence before a decimal tablet dose", () => {
    const [first] = parseInstructionActions("Call the clinic daily\n1.25 tablets at 8 am");
    expect(first.sourceText).toBe("Call the clinic daily");
    expect(first.args.some(argument => argument.normalized === "01:25:00")).toBe(false);
    const [clock] = parseInstructionActions("Call the clinic daily at 1.25 pm");
    expect(clock.args.some(argument => argument.normalized === "13:25:00")).toBe(true);
  });
  it.each(["after breakfast or after dinner", "after dinner"])("keeps %s out of the ring Object", time => {
    const source = "Reinsert the ring " + time;
    const [action] = parseInstructionActions(source);
    expect(action.args.find(argument => argument.role === AdviceArgumentRole.Object)?.text).toBe("the ring");
    const selected = action.args.filter(argument => argument.role === AdviceArgumentRole.Time);
    expect(selected).toHaveLength(1);
    expect(selected[0].relation).toBe(AdviceRelation.After);
    expect(selected[0].text).toBe(time.slice(6));
    expect(realizeInstructionGraph({ sourceLocale: "en", sourceText: source, actions: [action] },
      "en", { preferSourceText: false })).toBe(source);
  });
  it("keeps both independent meal limits when the coordinator is additive", () => {
    const [action] = parseInstructionActions("Reinsert the ring after breakfast and after dinner");
    expect(action.args.find(argument => argument.role === AdviceArgumentRole.Object)?.text).toBe("the ring");
    expect(action.args.filter(argument => argument.role === AdviceArgumentRole.Time)
      .map(time => [time.text, time.relation]))
      .toEqual([["breakfast", AdviceRelation.After], ["dinner", AdviceRelation.After]]);
  });
  it("recognizes a supplied Celsius comparison without inventing a second threshold", () => {
    const wording = "temperature greater than 38 Cel";
    const measurement = { kind: "measurement", name: "temperature", operation: "gt",
      value: 38, unit: "Cel", text: "temperature > 38 Cel" } as const;
    const condition = { role, text: measurement.text, measurement, i18n: { en: wording } };
    expect(coversReading(condition, "en", wording, true)).toBe(true);
    expect(coversReading(condition, "en")).toBe(true);
    expect(coversReading(condition, "en", "temperature greater than 38 kg")).toBe(false);
    for (const input of graphViews({ sourceLocale: "en", sourceText: "", actions: [call],
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0, condition }] })) {
      expect(label(input)).toContain(wording);
      expect(label(input).match(/38/gu)).toHaveLength(1);
      expect(hasUntranslatedText(input, "en")).toBe(false);
    }
  });
});

import { getDosageCondition as c37Condition, DOSAGE_CONDITION_R6_LOGIC_URL as c37Logic } from "../src/dosage-course";
import { coversClockWindows as c37CoversClockWindows } from "../src/instruction-graph-ownership";
import { measurementUnitIdentity as c37UnitIdentity } from "../src/medication-condition";

describe("C37 selected clinical identity and source wording", () => {
  const A = AdviceArgumentRole, R = AdviceRelation;
  const label = (input: Parameters<typeof formatSig>[0], locale = "en") =>
    formatSig(input, "long", { locale, realizationMode: "normalized" });
  function inputs(graph: CanonicalInstructionGraph, direct?: string, translated = false) {
    const row: FhirDosage = { extension: [buildInstructionGraphExtension(graph)!],
      ...(direct ? { additionalInstruction: [{ text: direct,
        ...(translated ? { _text: withPrimitiveTranslation(undefined, "en", direct) } : {}) }] } : {}) };
    return [importCanonicalCourse(fresh(row)), fresh(row), fresh(toDosageDetails([row]))];
  }
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
    timeZone: "UTC", frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } }, limit: 1 };
  const call = (sourceText = ""): AdviceFrame => ({
    force: AdviceForce.Instruction, sourceText, span: { start: 0, end: sourceText.length },
    predicate: { lemma: "call", display: "Call", semanticClass: "communication" },
    args: [{ role: A.Object, text: "the clinic", i18n: { th: "คลินิก" } }]
  });
  it.each([[true, false], [true, true], [false, false]] as const)(
    "I07 keeps coded eye triggers distinct when different=%s translated=%s", (different, translated) => {
    const coding = (side: string) => ({ system: "urn:clinic:findings", code: side + "-eye-pain" });
    const inline = { role: A.Condition, relation: R.If, text: "eye pain", coding: coding("right"),
      i18n: { en: "right eye pain", th: "ปวดตาขวา" } };
    const condition = { role: A.Condition, text: "eye pain", coding: {
      ...coding(different ? "left" : "right"), display: different ? "left eye pain" : "right eye pain",
      _display: withPrimitiveTranslation(undefined, "th", different ? "ปวดตาซ้าย" : "ปวดตาขวา")
    }, ...(translated ? { i18n: { en: "left eye pain", th: "ปวดตาซ้าย" } } : {}) };
    const graph: CanonicalInstructionGraph = { sourceLocale: "en", sourceText: "",
      actions: [{ force: AdviceForce.Warning, polarity: AdvicePolarity.Negate,
        sourceText: "Do not drive", span: { start: 0, end: 12 },
        predicate: { lemma: "drive", display: "Drive", semanticClass: "activity" }, args: [inline] }],
      relations: [{ kind: R.If, text: "If eye pain", toActionIndex: 0, condition }] };
    for (const input of inputs(graph)) {
      const en = label(input), th = label(input, "th");
      console.info("C37-I07", different, en, th);
      expect(en).toContain("right eye pain");
      expect(th).toContain("ปวดตาขวา");
      if (different && translated) {
        expect(en).toContain("If eye pain");
        expect(th).toContain("ปวดตาซ้าย");
      } else if (different) {
        // The independent edge retains its authored text and Coding. The
        // right-eye translation cannot label the distinct left-eye finding.
        expect(en).toContain("If eye pain");
        expect(th).toContain("ถ้าeye pain");
        expect(en.match(/eye pain/g)).toHaveLength(2);
      }
      expect(en.match(/right eye pain/g)).toHaveLength(1);
      expect(th.match(/ปวดตาขวา/g)).toHaveLength(1);
      const saved = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
      expect(saved.actions[0].args[0].coding?.code).toBe("right-eye-pain");
      expect(saved.relations![0].condition).toMatchObject({ coding: coding(different ? "left" : "right") });
    }
  });
  it.each([
    ["SBP < 90 mmHg", false], ["SBP stays below 90 mmHg", false],
    ["SBP < 90 mmHg", true], ["SBP stays below 90 mmHg", true]
  ] as const)("I08 keeps persistence beside the direct comparison %s translated=%s", (body, translated) => {
    const head = "Call the clinic", source = head + " if " + body;
    const condition = { role: A.Condition, text: "SBP < 90 mmHg", aspect: "persists" as const,
      measurement: { kind: "measurement", name: "SBP", operation: "lt", value: 90, unit: "mmHg",
        text: "SBP < 90 mmHg" } as const };
    const graph: CanonicalInstructionGraph = { sourceLocale: "en", sourceText: source, actions: [call(source)],
      relations: [{ kind: R.If, text: "if " + body, toActionIndex: 0,
        span: { start: head.length + 1, end: source.length }, condition }] };
    for (const input of inputs(graph, source, translated)) {
      const en = label(input), th = label(input, "th");
      console.info("C37-I08", body, en, th);
      expect(en).toContain(source);
      expect(en.match(/\b(?:persists|stays)\b/gi)).toHaveLength(1);
      if (body.includes("stays")) {
        expect(en.match(/90/g)).toHaveLength(1);
        expect(en).toBe(source + ".");
      }
      expect(th).toMatch(/ต่อเนื่อง|ยัง|persists|stays/);
      expect(importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!.relations![0].condition)
        .toMatchObject({ aspect: "persists", measurement: { value: 90, unit: "mmHg", operation: "lt" } });
    }
  });
  it("M01 recognizes Celsius aliases without changing the supplied threshold", () => {
    expect(c37UnitIdentity("Cel")).toBe(c37UnitIdentity("°C"));
    expect(c37UnitIdentity("Cel")).not.toBe(c37UnitIdentity("°F"));
    const wording = "temperature below 38 °C";
    const condition = { role: A.Condition, text: wording, measurement: {
      kind: "measurement", name: "temperature", operation: "lt", value: 38, unit: "Cel", text: wording
    } as const, i18n: { en: wording } };
    expect(coversReading(condition, "en", wording)).toBe(true);
    expect(coversReading(condition, "en", "temperature below 38 °F")).toBe(false);
    for (const input of inputs({ sourceLocale: "en", sourceText: "", actions: [call()],
      relations: [{ kind: R.If, toActionIndex: 0, condition }] })) {
      expect(label(input)).toContain(wording);
      expect(label(input).match(/38/g)).toHaveLength(1);
      expect(importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!.relations![0].condition)
        .toMatchObject({ measurement: { value: 38, unit: "Cel" } });
    }
  });
  it.each([60, 90])("M06 compares the wording against an authored %s minute lead", minutes => {
    const text = "1 hour before 8 am or after 8 pm";
    const options: NonNullable<AdviceFrame["args"][number]["clockAlternatives"]> = [
      { relation: R.Before, time: "08:00:00", quantity: { value: minutes, unit: "min" } },
      { relation: R.After, time: "20:00:00" }];
    expect(c37CoversClockWindows(text, options, "en")).toBe(minutes === 60);
    expect(c37CoversClockWindows(text, [{ ...options[0], quantity: { value: minutes, unit: "min", comparator: "~" } },
      options[1]], "en")).toBe(false);
    for (const input of inputs({ sourceLocale: "en", sourceText: "", actions: [{
      force: AdviceForce.Instruction, predicate: { lemma: "reinsert", display: "Reinsert", semanticClass: "manipulate" },
      sourceText: "", span: { start: 0, end: 0 }, args: [
        { role: A.Object, text: "the ring", i18n: { th: "วงแหวน" } },
        { role: A.Time, text, clockAlternatives: options }
      ] }] })) {
      const en = label(input); console.info("C37-M06", minutes, en, label(input, "th"));
      if (minutes === 60) expect(en).toBe("Reinsert the ring " + text + ".");
      else expect(en).toContain("90 minutes");
      expect(importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!.actions[0].args[1].clockAlternatives![0].quantity)
        .toEqual({ value: minutes, unit: "min" });
    }
  });
  it.each(["absent", "matching", "conflicting", "opposite", "ambiguous"])("M08 retains an unlabelled local finding only when supported: %s", mode => {
    const name = "neuropathic pain", finding = { system: "urn:clinic:findings", code: "neuropathic-pain" };
    const component: NonNullable<Parameters<typeof c37Condition>[0]> = {
      condition: [{ code: { coding: [{ system: "http://hl7.org/fhir/CodeSystem/dosage-condition-code", code: "problem-presents" }] },
        details: { coding: [finding, ...(mode === "ambiguous" ? [{ system: "urn:clinic:findings", code: "nausea" }] : [])],
          ...(mode === "matching" ? { text: name } : mode === "conflicting" ? { text: "nausea" } : {}) },
        operation: "eq", valueBoolean: true,
        extension: [{ url: c37Logic, extension: [{ url: "predicate", extension: [
          { url: "kind", valueCode: "state" }, { url: "name", valueString: name },
          { url: "text", valueString: name }, { url: "expected", valueBoolean: mode !== "opposite" }
        ] }] }] }]
    };
    const predicate = c37Condition(component);
    console.info("C37-M08", mode, predicate);
    expect(predicate).toMatchObject({ kind: "state", name, expected: mode !== "opposite" });
    if (mode === "absent" || mode === "matching") expect(predicate).toMatchObject({ finding });
    else expect(predicate?.kind === "state" ? predicate.finding : undefined).toBeUndefined();
    if (mode !== "absent") return;
    const wire = { step: [{ component: [{ ...component,
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } } }] }] };
    for (const input of [wire, fresh(toFhirR5Dosages(wire)), importCanonicalCourse(wire)]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.predicate).toMatchObject({ finding });
      expect(label(input)).toContain(name);
      expect(evaluateMedicationCondition(member.predicate!, { [name]: true })).toBe(true);
      expect(evaluateMedicationCondition(member.predicate!, { [name]: false })).toBe(false);
    }
  });
  it.each([true, false])("M02 retains the full trailing offset with a qualified meal=%s", qualified => {
    const nominal = "breakfast with milk";
    const tail = "before " + (qualified ? nominal : "breakfast") + " and dinner 30 minutes";
    const parsed = parseSig("Take 1 tablet every day " + tail, qualified ? {
      instructionConceptMap: { [nominal]: { code: "qualified-meal", display: nominal, role: A.MealState } }
    } : undefined);
    if (qualified) expect(parsed.meta.canonical.clauses[0].provisionalSchedule)
      .toMatchObject({ frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day });
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      console.info("C37-M02", qualified, member.schedule, label(input), label(input, "th"));
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      if (qualified) {
        expect(member.provisionalSchedule?.recurrence)
          .toMatchObject({ frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day });
        expect(label(input).toLowerCase()).toContain("once daily");
        expect(label(input, "th")).toContain("วันละครั้ง");
        expect(label(input).toLowerCase()).toContain(tail);
        expect(label(input, "th")).toContain(tail);
        expect(member.schedule?.recurrence?.anchors ?? []).toEqual([]);
        expect(nextDueDoses(input, { ...query,
          frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } }, limit: 2 })).toEqual([]);
        expect(() => calculateTotalUnits({ dosage: input, ...query,
          frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } },
          durationValue: 1, durationUnit: FhirPeriodUnit.Day })).toThrow(/timing|frequency/i);
      } else {
        expect(nextDueDoses(input, { ...query, eventClock: { CM: "08:00", CV: "18:00" }, limit: 2 })
          .map(value => value.slice(11, 16))).toEqual(["07:30", "17:30"]);
        expect(calculateTotalUnits({ ...query, dosage: input, eventClock: { CM: "08:00", CV: "18:00" },
          durationValue: 1, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(2);
      }
    }
  });
  it.each([true, false])("M03 selects the complete registered indication=%s before a meal event", registered => {
    const text = "pain after meals";
    const parsed = parseSig("Take 1 tablet as needed for " + text, registered ? {
      prnReasonMap: { [text]: { text, coding: { system: "urn:clinic:findings", code: "post-meal-pain", display: text } } }
    } : undefined);
    console.info("C37-M03", registered, parsed.meta.canonical.clauses[0].prn, parsed.meta.canonical.clauses[0].schedule);
    expect(parsed.meta.canonical.clauses[0].prn?.reason?.text).toBe(registered ? text : "pain");
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.asNeeded).toBe(true);
      if (registered) {
        expect(member.schedule?.recurrence?.anchors ?? []).toEqual([]);
        expect(label(input)).toContain("as needed for pain after meals");
      } else expect(member.schedule?.recurrence?.anchors).toContain("PC");
    }
  });
  it.each(["approximately half of a 5 mg tablet", "approximately half a 5 mg tablet", "half of a 5 mg tablet"])(
    "M04 keeps the counted presentation and comparator in %s", dose => {
      const parsed = parseSig("Take " + dose + " daily");
      for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
        const quantity = importCanonicalCourse(input).stages[0].administrations[0].amounts?.[0]?.quantity;
        console.info("C37-M04", dose, quantity, label(input), label(input, "th"));
        expect(quantity).toMatchObject({ value: 0.5, unit: "tab" });
        expect(quantity?.comparator).toBe(dose.startsWith("approximately") ? "~" : undefined);
        const preview = label(input);
        expect(preview).toMatch(/\b0\.5\s+tablets?\b/i);
        const qualifiedDose = /(?:approximately|about|~)\s*0\.5\s+tablets?\b/i;
        if (dose.startsWith("approximately")) expect(preview).toMatch(qualifiedDose);
        else expect(preview).not.toMatch(qualifiedDose);
        expect(preview.match(/(?<![\d.])\d+(?:\.\d+)?\s*mg\b/giu)).toEqual(["5 mg"]);
      }
    });
  it.each([true, false])("M05 keeps the selected source extent of a later measured clock=%s", measured => {
    const source = "Gargle 5 mL for 30 seconds twice daily before 8 am and " +
      (measured ? "15 minutes " : "") + "before 8 pm";
    const action = parseInstructionActions(source)[0];
    const times = action.args.filter(argument => argument.role === A.Time);
    console.info("C37-M05", measured, times);
    expect(times[times.length - 1]).toMatchObject({ text: measured ? "15 minutes before 8 pm" : "8 pm",
      normalized: "20:00:00", relation: R.Before });
    if (measured) expect(times[times.length - 1].quantity).toMatchObject({ value: 15, unit: "min" });
    for (const input of inputs({ sourceLocale: "en", sourceText: source, actions: [action] })) {
      const saved = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!.actions[0];
      expect(saved.args.filter(argument => argument.role === A.Time).slice(-1)[0].text)
        .toBe(measured ? "15 minutes before 8 pm" : "8 pm");
    }
  });
  it.each(["Take 1 tablet by mouth daily.", "Apply 1 g by gentle massage daily."])(
    "M16 retains the ordinary stock route or independent manner: %s", source => {
      const parsed = parseSig(source);
      for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
        const member = importCanonicalCourse(input).stages[0].administrations[0], en = label(input), th = label(input, "th");
        console.info("C37-M16-control", source, member.route, en, th);
        if (source.startsWith("Take")) {
          expect(member.route?.coding?.[0].code).toBe("26643006");
          expect(en).toMatch(/orally|by mouth/);
        } else {
          expect(en).toContain("gentle");
          expect(en).toContain("massage");
          expect(member.route?.coding?.[0].code).not.toBe("46713006");
          expect(member.route?.coding?.[0].code).not.toBe("447694001");
        }
        expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1,
          durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(1);
      }
    });

});


import type { FhirR6Dosage as C40Dosage } from "../src/index";

describe("C40 known timing and complete authored clinical wording", () => {
  const day = FhirPeriodUnit.Day, A = AdviceArgumentRole, R = AdviceRelation;
  const provisional = { url: "urn:ezmedicationinput:StructureDefinition:medication-provisional-timing", valueBoolean: true };
  const phaseOrigin = "urn:ezmedicationinput:StructureDefinition:medication-parallel-component-phase-origin";
  const daily = { repeat: { frequency: 1, period: 1, periodUnit: day } };
  const tablet = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
    frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } }, limit: 1 };
  const label = (input: Parameters<typeof formatSig>[0], locale = "en") =>
    formatSig(input, "long", { locale, realizationMode: "normalized" });
  function inputs(component: C40Dosage) {
    const wire = { step: [{ component: [component] }] };
    const native = importCanonicalCourse(wire), projected = projectCanonicalCourse(native);
    return [native, fresh(projected.fhir), fresh(projected.fhirNext)];
  }
  function graphInputs(graph: CanonicalInstructionGraph) {
    const native = importCanonicalCourse({ extension: [buildInstructionGraphExtension(graph)!] });
    const projected = projectCanonicalCourse(native);
    return [native, fresh(projected.fhir), fresh(projected.fhirNext)];
  }
  function trace(id: string, input: Parameters<typeof formatSig>[0]) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    const en = label(input), th = label(input, "th");
    console.info("C40", JSON.stringify({ id, en, th, member }));
    return { member, en, th };
  }
  it.each([true, false])("I02 preserves known cadence beside separate directions, provisional=%s", pending => {
    for (const input of inputs({ text: "Apply a thin layer", timing: daily,
      ...(pending ? { modifierExtension: [provisional] } : {}) })) {
      const { member, en, th } = trace("I02-" + pending, input);
      expect(en).toContain("Apply a thin layer");
      expect(en.toLowerCase()).toContain("once daily");
      expect(th).toContain("วันละครั้ง");
      expect((member.schedule ?? member.provisionalSchedule)?.recurrence)
        .toMatchObject({ frequency: 1, period: 1, periodUnit: day });
      if (pending) {
        expect(member.schedule).toBeUndefined();
        expect(nextDueDoses(input, query)).toEqual([]);
      }
      else {
        expect(member.provisionalSchedule).toBeUndefined();
        expect(nextDueDoses(input, query)).toEqual(["2027-01-01T08:00:00+00:00"]);
      }
    }
  });
  it.each([false, true])("M02 M03 preserve supplied Timing wording and audit, Thai translation=%s", translated => {
    const en = "Once daily before the supervised meal", th = "วันละครั้งก่อนมื้ออาหารภายใต้การดูแล";
    const element = withPrimitiveTranslation(undefined, "en", en);
    const code = { text: en, _text: translated ? withPrimitiveTranslation(element, "th", th) : element };
    for (const input of inputs({ ...tablet, timing: { ...daily, code }, modifierExtension: [provisional] })) {
      const seen = trace("M02-M03-" + translated, input);
      expect(seen.member.schedule).toBeUndefined();
      expect(seen.member.provisionalSchedule?.recurrence?.frequency).toBe(1);
      expect(seen.en).toContain(en);
      expect(seen.th).toContain(translated ? th : en);
      expect(hasUntranslatedText(input, "th")).toBe(!translated);
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: day }))
        .toThrow(/timing|frequency/i);
    }
  });
  it.each([false, true])("M02 audits provisional duration wording, Thai translation=%s", translated => {
    const element = withPrimitiveTranslation(undefined, "en", "supervised days");
    for (const input of inputs({ ...tablet, timing: { repeat: { ...daily.repeat,
      boundsDuration: { value: 3, code: "d", system: "http://unitsofmeasure.org",
        _unit: translated ? withPrimitiveTranslation(element, "th", "วันภายใต้การดูแล") : element } } },
      modifierExtension: [provisional] })) {
      const { member } = trace("M02-duration-" + translated, input);
      expect(member.schedule).toBeUndefined();
      expect(member.provisionalSchedule?.recurrence?.courseLength).toMatchObject({ value: 3, code: "d" });
      expect(hasUntranslatedText(input, "th")).toBe(!translated);
    }
  });
  it.each([false, true])("I03 retains a companion-only role on its own quantity, paired rate=%s", paired => {
    const role = "สำหรับขนาดยาเริ่มต้นเท่านั้น";
    for (const input of inputs({ timing: daily, doseAndRate: [{
      type: { _text: withPrimitiveTranslation(undefined, "th", role) },
      doseQuantity: { value: 2, unit: "tab" },
      ...(paired ? { rateQuantity: { value: 2, unit: "tab/h" } } : {})
    }] })) {
      const { member, en, th } = trace("I03-" + paired, input);
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(en).toContain(role);
      expect(th).toContain(role);
      expect(en.match(/สำหรับขนาดยาเริ่มต้นเท่านั้น/gu)).toHaveLength(1);
      expect(hasUntranslatedText(input, "en")).toBe(true);
      expect(nextDueDoses(input, query)).toHaveLength(1);
    }
  });
  it.each(["qualified", "translated", "stock"] as const)("I06 retains complete PRN indication: %s", mode => {
    const en = mode === "stock" ? "Pain" : "Severe pain at night";
    const th = "อาการปวดรุนแรงตอนกลางคืน";
    const element = withPrimitiveTranslation(undefined, "en", en);
    const indication = { text: "Pain", coding: [{ system: "http://snomed.info/sct", code: "22253000", display: "Pain" }],
      _text: mode === "translated" ? withPrimitiveTranslation(element, "th", th) : element };
    for (const input of inputs({ ...tablet, timing: daily, asNeeded: true, asNeededFor: [indication] })) {
      const seen = trace("I06-" + mode, input);
      expect(seen.member.asNeeded).toBe(true);
      if (mode === "stock") {
        expect(seen.en.toLowerCase()).toContain("pain");
        expect(seen.th).toContain("ปวด");
        expect(seen.th).not.toContain("Severe");
      } else {
        expect(seen.en).toContain(en);
        expect(seen.th).toContain(mode === "translated" ? th : en);
      }
      expect(hasUntranslatedText(input, "th")).toBe(mode === "qualified");
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: day }).totalUnits).toBe(1);
    }
  });
  it.each(["absent", "bare", "positive", "distinct"] as const)("I10 keeps the authored finding polarity once: %s", mode => {
    const text = mode === "distinct" ? "Fever is absent" : mode === "absent" ? "Severe pain is absent" : mode === "positive" ? "Severe pain" : "Pain";
    for (const input of inputs({ ...tablet, timing: daily, condition: [{
      code: { coding: [{ system: "http://hl7.org/fhir/CodeSystem/dosage-condition-code", code: "problem-presents" }] },
      details: { text: "Pain", coding: [{ system: "http://snomed.info/sct", code: "22253000", display: "Pain" }] },
      operation: "eq", valueBoolean: mode === "positive", text
    }] })) {
      const { member, en, th } = trace("I10-" + mode, input);
      expect(member.predicate).toMatchObject({ kind: "state", expected: mode === "positive", text });
      if (mode === "absent") {
        expect(en).toContain(text);
        expect(en).toContain("only if Severe pain is absent");
        expect(en).not.toContain("only if not");
        expect(en.match(/is absent/gu)).toHaveLength(1);
        expect(th).toContain(text);
      } else if (mode === "distinct") {
        expect(en).toContain("Fever is absent");
        expect(en).toMatch(/only if not .*painful/u);
        expect(th).toContain("ไม่");
        expect(th).toContain("ปวด");
        expect(th).toContain("Fever is absent");
      } else if (mode === "bare") expect(en.toLowerCase()).toMatch(/(?:no pain|not pain|pain is absent)/u);
      else expect(en).toContain("Severe pain");
      expect(evaluateMedicationCondition(member.predicate!, { Pain: false })).toBe(mode !== "positive");
      expect(evaluateMedicationCondition(member.predicate!, { Pain: true })).toBe(mode === "positive");
    }
  });
  it.each([false, true, "parentheses", "except"])("I09 retains the complete source restriction with a measured point, complete translation=%s", complete => {
    const text = complete === "except" ? "08:00 except on dialysis days" : complete === "parentheses" ? "08:00 (dialysis days)" : "08:00 on dialysis days";
    const supplied = "15 minutes before 08:00" + (complete ? " on dialysis days" : "");
    for (const input of graphInputs({ sourceLocale: "en", sourceText: "", actions: [{
      force: AdviceForce.Instruction, predicate: { lemma: "call", display: "Call", semanticClass: "communication" },
      sourceText: "", span: { start: 0, end: 0 }, args: [
        { role: A.Object, text: "the clinic", i18n: { th: "คลินิก" } },
        { role: A.Time, relation: R.Before, quantity: { value: 15, unit: "min" }, normalized: "08:00",
          text, i18n: typeof complete === "string" ? undefined : { en: supplied } }
      ]
    }] })) {
      const { member, en, th } = trace("I09-" + complete, input);
      expect(en).toBe("Call the clinic 15 minutes before " + text + ".");
      expect(en.match(/15 minutes/gu)).toHaveLength(1);
      expect(th).toContain("dialysis days");
      expect(member.syntax?.instructionGraph?.actions[0].args[1]).toMatchObject({
        text, quantity: { value: 15, unit: "min" }, relation: R.Before, normalized: "08:00"
      });
      expect(nextDueDoses(input, query)).toEqual([]);
    }
  });
  it.each([true, false])("M06 places the retained treatment endpoint after the medication cadence=%s", cadence => {
    const source = "Take 1 tablet" + (cadence ? " daily" : "") + " until the rash resolves.";
    const parsed = parseSig(source), projected = projectCanonicalCourse(parsed.meta.canonical.course!);
    for (const input of [parsed.meta.canonical.course!, fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const { en, th } = trace("M06-" + cadence, input);
      expect(en).toMatch(/until (?:the )?rash resolves/iu);
      expect(th).toContain("จนกว่า");
      expect(th.match(/จนกว่า/gu)).toHaveLength(1);
      if (cadence) {
        expect(th).toContain("วันละครั้ง");
        expect(th.indexOf("วันละครั้ง")).toBeLessThan(th.indexOf("จนกว่า"));
      }
    }
  });
  it.each(["english", "translated", "plain"] as const)("M09 audits the independently supplied phase origin unit: %s", mode => {
    const en = withPrimitiveTranslation(undefined, "en", "elapsed hours");
    const unit = mode === "plain" ? undefined : mode === "translated" ? withPrimitiveTranslation(en, "th", "ชั่วโมงที่ผ่านไป") : en;
    for (const input of inputs({ ...tablet, timing: daily,
      modifierExtension: [{ url: phaseOrigin, valueQuantity: {
        value: 2, unit: "h", code: "h", system: "http://unitsofmeasure.org", ...(unit ? { _unit: unit } : {})
      } }] })) {
      const { member } = trace("M09-" + mode, input);
      expect(member.phaseOrigin).toMatchObject({ value: 2, code: "h" });
      expect(hasUntranslatedText(input, "th")).toBe(mode === "english");
      expect(nextDueDoses(input, query)).toEqual(["2027-01-01T08:00:00+00:00"]);
    }
  });
});


describe("C40 independently supplied primary endpoint", () => {
  it.each([true, false])("M06 keeps a selected Result after its separate cadence=%s", cadence => {
    const source = "Take 1 tablet until the rash resolves";
    const graph: CanonicalInstructionGraph = {
      sourceText: source, sourceLocale: "en", primaryAdministrationSpan: { start: 0, end: 4 },
      primaryOwnership: { administrationActionIndex: 0, dose: { actionIndex: 0, argumentIndex: 0 } },
      actions: [{ force: AdviceForce.Sequence, predicate: { lemma: "take", display: "Take", semanticClass: "administration" },
        span: { start: 0, end: source.length }, sourceText: source, relation: AdviceRelation.Until, args: [
          { role: AdviceArgumentRole.Amount, text: "1 tablet", quantity: { value: 1, unit: "tab" }, span: { start: 5, end: 13 } },
          { role: AdviceArgumentRole.Result, text: "the rash resolves", relation: AdviceRelation.Until,
            i18n: { en: "the rash resolves", th: "ผื่นจะหาย" }, span: { start: 20, end: source.length } }
        ] }]
    };
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      ...(cadence ? { timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } } } : {}),
      extension: [buildInstructionGraphExtension(graph)!] };
    const native = importCanonicalCourse(row), wire = projectCanonicalCourse(native);
    for (const input of [native, fresh(wire.fhir), fresh(wire.fhirNext)]) {
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      console.info("C40-M06-supplied", JSON.stringify({ en, th, member }));
      expect(en).toContain("until the rash resolves");
      expect(th).toContain("จนกว่าผื่นจะหาย");
      expect(th.match(/จนกว่า/gu)).toHaveLength(1);
      expect(member.syntax?.instructionGraph?.primaryOwnership?.administrationActionIndex).toBe(0);
      expect(member.syntax?.instructionGraph?.actions[0].args[1])
        .toMatchObject({ role: AdviceArgumentRole.Result, relation: AdviceRelation.Until, text: "the rash resolves" });
      if (cadence) {
        expect(th).toContain("วันละครั้ง");
        expect(th.indexOf("วันละครั้ง")).toBeLessThan(th.indexOf("จนกว่า"));
        expect(en).toContain("once daily");
        expect(en.indexOf("once daily")).toBeLessThan(en.indexOf("until"));
      }
    }
  });
});


describe("C40 registered whole-finding wording", () => {
  it("uses the declared clinic finding qualifier in import and both previews", () => {
    const original = getAdviceLocaleAdapter("en");
    registerAdviceLocaleAdapter({ ...original, medicationConditions: {
      ...original.medicationConditions!,
      qualifiesFindingWording(text, finding) {
        return text === "PainAtNight" && finding.toLowerCase() === "pain" ||
          Boolean(original.medicationConditions?.qualifiesFindingWording?.(text, finding));
      }
    } });
    try {
      const source: C40Dosage = { asNeeded: true,
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        asNeededFor: [{ text: "Pain", coding: [{ system: "http://snomed.info/sct", code: "22253000" }],
          _text: withPrimitiveTranslation(undefined, "en", "PainAtNight") }] };
      const native = importCanonicalCourse({ step: [{ component: [source] }] }), wire = projectCanonicalCourse(native);
      for (const input of [native, fresh(wire.fhir), fresh(wire.fhirNext)]) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.asNeeded).toBe(true);
        expect(member.syntax?.prn?.reason?.text).toBe("PainAtNight");
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("PainAtNight");
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("PainAtNight");
        expect(hasUntranslatedText(input, "th")).toBe(true);
      }
    } finally { registerAdviceLocaleAdapter(original); }
  });
});

import * as C41 from "../src/index";
import { buildInstructionGraphExtension as c41GraphExtension } from "../src/instruction-graph-fhir";

describe("C41 condition and independent wording owners", () => {
  const day = C41.FhirPeriodUnit.Day;
  const daily = { repeat: { frequency: 1, period: 1, periodUnit: day, timeOfDay: ["08:00:00"] } };
  const tablet = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], timing: daily };
  const fresh41 = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const query41 = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
    timeZone: "UTC", limit: 1 };
  const label41 = (input: Parameters<typeof C41.formatSig>[0], locale: string) =>
    C41.formatSig(input, "long", { locale, realizationMode: "normalized" });
  function inputs41(component: C41.FhirR6Dosage) {
    const wire = { step: [{ component: [component] }] };
    const native = C41.importCanonicalCourse(fresh41(wire));
    const projected = C41.projectCanonicalCourse(native);
    return [native, fresh41(projected.fhir), fresh41(projected.fhirNext)];
  }
  function state41(text: string, expected = true, name = "dizziness", code = "404640003") {
    return { ...tablet, condition: [{
      code: { coding: [{ system: "http://hl7.org/fhir/CodeSystem/dosage-condition-code", code: "problem-presents" }] },
      details: { text: name, coding: [{ system: "http://snomed.info/sct", code }] },
      operation: "eq" as const, valueBoolean: expected, text
    }] };
  }
  function trace41(id: string, input: Parameters<typeof C41.formatSig>[0]) {
    const member = C41.importCanonicalCourse(input).stages[0].administrations[0];
    const en = label41(input, "en"), th = label41(input, "th");
    console.info("C41", JSON.stringify({ id, en, th, predicate: member.predicate, route: member.route,
      reasons: member.syntax?.prn, amounts: member.amounts, limits: member.limits, safety: member.safety }));
    return { member, en, th };
  }

  it("I01 distinguishes fresh state posture text without a separate wording object", () => {
    const order = (text: string) => ({ step: [{ component: [state41(text)] }] });
    const standing = order("dizziness while standing"), seated = order("dizziness while seated");
    for (const wire of [standing, seated]) {
      const predicate = C41.importCanonicalCourse(wire).stages[0].administrations[0].predicate;
      expect(predicate).toMatchObject({ kind: "state", name: "dizziness",
        finding: { system: "http://snomed.info/sct", code: "404640003" } });
      expect(predicate && "wording" in predicate ? predicate.wording : undefined).toBeUndefined();
    }
    for (const [left, right] of [[standing, seated], [seated, standing]]) {
      const result = C41.combineMultilingualDosages({ en: left, th: right });
      console.info("C41-I01", JSON.stringify(result));
      expect(result.ok).toBe(false);
      expect(C41.compareDosages(left, right).status).toBe("indeterminate");
    }
  });

  it.each(["dizziness while standing", "เวียนศีรษะ"])("I01 preserves identical or registered translated state wording: %s", text => {
    const left = { step: [{ component: [state41(text === "เวียนศีรษะ" ? "dizziness" : text)] }] };
    const right = { step: [{ component: [state41(text)] }] };
    expect(C41.combineMultilingualDosages({ en: left, th: right }).ok).toBe(true);
  });

  it.each([
    ["ไม่มีอาการปวด", false],
    ["ไม่มีอาการปวดรุนแรง", false],
    ["มีอาการปวดรุนแรง", true]
  ] as const)("I05 preserves Thai finding polarity once: %s", (text, expected) => {
    for (const input of inputs41(state41(text, expected, "pain", "22253000"))) {
      const { member, en, th } = trace41("I05-" + text, input);
      expect(member.predicate).toMatchObject({ kind: "state", name: "pain", text, expected });
      expect(th.split(text)).toHaveLength(2);
      expect(th).not.toContain("ไม่ ไม่มี");
      expect(th).not.toContain("เว้นแต่" + text);
      expect(en).not.toContain("not ไม่มี");
      expect(C41.evaluateMedicationCondition(member.predicate!, { pain: true })).toBe(expected);
      expect(C41.evaluateMedicationCondition(member.predicate!, { pain: false })).toBe(!expected);
    }
  });

  function infusion41(): C41.FhirR6Dosage {
    return { doseAndRate: [{
      type: { text: "For the loading dose only",
        _text: C41.withPrimitiveTranslation(undefined, "th", "เฉพาะขนาดยาเริ่มต้น") },
      doseQuantity: { value: 100, unit: "mL" }, rateQuantity: { value: 25, unit: "mL/h" }
    }], safety: { doseLimit: [{ scope: "administration", valueQuantity: { value: 200, unit: "mL" } }],
      ifExceeded: "Call the clinic", _ifExceeded: C41.withPrimitiveTranslation(undefined, "th", "โทรติดต่อคลินิก") } };
  }
  it("M08 keeps component maximum and response outside the paired loading-dose label", () => {
    for (const input of inputs41(infusion41())) {
      const { member, en, th } = trace41("M08", input);
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 100, unit: "mL" });
      expect(member.amounts?.[0].rate).toMatchObject({ value: 25, unit: "mL/h" });
      for (const [text, role, response] of [[en, "For the loading dose only", "Call the clinic"],
          [th, "เฉพาะขนาดยาเริ่มต้น", "โทรติดต่อคลินิก"]]) {
        const close = text.indexOf(")", text.indexOf(role));
        expect(close).toBeGreaterThan(text.indexOf("25 mL/h"));
        expect(text.slice(close)).toContain(text === en
          ? "maximum per administration: 200 mL; If the limit is exceeded: Call the clinic"
          : "สูงสุดต่อครั้ง: 200 มิลลิลิตร; หากเกินขีดจำกัด: โทรติดต่อคลินิก");
        expect(text.indexOf(response)).toBeGreaterThan(close);
        expect(text.split(response)).toHaveLength(2);
      }
    }
  });
  it("M08 leaves the complete custom clause callback in charge of its return", () => {
    const input = { step: [{ component: [infusion41()] }] };
    expect(C41.formatSig(input, "long", { locale: "en", realizationMode: "normalized",
      i18n: { formatLong: context => {
        expect(context.defaultText).toContain("100");
        expect(context.defaultText).toContain("25 mL/h");
        expect(context.defaultText).toContain("200");
        expect(context.formatDefault("long")).toContain("Call the clinic");
        return "Clinic-selected complete infusion instructions.";
      } } })).toBe("Clinic-selected complete infusion instructions.");
  });

  it.each([false, true])("M09 retains uncoded IV push qualification with complete translation=%s", complete => {
    const translated = complete ? "ฉีดเข้าหลอดเลือดดำโดยตรง" : "เข้าหลอดเลือดดำ";
    for (const input of inputs41({ ...tablet,
      route: { text: "IV push", _text: C41.withPrimitiveTranslation(undefined, "th", translated) } })) {
      const { member, en, th } = trace41("M09-" + complete, input);
      expect(member.route?.text).toBe("IV push");
      expect(member.route?.coding?.length ?? 0).toBe(0);
      expect(en).toContain("IV push");
      expect(th).toContain(complete ? translated : "IV push");
      expect(C41.hasUntranslatedText(input, "th")).toBe(!complete);
      expect(C41.nextDueDoses(input, query41)).toEqual(["2027-01-01T08:00:00+00:00"]);
    }
  });

  it("M10 keeps the declared Thai predicate alias out of nominal suggestions", () => {
    const nominal = C41.suggestSig("take 1 tablet as needed for เป็", { locale: "th", limit: 20 });
    const conditional = C41.suggestSig("เมื่อเป็", { locale: "th", limit: 20 });
    console.info("C41-M10", JSON.stringify({ nominal, conditional }));
    expect(nominal).not.toContain("take 1 tablet as needed for เป็นไข้");
    expect(conditional).toContain("เมื่อเป็นไข้");
    expect(C41.suggestSig("take 1 tablet as needed for ไ", { locale: "th", limit: 20 }))
      .toContain("take 1 tablet as needed for ไข้");
  });

  it.each(["key", "alias"] as const)("M12 keeps a configured proposition in its declared conditional vocabulary: %s", position => {
    const proposition = "you have a migraine";
    const options = { locale: "en", limit: 20, symptomMap: {
      [position === "key" ? proposition : "migraine"]: { text: "migraine",
        aliases: position === "alias" ? [proposition] : undefined, conditionI18n: { en: proposition } }
    } };
    const nominal = C41.suggestSig("take 1 tablet as needed for you", options);
    console.info("C41-M12", JSON.stringify({ position, nominal }));
    expect(nominal).not.toContain("take 1 tablet as needed for " + proposition);
    expect(C41.suggestSig("take 1 tablet as needed for migr", options))
      .toContain("take 1 tablet as needed for migraine");
  });

  it.each([false, true])("M11 uses the independent reason's own language evidence, translated=%s", translated => {
    const reason = "ปวดบริเวณสายระบาย";
    const graph: C41.CanonicalInstructionGraph = { sourceLocale: "en", sourceText: "Call the clinic.",
      actions: [{ force: C41.AdviceForce.Instruction,
        predicate: { lemma: "call", display: "Call", semanticClass: "communication" },
        args: [{ role: C41.AdviceArgumentRole.Object, text: "the clinic", i18n: { th: "คลินิก" } }],
        sourceText: "Call the clinic", span: { start: 0, end: 15 } }] };
    for (const input of inputs41({ ...tablet, asNeeded: true, asNeededFor: [{ text: reason,
      ...(translated ? { _text: C41.withPrimitiveTranslation(undefined, "en", "pain around the drain") } : {}) }],
      extension: [c41GraphExtension(graph)!] })) {
      const { en } = trace41("M11-" + translated, input);
      expect(en).toContain(translated ? "pain around the drain" : reason);
      expect(C41.hasUntranslatedText(input, "en")).toBe(!translated);
    }
  });

  it("M11 accepts language metadata owned by the independent reason", () => {
    const reason = { text: "drain discomfort", _text: { extension: [{
      url: "http://hl7.org/fhir/StructureDefinition/language", valueCode: "en"
    }] } };
    for (const input of inputs41({ ...tablet, asNeeded: true, asNeededFor: [reason] })) {
      trace41("M11-metadata", input);
      expect(label41(input, "en")).toContain("drain discomfort");
      expect(C41.hasUntranslatedText(input, "en")).toBe(false);
    }
  });
});

describe("Dose, schedule and wording across clinical representations", () => {
  const tablet = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const system = "http://snomed.info/sct";
  it("refreshes a preview after a row replacement in the same R5 array", () => {
    const rows = [{ ...tablet, sequence: 1 }, { ...tablet, sequence: 2 }];
    expect(formatSigBatch(rows, "long")).toContain("1 tablet");
    rows[0] = { sequence: 1, doseAndRate: [{ doseQuantity: { value: 5, unit: "tab" } }] };
    expect(formatSigBatch(rows, "long")).toContain("5 tablets");
  });
  it("keeps a translation-only technique when the requested language is missing", () => {
    const technique = "Swish for 30 seconds and spit out";
    const row = { ...tablet, method: { _text: withPrimitiveTranslation(undefined, "en-GB", technique) } };
    for (const input of [row, { step: [{ component: [row] }] }]) {
      expect(formatSig(input, "long", { locale: "th" })).toContain(technique);
      expect(hasUntranslatedText(input, "th")).toBe(true);
    }
  });
  it("uses the local activity wording before a broader display", () => {
    const activity = { coding: [
      { system: "urn:local", code: "SE", _display: withPrimitiveTranslation(undefined, "en", "strenuous exercise") },
      { system, code: "68130003", display: "Exercise" }
    ] };
    const row = { ...tablet, timing: { repeat: { extension: [{
      url: "urn:ezmedicationinput:StructureDefinition:medication-timing-activity-window",
      extension: [{ url: "relation", valueCode: "before" }, { url: "activity", valueCodeableConcept: activity }]
    }] } } };
    for (const input of [row, { step: [{ component: [row] }] }])
      expect(formatSig(input, "long", { locale: "en" })).toContain("strenuous exercise");
  });
  it("keeps a rolling period label on a UCUM denominator", () => {
    const denominator = { value: 1, unit: "rolling 24-hour period", system: "http://unitsofmeasure.org", code: "d" };
    const row = { ...tablet, maxDosePerPeriod: [{ numerator: { value: 2, unit: "tab" }, denominator }] };
    expect(formatSig(row, "long")).toContain(denominator.unit);
    expect(hasUntranslatedText(row, "th")).toBe(true);
  });
  it("audits a later event Coding that supplies the only wording", () => {
    const label = "First dressing change";
    const order = { step: [{ component: [tablet], start: { contextCode: { coding: [
      { system: "urn:local", code: "D1" }, { system: "urn:other", code: "X", _display: withPrimitiveTranslation(undefined, "en", label) }
    ] } } }] };
    expect(formatSig(order, "long", { locale: "th" })).toContain(label);
    expect(hasUntranslatedText(order, "th")).toBe(true);
    expect(hasUntranslatedText(order, "en")).toBe(false);
  });
  it("compares a translated treatment-start label without losing the clinical anchor", () => {
    const coding = { system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start", display: "Start of Treatment" };
    const order = (translated: boolean) => ({ step: [{ component: [tablet], start: { contextCode: { coding: [
      translated ? { ...coding, _display: withPrimitiveTranslation(undefined, "th", "เริ่มการรักษา") } : coding
    ] } } }] });
    expect(compareDosages(order(true), order(false)).status).toBe("equivalent");
    const cycle = (text: string) => ({ step: [{ component: [tablet], start: { contextCode: { coding: [
      { ...coding, _display: withPrimitiveTranslation(undefined, "th", text) }
    ] } } }] });
    expect(compareDosages(cycle("การรักษารอบแรก"), cycle("การรักษารอบที่สอง")).status).not.toBe("equivalent");
    const named = (text: string) => ({ step: [{ component: [tablet], start: { contextCode: {
      coding: [coding], text, _text: withPrimitiveTranslation(undefined, "th", "เริ่มการรักษา")
    } } }] });
    expect(compareDosages(named("Start of Treatment"), order(false)).status).toBe("equivalent");
    expect(compareDosages(named("Start of chemotherapy"), named("Start of radiotherapy")).status).not.toBe("equivalent");
  });
  it("keeps a treatment start that only a Coding or a selected reference qualifies", () => {
    const start = { system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start", display: "Start of Treatment" };
    const shared = (display: string) => ({ step: [{ component: [tablet], start: { contextCode: {
      text: "Start of chemotherapy", coding: [{ ...start, display }] } } }] });
    expect(compareDosages(shared("Induction start"), shared("Consolidation start")).status).not.toBe("equivalent");
    expect(compareDosages(shared("Induction start"), shared("Induction start")).status).toBe("equivalent");
    const supervised = { step: [{ component: [tablet], start: { contextCode: { coding: [
      { ...start, _display: withPrimitiveTranslation(undefined, "en-GB", "start of treatment") },
      { system: "urn:clinic", code: "S", display: "Start of supervised induction" }] },
      offsetDuration: { value: 2, unit: "d" } } }] };
    expect(formatSig(supervised, "long", { locale: "en-GB" })).toContain("supervised induction");
    const ended = { step: [{ component: [tablet], end: { text: "The second dialysis session",
      _text: withPrimitiveTranslation(undefined, "en-GB", "Dialysis session number two"),
      contextReference: { reference: "Appointment/a", display: "Dialysis session",
        _display: withPrimitiveTranslation(undefined, "en-GB", "Supervised dialysis session") } } }] };
    expect(formatSig(ended, "long", { locale: "en-GB" })).toContain("Supervised dialysis session");
  });
  it.each(["Before exercising, 1 500 mg tablet", "Before exercising, take 1 500 mg tablet",
    "Before exercising, take 1 tablet", "1 500 mg tablet before exercising", "Take 1 500 mg tablet before exercising"])(
    "keeps the registered activity and its dose together in %s", dose => {
    const parsed = parseSig(dose);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      for (const locale of ["en", "th"]) {
        const preview = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(preview.match(locale === "en" ? /before exercise/gu : /ก่อนออกกำลังกาย/gu)).toHaveLength(1);
        if (dose.includes("500")) expect(preview.match(/500 mg/gu)).toHaveLength(1);
      }
    }
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0]).toMatchObject({
      dose: { value: 1, unit: "tab" }, schedule: { activityTiming: [{ relation: "before", activity: { text: "exercise" } }] }
    });
  });
  it("retains companion-only event and dose-limit restrictions", () => {
    const input = { step: [{ component: [tablet],
      end: { contextCode: { text: "Dialysis session" }, offsetDuration: { value: 2, unit: "h" },
        _text: withPrimitiveTranslation(undefined, "th", "ครั้งที่สอง") },
      safety: { doseLimit: [{ scope: "period" as const, valueQuantity: { value: 4, unit: "tab" },
        period: { value: 1, unit: "d" }, _text: withPrimitiveTranslation(undefined, "th", "เฉพาะวันฟอกไต") }] }
    }] };
    const preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    for (const label of ["ครั้งที่สอง", "2 hours after dialysis", "4 tablets", "เฉพาะวันฟอกไต"])
      expect(preview).toContain(label);
  });
  it.each([true, false])("uses supplied loading wording before a local role code, whole=%s", whole => {
    const label = "เฉพาะขนาดยาเริ่มต้น", companion = withPrimitiveTranslation(undefined, "th", label);
    const coding = { system: "urn:clinic", code: "phase-a" };
    const type = whole ? { coding: [coding], _text: companion } : { coding: [{ ...coding, _display: companion }] };
    const input = { step: [{ component: [{ doseAndRate: [{ type, doseQuantity: { value: 2, unit: "tab" } }] }] }] };
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(label);
  });
  it("keeps a translation-only role without a scalar identifier in both formats", () => {
    const label = "เฉพาะขนาดยาเริ่มต้น";
    const type = { coding: [{ _display: withPrimitiveTranslation(undefined, "th", label) }] };
    const row = { doseAndRate: [{ type, doseQuantity: { value: 2, unit: "tab" } }] };
    for (const input of [row, { step: [{ component: [row] }] }])
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(label);
  });
  it("preserves Thai minute fields and the effective route for paired meal advice", () => {
    for (const [suffix, time] of [["", "8:00"], [" 30 นาที", "8:30"], [" ๔๕ นาที", "8:45"]])
      expect(parseSig("รับประทาน 1 เม็ดทุกวัน เวลา 8 นาฬิกา" + suffix).longText).toContain(time);
    expect(parseSig("Take 1 tablet sublingually with or after meals").longText).not.toMatch(/take with or after food/i);
    expect(parseSig("Take 1 tablet with or after meals").longText).toMatch(/take with or after food/i);
  });
  it("keeps a catheter technique beside a generic route translation", () => {
    const route = { text: "via IV catheter", _text: withPrimitiveTranslation(undefined, "en-GB", "intravenous") };
    const order = { route, doseAndRate: [{ doseQuantity: { value: 2, unit: "mL" } }] };
    for (const input of [order, importCanonicalCourse(order)])
      expect(formatSig(input, "long", { locale: "en-GB", realizationMode: "normalized" })).toContain("IV catheter");
  });
  it("retains both provisional meal choices without activating the unresolved exception", () => {
    const parsed = parseSig("Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner and at 20:00 for 7 days, " +
      "then take 2 tablets at the same times except the 14:00 dose");
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const stages = importCanonicalCourse(input).stages;
      const members = stages[stages.length - 1].administrations;
      expect(members.every(m => !m.schedule && m.provisionalSchedule)).toBe(true);
      const positions = members.map(m => m.provisionalSchedule?.recurrence);
      expect(positions).toContainEqual(expect.objectContaining({ clocks: ["20:00:00"] }));
      expect(positions).toContainEqual(expect.objectContaining({ anchors: ["ACM", "ACV"], offset: 30 }));
      expect(positions).toContainEqual(expect.objectContaining({ anchors: ["PCM", "PCV"], offset: 60 }));
    }
  });
  it("keeps two inherited Monday clocks", () => {
    const parsed = parseSig("Take 1 tablet at 08:00 and 20:00 for 7 days, then take 2 tablets at the same times every Monday");
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const stages = importCanonicalCourse(input).stages;
      const next = stages[stages.length - 1].administrations[0];
      expect(next.schedule?.recurrence).toMatchObject({ clocks: ["08:00:00", "20:00:00"], dayOfWeek: ["mon"] });
    }
  });
  it("separates a bounded bedtime dose from the morning dose", () => {
    const parsed = parseSig("Take 1 tablet in the morning / at most 2 5 mg tablets at bedtime");
    expect(parsed.meta.canonical.clauses.map(c => c.dose)).toMatchObject([
      { value: 1, unit: "tab" }, { value: 2, unit: "tab", comparator: "<=" }
    ]);
    expect(parsed.meta.canonical.clauses[1].patientInstruction).toBe("5 mg");
  });
  it("keeps nausea on both breakfast alternatives", () => {
    const parsed = parseSig("Take 1 tablet as needed for nausea before or 30 minutes after breakfast");
    expect(parsed.meta.canonical.clauses.map(c => c.prn?.reason?.text)).toEqual(["nausea", "nausea"]);
    const preview = formatSig(parsed.fhirNext, "long", { locale: "en", realizationMode: "normalized" });
    expect(preview).toMatch(/before breakfast.* or .*30 minutes after breakfast/u);
  });
  it("preserves the eye target with a manner and duration", () => {
    const parsed = parseSig("Close eyes gently for 30 seconds");
    expect(formatSig(parsed.fhir, "long", { locale: "en", realizationMode: "normalized" }))
      .toMatch(/eyes gently for 30 seconds/iu);
  });
  it("counts a capped morning dose when the missing afternoon is outside the window", () => {
    const dosage = { ...tablet, timing: { repeat: { count: 1, frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day,
      timeOfDay: ["08:00:00"], when: [EventTiming.Afternoon] } } };
    const from = "2027-01-01T07:00:00Z";
    expect(calculateTotalUnits({ dosage, from, orderedAt: from, timeZone: "UTC",
      durationValue: 5, durationUnit: FhirPeriodUnit.Hour }).totalUnits).toBe(1);
  });
  it("counts independent clock and meal slots on alternate Mondays", () => {
    expect(parseSig("Take 1 tablet every other Monday before breakfast and at 20:00").fhir[0].timing?.repeat)
      .toMatchObject({ frequency: 2, period: 2, periodUnit: "wk" });
  });
  it("retains local coding advice in a different locale", () => {
    const label = "Remove the old patch first";
    const advice = { coding: [{ system: "urn:clinic", code: "remove",
      _display: withPrimitiveTranslation(undefined, "en", label) }] };
    expect(formatSig({ ...tablet, additionalInstruction: [advice] }, "long",
      { locale: "th", realizationMode: "normalized" })).toContain(label);
  });
  it("retains the inherited unit and the full upper endpoint", () => {
    const parsed = parseSig("Take 2 tablets daily for 3 days, then 1-2 and a half daily for 3 days");
    expect(parsed.meta.canonical.course!.stages[1].administrations[0].amounts[0].range)
      .toMatchObject({ low: { value: 1, unit: "tab" }, high: { value: 2.5, unit: "tab" } });
  });
  it.each(["Take half of the 5 mg tablet daily", "Before exercising, half a 5 mg tablet",
    "Take 1/2 of the 5 mg tablet before exercising", "Before exercising, 0.5 of the 5 mg tablet",
    "Take half of the 5 mg tablet before exercising"])("keeps the fraction separate from strength in %s", source => {
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 0.5, unit: "tab" });
      if (source.includes("exercising"))
        expect(members[0].schedule?.recurrence?.activityTiming).toMatchObject([{ relation: "before", activity: { text: "exercise" } }]);
      for (const locale of ["en", "th"]) {
        const preview = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(preview.match(/5 mg/gu)).toHaveLength(1);
        expect(preview.match(locale === "en" ? /tablets?/gu : /เม็ด/gu)).toHaveLength(1);
      }
    }
  });
  it.each(["en", "th"])("retains qualified companion-only wording in %s", locale => {
    const method = "Insert high into the vagina", site = "lower conjunctival sac of the left eye";
    const options = { locale, realizationMode: "normalized" as const };
    expect(formatSig({ ...tablet, method: { coding: [{ system, code: "738993004",
      _display: withPrimitiveTranslation(undefined, "en", method) }] } }, "long", options)).toContain(method);
    expect(formatSig({ doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }],
      siteReference: { _display: withPrimitiveTranslation(undefined, "en", site) } }, "long", options)).toContain(site);
  });
  it.each(["one of the soles", "either of the soles"])("does not multiply %s", display => {
    expect(getBodySiteAdministrationTargetCount({ text: display, coding: [{ system, code: "731075006", display }] })).not.toBe(2);
  });
  it.each([true, false])("shares a daily PRN ceiling before admitting either clock, reversed=%s", reversed => {
    const base = importCanonicalCourse(tablet).stages[0].administrations[0];
    const administrations = ["08:00:00", "20:00:00"].map((clock, i) => ({ ...base, asNeeded: true,
      schedule: { recurrence: { clocks: [clock], sharedCount: { groupId: "split", sameAdministration: true as const },
        ...(i ? { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } : {}) } } }));
    const from = "2027-01-01T00:00:00Z";
    expect(nextDueDoses({ kind: "course", stages: [{ administrations: reversed ? administrations.reverse() : administrations }] },
      { from, orderedAt: from, timeZone: "UTC", limit: 2 })).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
  });
  it("retains the daily share of an increased meal dose after an earlier hold", () => {
    const parsed = parseSig("Take 1 tablet twice daily 30 minutes before or 1 hour after breakfast and dinner for 7 days, " +
      "hold the after-dinner dose if dizzy, then increase only the after-breakfast dose to 2 tablets for 7 days");
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const dose = importCanonicalCourse(input).stages[1].administrations.find(m => m.amounts?.[0].quantity?.value === 2);
      expect(dose?.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d", anchors: ["PCM"] });
    }
  });
  it("keeps an independent placement and wound qualification alongside broad codings", () => {
    const site = { text: "inside ear", coding: [{ system, code: "117590005", display: "ear (after cleaning)" }] };
    const ear = { site, doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }] };
    const reason = { text: "Wound itching", coding: [{ system, code: "418363000",
      _display: withPrimitiveTranslation(undefined, "th", "คัน") }] };
    const wound = { ...tablet, asNeeded: true, asNeededFor: [reason] };
    for (const input of [ear, fresh(toDosageDetails([ear]))])
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/in(?:side)? (?:the )?ear.*after cleaning/i);
    for (const input of [wound, fresh(toDosageDetails([wound]))])
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("คันแผล");
  });
  it("keeps translation-only units on labelled amounts", () => {
    const _unit = withPrimitiveTranslation(undefined, "th", "เม็ด");
    const doseAndRate = [1, 2].map(value => ({ type: { text: value === 1 ? "ordered" : "calculated" },
      doseQuantity: { value, _unit } }));
    const order = { step: [{ component: [{ doseAndRate }] }] };
    expect(formatSig(order, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/1 เม็ด.*2 เม็ด/);
  });
  it("keeps two coordinated weekday positions and one qualified position", () => {
    for (const [phrase, count] of [["in the morning and at 10:00", 2], ["morning at 10:00", 1]] as const) {
      const parsed = parseSig("Take 1 tablet every other Monday " + phrase);
      for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
        expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence?.frequency).toBe(count);
        const from = "2027-01-04T00:00:00Z";
        expect(calculateTotalUnits({ dosage: input, from, orderedAt: from, timeZone: "UTC", eventClock: { MORN: "08:00" },
          durationValue: 7, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(count);
      }
    }
  });
  it("keeps a Boolean annotation only in inactive source data", () => {
    const url = "urn:ezmedicationinput:StructureDefinition:medication-provisional-timing";
    const row = { ...tablet, timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      modifierExtension: [{ url, valueBoolean: true, _valueBoolean: { id: "review-status" } }] };
    const rows = toFhirR5Dosages({ step: [{ component: [row] }] });
    for (const output of [rows[0], toDosageDetails(rows).step![0].component[0]]) {
      expect(output.timing).toBeUndefined();
      const marker = output.modifierExtension?.find(item => item.url === url);
      expect(marker?.valueTiming?.repeat?.frequency).toBe(1);
      expect(marker).not.toHaveProperty("_valueBoolean");
      expect(JSON.stringify(output.extension)).toContain("review-status");
    }
  });
  it("keeps independent advice supplied only in the other language", () => {
    for (const [source, target, text] of [["en", "th", "Take on an empty stomach on dialysis days only"],
      ["th", "en", "ขณะท้องว่างเฉพาะวันฟอกไต"]]) {
      const instruction = { coding: [{ system, code: "717154004" }], _text: withPrimitiveTranslation(undefined, source, text) };
      const row = { ...tablet, additionalInstruction: [instruction] };
      for (const input of [row, fresh(toDosageDetails([row]))])
        expect(formatSig(input, "long", { locale: target, realizationMode: "normalized" })).toContain(text);
    }
  });
  it("keeps the earlier clock available before unresolved later dayparts", () => {
    const orderedAt = "2027-01-01T06:00:00Z", timeZone = "UTC";
    const row = (when: EventTiming[], count?: number) => ({ ...tablet, timing: { repeat: {
      when, frequency: when.length + 1, count, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } } });
    expect(nextDueDoses(row(["AFT", "EVE"] as EventTiming[], 3), {
      from: "2027-01-01T07:00:00Z", orderedAt, timeZone, limit: 1 })).toEqual(["2027-01-01T08:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: row(["AFT"] as EventTiming[]), orderedAt, from: orderedAt, timeZone,
      durationValue: 5, durationUnit: FhirPeriodUnit.Hour }).totalUnits).toBe(1);
  });
  it("does not count a blocked day as evidence of maximum ranged supply", () => {
    const administrations = ["07:00:00", "20:00:00"].map((clock, i) => ({
      kind: "administration" as const, asNeeded: true, excludedDates: i ? undefined : ["2027-01-03"],
      amounts: [{ range: { low: { value: 1, unit: "tab" }, high: { value: 2, unit: "tab" } } }],
      limits: [{ scope: "period" as const, amount: { value: 3, unit: "tab" }, period: { value: 12, unit: "h" } }],
      schedule: { recurrence: { clocks: [clock], sharedCount: { groupId: "split", count: 2, sameAdministration: true as const },
        frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
        occurrenceCap: { max: 1, period: 6, periodUnit: FhirPeriodUnit.Hour } } }
    }));
    const from = "2027-01-02T07:00:00Z";
    expect(calculateTotalUnits({ dosage: { kind: "course", stages: [{ administrations }] },
      from, orderedAt: from, timeZone: "UTC", priorDoseTimes: ["2027-01-02T06:00:00Z"],
      durationValue: 65, durationUnit: FhirPeriodUnit.Hour }).totalUnits).toBe(4);
  });
  it("counts a paired refinement of a broad eye site", () => {
    const coding = [{ system, code: "81745001", display: "both eyes" }];
    expect(getBodySiteAdministrationTargetCount({ text: "eye", coding })).toBe(2);
    expect(getBodySiteAdministrationTargetCount({ text: "left eye", coding })).not.toBe(2);
  });
  it("keeps a registered meal in the offset list without inventing a preparation command", () => {
    const source = "Take 1 tablet immediately before breakfast and protein shake";
    const options: ParseOptions = {
      instructionConceptMap: { "protein shake": {
        code: "protein-shake", display: "protein shake", role: AdviceArgumentRole.MealState
      } }
    };
    const parsed = parseSig(source, options);
    const separate = parseSig(source + "; then shake the bottle", options);
    expect(separate.meta.canonical.clauses[0].instructionGraph?.actions.map(action => action.sourceText))
      .toEqual(["shake the bottle"]);
    for (const input of conditionCourseViews(parsed.meta.canonical.course!)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.syntax?.instructionGraph?.actions.some(action => action.predicate.lemma === "shake")).not.toBe(true);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/immediately before breakfast and protein shake/iu);
    }
  });
  it("keeps both excluded dose names out of the positive clock list", () => {
    const parsed = parseSig("Take 1 tablet at 8 AM and 8 PM daily except the 8 PM dose and the bedtime dose");
    for (const input of conditionCourseViews(parsed.meta.canonical.course!)) {
      const repeat = importCanonicalCourse(input).stages[0].administrations[0].provisionalSchedule?.recurrence;
      expect(repeat?.clocks).toEqual(["08:00:00", "20:00:00"]);
      expect(repeat?.anchors ?? []).not.toContain("HS");
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("except the 8 PM dose and the bedtime dose");
    }
  });
  it("shows a single three-dose allowance when the second stage repeats its upper bound", () => {
    const course: CanonicalCourse = { kind: "course", stages: [1, 2].map(value => ({ administrations: [{
      kind: "administration", amounts: [{ quantity: { value, unit: "tab" } }],
      schedule: { recurrence: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, clocks: ["08:00:00"],
        sharedCount: { groupId: "G", count: 3, countMax: value === 2 ? 3 : undefined } } }
    }] })) };
    for (const input of conditionCourseViews(course)) {
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text.match(/total of 3 administrations/gu)).toHaveLength(1);
      expect(text).toContain("1 tablet");
      expect(text).toContain("2 tablets");
    }
  });
  it("retains persistence beside an independently measured translated trigger", () => {
    const body = "SBP < 90 mmHg or dizziness", sourceText = "Do not drive if " + body;
    const graph: CanonicalInstructionGraph = {
      sourceText, sourceLocale: "th", actions: [{
        force: AdviceForce.Warning, polarity: AdvicePolarity.Negate, predicate: { lemma: "drive", display: "Drive", semanticClass: "activity" },
        relation: AdviceRelation.If, args: [{ role: AdviceArgumentRole.Condition, relation: AdviceRelation.If, text: body,
          span: { start: 16, end: sourceText.length }, i18n: { en: body } }], span: { start: 0, end: sourceText.length }, sourceText
      }], relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: "if " + body, span: { start: 13, end: sourceText.length },
        condition: { operator: "any", text: body, operands: [
          { role: AdviceArgumentRole.Condition, text: "SBP < 90 mmHg",
            measurement: { kind: "measurement", name: "sbp", operation: "lt", value: 90, unit: "mmHg", text: "SBP < 90 mmHg" } },
          { role: AdviceArgumentRole.Condition, text: "dizziness", aspect: "persists" }
        ] } }]
    };
    const row = { extension: [buildInstructionGraphExtension(graph)!] };
    for (const input of [[row], { step: [{ component: [row] }] }])
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Do not drive if SBP < 90 mmHg or dizziness persists.");
  });
  it("does not infer two simultaneous applications from alternating heels", () => {
    const coding = [{ system, code: "362804005" }];
    expect(getBodySiteAdministrationTargetCount({ text: "one heel at a time (alternate heels)", coding })).not.toBe(2);
    expect(getBodySiteAdministrationTargetCount({ text: "both heels after washing", coding })).toBe(2);
  });
  it("keeps an independent left-eye placement and laterality once", () => {
    for (const label of ["lower conjunctival sac", "lower conjunctival sac of the left eye"]) {
      const site = { text: "left eye", coding: [{ system, code: "1290031003" }],
        _text: withPrimitiveTranslation(undefined, "en-GB", label) };
      const doseAndRate = [{ doseQuantity: { value: 1, unit: "drop" } }];
      for (const input of [{ site, doseAndRate }, { step: [{ component: [{ site: { concept: site }, doseAndRate }] }] }]) {
        const text = formatSig(input, "long", { locale: "en-GB", realizationMode: "normalized" });
        expect(text).toContain("lower conjunctival sac");
        expect(text.match(/left eye/giu)).toHaveLength(1);
        expect(text).toContain("1 drop");
      }
    }
  });
  it("does not equate opposite knees through a broad skin code", () => {
    const order = (text: string): CanonicalCourse => ({ kind: "course", stages: [{ administrations: [{
      kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }],
      schedule: { recurrence: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      predicate: { kind: "state", name: "itching", expected: true, wording: {
        role: AdviceArgumentRole.Condition, text: "itching",
        components: [{ role: "qualifier", text, coding: { system, code: "39937001" } }]
      } }
    }] }] });
    expect(compareDosages(order("left knee"), order("left knee")).status).toBe("equivalent");
    expect(compareDosages(order("left knee"), order("right knee")).status).toBe("indeterminate");
  });
  it("verifies saved source text against the submitted provisional row", () => {
    const parsed = parseSig("Take 1 tablet every day 30 minutes before breakfast with milk", {
      instructionConceptMap: { "breakfast with milk": {
        code: "qualified-meal", display: "breakfast with milk", role: AdviceArgumentRole.MealState } } });
    const row = toFhirR5Dosages(parsed.fhir, parsed.course)[0];
    expect(importCanonicalCourse(row).stages[0].administrations[0].provenance?.sourceTextVerified).not.toBe(false);
  });
  it("keeps configured sides, qualified day units and partial limit units visible", () => {
    const sited = parseSig("Apply 1 g to the left calf and 2 g to the right",
      { siteCodeMap: { "right calf": { coding: { system: "urn:clinic", code: "RC" } } } });
    expect(sited.items[1].meta.canonical.clauses[0].site).toMatchObject({ text: "right calf", coding: { code: "RC" } });
    const arms = { site: { coding: [{ system: "http://snomed.info/sct", code: "40983000",
      display: "Both upper arms (outer surface)" }] }, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
    expect(formatSig(arms, "long")).toContain("2 sites");
    const day = { system: "urn:ezmedicationinput:CodeSystem:course-phase-event", code: "treatment-day-start" };
    const unit = "calendar days (clinic local time)";
    const course = { step: [{ component: [tablet], start: { contextCode: { coding: [day] },
      offsetDuration: { value: 1, unit: "d" } }, end: { contextCode: { coding: [day] }, offsetDuration: {
        value: 3, unit, code: "d", _unit: withPrimitiveTranslation(undefined, "en", unit) } } }] };
    expect(formatSig(course, "long", { locale: "en" })).toContain(unit);
    const limited = { step: [{ component: [tablet], safety: { doseLimit: [{ scope: "period" as const,
      valueQuantity: { unit: "milliliters" }, period: { value: 1, unit: "d" } }] } }] };
    expect(hasUntranslatedText(limited, "th")).toBe(true);
  });
  it("keeps separate clock limits beside a total warning across both eyes", () => {
    const source = "Do not instill more than 2 drops total across both eyes";
    const graph = fresh(parseSig("Do not instill 2 drops in each eye before 08:00 or after 17:00.")
      .meta.canonical.clauses[0].instructionGraph!);
    const frame = graph.actions[0];
    graph.sourceText = frame.sourceText = source;
    frame.span.end = source.length;
    for (const argument of frame.args) {
      delete argument.span;
      if (argument.role === AdviceArgumentRole.Site) argument.text = "both eyes";
    }
    const row = { extension: [buildInstructionGraphExtension(graph)!] };
    const text = formatSig([row], "long", { locale: "en", realizationMode: "normalized" });
    expect(text).toContain("total across both eyes");
    for (const clock of [/0?8:00/u, /(17|5):00/u]) expect(text).toMatch(clock);
  });
  it("keeps a missed-dose Coding label beside a head-only concept text", () => {
    const label = "If you miss a dose, resume at the usual time the next day";
    const row = { timing: { repeat: { frequency: 1, period: 1, periodUnit: "d" as const } },
      additionalInstruction: [{ text: "at the usual time", coding: [{
        system: "urn:ezmedicationinput:CodeSystem:medication-instruction-concept", code: "usual-regimen-time", display: label }] }] };
    expect(formatSig(row, "long", { locale: "en" })).toContain("If you miss a dose");
  });
  it("keeps a total warning across both eyes out of per-eye wording", () => {
    const source = "Do not instill more than 2 drops total across both eyes";
    const graph = fresh(parseSig("Do not instill 2 drops in each eye daily.").meta.canonical.clauses[0].instructionGraph!);
    const frame = graph.actions[0];
    graph.sourceText = frame.sourceText = source;
    frame.span.end = source.length;
    frame.args = frame.args.filter(argument => argument.role !== AdviceArgumentRole.Time);
    for (const argument of frame.args) {
      delete argument.span;
      if (argument.role === AdviceArgumentRole.Site) argument.text = "both eyes";
    }
    const row = { extension: [buildInstructionGraphExtension(graph)!] };
    for (const input of [[row], { step: [{ component: [row] }] }]) {
      const text = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(text).toContain(source);
      expect(text).not.toContain("ข้างละ");
    }
  });
  it("does not schedule immediately before an unclocked registered meal as STAT", () => {
    const parsed = parseSig("Take 1 tablet immediately before protein shake", {
      instructionConceptMap: { "protein shake": { code: "shake", role: AdviceArgumentRole.MealState, display: "protein shake" } }
    });
    for (const input of conditionCourseViews(parsed.meta.canonical.course!)) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/1 tablet.*immediately before protein shake/iu);
      expect(nextDueDoses(input, { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC" })).toEqual([]);
    }
  });
  it.each(["right eye", "Saturday only"])("does not end a continuing left-eye branch at a new count for %s", variant => {
    const member = (side: string, sourceMember: number, position: { clocks?: string[]; anchors?: EventTiming[]; count?: number; dayOfWeek?: ["sat"] },
        branchId?: string) => ({
      kind: "administration" as const, target: { text: side + " eye" }, sourceMember,
      amounts: [{ quantity: { value: 1, unit: "drop" } }],
      schedule: { recurrence: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, ...position } },
      choice: branchId ? { groupId: "meal", branchId } : undefined
    });
    const phase = (first: boolean) => [
      member(first || variant === "Saturday only" ? "left" : "right", first ? 1 : 4,
        { clocks: ["08:00:00"], count: first ? undefined : 1,
          dayOfWeek: !first && variant === "Saturday only" ? ["sat"] : undefined }),
      member("left", 2, { anchors: [EventTiming.Dinner] }, "dinner"),
      member("left", 3, { anchors: [EventTiming.Breakfast] }, "breakfast")
    ];
    const dosage: CanonicalCourse = { kind: "course", stages: [
      { administrations: phase(true).map(row => ({ ...row, schedule: {
        recurrence: { ...row.schedule.recurrence, courseLength: { value: 1, unit: "d" } }
      } })) },
      { start: { anchor: "previous-phase-next-day" }, administrations: phase(false) }
    ] };
    const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
      limit: 4, alternativeChoices: { meal: "dinner" }, eventClock: { CV: "18:00", CM: "08:00" } };
    expect(nextDueDoses(dosage, query)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-01T18:00:00+00:00",
      "2027-01-02T08:00:00+00:00", "2027-01-02T18:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(4);
  });
  it("retains treatment weekdays on an independent bedtime replacement", () => {
    const parsed = parseSig("Take 1 tablet twice daily 30 minutes before or 1 hour after breakfast at bedtime " +
      "on Mondays Wednesdays and Fridays for 7 days, then increase only the bedtime dose to 2 tablets for 7 days");
    for (const input of conditionCourseViews(parsed.meta.canonical.course!)) {
      const bedtime = importCanonicalCourse(input).stages[1].administrations.find(row => !row.choice)!;
      expect(bedtime.amounts[0].quantity?.value).toBe(2);
      expect(bedtime.schedule?.recurrence?.dayOfWeek).toEqual(["mon", "wed", "fri"]);
    }
  });
  it("keeps an earlier precise appointment when the later date has no clock", () => {
    const course = { kind: "course" as const, stages: [
      { administrations: [{ kind: "administration" as const, amounts: [{ quantity: { value: 1, unit: "tab" } }],
        schedule: { recurrence: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, count: 2, clocks: ["08:30:00"],
          courseLength: { value: 1, unit: "d", comparator: "~" as const } } } }] },
      { administrations: [{ kind: "administration" as const, amounts: [{ quantity: { value: 2, unit: "tab" } }],
        schedule: { recurrence: { count: 2 }, explicitEvents: ["2027-01-04T09:00:00Z", "2027-01-05"] } }] }
    ] };
    const query = { orderedAt: "2027-01-02T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 1 };
    expect(nextDueDoses(course, { ...query, limit: 2 })).toEqual(["2027-01-04T09:00:00+00:00"]);
    expect(() => calculateTotalUnits({ dosage: course, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    expect(nextDueDoses(course, query)).toEqual(["2027-01-04T09:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: course, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(2);
  });
  it("resolves a measured pre-breakfast offset on the selected spring-forward day", () => {
    const dosage = { ...tablet, timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
      timeOfDay: ["01:45:00"], when: [EventTiming["Before Breakfast"]], offset: 30 } } };
    const query = { from: "2027-03-14T05:00:00Z", orderedAt: "2027-03-14T05:00:00Z", limit: 1,
      timeZone: "America/New_York", eventClock: { CM: "03:15" } };
    const meal = { ...tablet, timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
      when: [EventTiming["Before Breakfast"]], offset: 30 } } };
    expect(nextDueDoses(meal, query)).toEqual(["2027-03-14T01:45:00-05:00"]);
    expect(nextDueDoses(dosage, query)).toEqual(["2027-03-14T01:45:00-05:00"]);
    expect(calculateTotalUnits({ dosage, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(1);
    const prior = "2027-03-13T05:00:00Z";
    expect(() => nextDueDoses(dosage, { ...query, from: prior, orderedAt: prior }))
      .toThrowError(expect.objectContaining({ code: "frequency-clock-count-conflict" }));
  });
  it("rejects an unmatched modifier on a provisional timing", () => {
    const wire = (guard: boolean) => ({ step: [{ component: [{ ...tablet,
      modifierExtension: [{ url: "urn:ezmedicationinput:StructureDefinition:medication-provisional-timing", valueBoolean: true }],
      timing: { repeat: { timeOfDay: ["08:00:00"] },
        ...(guard ? { modifierExtension: [{ url: "urn:clinic:guard", valueBoolean: true }] } : {}) }
    }] }] });
    expect(combineMultilingualDosages({ en: wire(false), th: wire(true) }).ok).toBe(false);
    expect(combineMultilingualDosages({ en: wire(false), th: wire(false) }).ok).toBe(true);
  });
  it("preserves a technique under a governed generic route", () => {
    const route = { text: "via intravenous route", coding: [{ system, code: "47625008", display: "IV push" }] };
    expect(formatSig({ route, doseAndRate: [{ doseQuantity: { value: 2, unit: "mL" } }] },
      "long", { locale: "th", realizationMode: "normalized" })).toContain("IV push");
  });
  it("keeps complete missed-dose advice and reports independent qualifiers", () => {
    const label = "If a dose is missed, resume at the usual time the next day.";
    const advice = { coding: [{ system: "urn:ezmedicationinput:CodeSystem:medication-instruction-concept",
      code: "usual-regimen-time", _display: withPrimitiveTranslation(undefined, "en", label) }] };
    expect(formatSig({ ...tablet, additionalInstruction: [advice] }, "long",
      { locale: "th", realizationMode: "normalized" })).toContain(label);
    const shake = { system: "http://terminology.hl7.org/CodeSystem/v3-EntityHandling",
      code: "SBU", display: "Shake gently before use" };
    expect(hasUntranslatedText({ ...tablet, additionalInstruction: [{ coding: [shake] }] }, "th")).toBe(true);
  });
  it("keeps the shared offset choice and the entire alternating weekday list", () => {
    const choice = parseSig("Take 1 tablet 30 minutes or 1 hour before breakfast")
      .meta.canonical.course!.stages[0].administrations;
    expect(choice.map(m => m.schedule?.recurrence?.offset)).toEqual([30, 60]);
    expect(choice[0].choice!.groupId).toEqual(choice[1].choice!.groupId);
    expect(choice[0].choice!.branchId).not.toEqual(choice[1].choice!.branchId);
    const order = parseSig("Give 5 mL. every other Monday and Thursday if temperature is over 38 C");
    expect(order.meta.canonical.course!.stages[0].administrations[0].schedule?.recurrence)
      .toMatchObject({ period: 2, periodUnit: "wk", dayOfWeek: ["mon", "thu"] });
  });
});

describe("Authored qualifiers and quantified administrations", () => {
  const tablet = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  it("compares a coded previous end independently of the stock display", () => {
    const course = (display?: string, th?: string) => ({ step: [{ component: [tablet] }, { start: {
      contextCode: { coding: [{ system: "urn:ezmedicationinput:CodeSystem:course-phase-event", code: "previous-phase-end", display,
        ...(th ? { _display: withPrimitiveTranslation(undefined, "th", th) } : {}) }] },
      offsetDuration: { value: 1, unit: "d" }
    }, component: [tablet] }] });
    expect(combineMultilingualDosages({ en: course("End of induction"), th: course("End of consolidation") }).ok).toBe(false);
    const translated = "จบช่วงแรก";
    expect(combineMultilingualDosages({ en: course("End of induction", translated), th: course(translated) }).ok).toBe(true);
    expect(compareDosages(course("End of induction"), course("End of consolidation")).status).toBe("indeterminate");
    expect(compareDosages(course("End of induction"), course("End of induction")).status).toBe("equivalent");
    expect(compareDosages(course(), course("the end of the previous phase")).status).toBe("equivalent");
  });

  it("retains translated method text alongside a local code", () => {
    const text = "กลั้วปากแล้วบ้วนทิ้ง";
    const input = { ...tablet, method: { coding: [{ system: "urn:clinic", code: "R" }],
      _text: withPrimitiveTranslation(undefined, "th", text) } };
    for (const locale of ["en", "th"]) {
      expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toContain(text);
      expect(hasUntranslatedText(input, locale)).toBe(locale === "en");
    }
  });

  it("flags a qualified method display retained in another language", () => {
    const input = { ...tablet, method: { coding: [{ system: "http://snomed.info/sct", code: "738991002",
      _display: withPrimitiveTranslation(undefined, "en", "Apply to intact skin only") }] } };
    expect(hasUntranslatedText(input, "th")).toBe(true);
    expect(hasUntranslatedText(input, "en")).toBe(false);
  });

  it("distinguishes the result ending a hold from a clock", () => {
    const role = (end: string) => parseSig("Hold the medication until " + end)
      .meta.canonical.clauses[0].instructionGraph?.actions[0].args[1].role;
    expect(role("the rash subsides")).toBe(AdviceArgumentRole.Result);
    expect(role("8 am")).toBe(AdviceArgumentRole.Time);
  });

  it("retains the carrier unit even when only an English translation names it", () => {
    const row = { doseAndRate: [{ doseQuantity: { value: 5, unit: "mg" } }], extension: [{
      url: "urn:ezmedicationinput:StructureDefinition:medication-infusion-carrier-volume",
      valueQuantity: { value: 100, _unit: withPrimitiveTranslation(undefined, "en", "mL") }
    }] };
    const input = { step: [{ component: [row] }] };
    for (const locale of ["en", "th"])
      expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toContain("100 mL");
  });

  it("does not require two sites for a choice of one or both soles", () => {
    const input = { ...tablet, site: { text: "one or both soles",
      coding: [{ system: "http://snomed.info/sct", code: "731075006" }] } };
    expect(importCanonicalCourse(input).stages[0].administrations[0].targetCount).toBeUndefined();
    const label = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(label).toContain("one or both soles");
    expect(label).not.toContain("across 2 sites");
  });

  it("keeps a translated method beside a clock in short directions", () => {
    const input = { method: { _text: withPrimitiveTranslation(undefined, "en", "Apply a thin layer") },
      timing: { repeat: { timeOfDay: ["08:00:00"] } } };
    for (const locale of ["en", "th"]) {
      expect(formatSig(input, "short", { locale, realizationMode: "normalized" })).toMatch(/Apply a thin layer.*08:00/);
    }
  });

  it("keeps eye laterality before a Thai terminal modifier", () => {
    const parsed = parseSig("Apply to the left eye", { siteCodeResolvers: [() => ({
      text: "eye", coding: { system: "http://snomed.info/sct", code: "81745001" }, i18n: { th: "ตาเท่านั้น" }
    })] });
    for (const input of [parsed.fhir, parsed.fhirNext])
      expect(formatSig(input, "long", { locale: "th" })).toContain("ตาซ้ายเท่านั้น");
  });

  it("keeps the administered volume distinct from a per-mL concentration", () => {
    const source = "Take 1 mL of 10 mg/mL once daily";
    expect(lexInput(source).some(token => token.productStrength === "complement")).toBe(true);
    expect(formatSig(parseSig(source).fhir, "long", { locale: "en", realizationMode: "normalized" }))
      .toMatch(/Take 1 mL.*once daily.*10 mg\/mL/);
  });

  it("audits the guard, site and activity independently of Thai action wording", () => {
    const graph: CanonicalInstructionGraph = { sourceLocale: "th", sourceText: "ล้างมือ", actions: [{
      sourceText: "ล้างมือ", predicate: { lemma: "wash", display: "Wash", semanticClass: "procedure" },
      force: AdviceForce.Instruction, span: { start: 0, end: "ล้างมือ".length }, args: []
    }] };
    const base = importCanonicalCourse({ ...tablet, extension: [buildInstructionGraphExtension(graph)!] });
    expect(hasUntranslatedText(base, "th")).toBe(false);
    const targetText = "the blue dressing", activity = { text: "the first dressing change by the wound team" };
    const predicate = { kind: "text" as const, text: "the dressing is dry" };
    for (const [text, extra] of [
      [predicate.text, { predicate }],
      [targetText, { siteSpatialRelation: { relationText: "around", targetText } }],
      [activity.text, { schedule: { recurrence: { activityTiming: [{ relation: "after", activity }] } } }]
    ] as const) {
      const input = fresh(base);
      Object.assign(input.stages[0].administrations[0], extra);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(text);
      expect(hasUntranslatedText(input, "th")).toBe(true);
    }
  });

  it("shares persistence within a coordinated group and leaves the next trigger independent", () => {
    const parsed = parseSig("Call your doctor if rash or itching persists or if you have a fever");
    const edge = parsed.meta.canonical.course!.stages[0].administrations[0].syntax!.instructionGraph!.relations![0];
    const group = edge.condition;
    expect(group && "operator" in group && group.operands.map(item => "aspect" in item ? item.aspect : undefined))
      .toEqual(["persists", "persists", undefined]);
  });

  it("uses the complete registered activity at a course boundary", () => {
    const text = "surgery consultation";
    const parsed = parseSig("Take 1 tablet daily until " + text, { instructionConceptMap: {
      [text]: { code: "clinic-visit", role: AdviceArgumentRole.Activity, display: text }
    } });
    const label = formatSig(parsed.meta.canonical.course!, "long", { locale: "en", realizationMode: "normalized" });
    expect(label).toMatch(/until surgery consultation/i);
    expect(label.match(/until/gi)).toHaveLength(1);
  });

  it("keeps the count range separate from the tablet strength", () => {
    const phrase = "1 to 2 500 mg tablets";
    expect(medicationAmountAt({ tokens: lexInput(phrase) }, 0)?.range).toMatchObject({ low: 1, high: 2 });
    const parsed = parseSig("Take " + phrase + " daily");
    expect(formatSig(parsed.fhir, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/1 to 2 tablets.*500 mg/);
  });
});

describe("owned anatomy, clock bounds and known supply", () => {
  const call: AdviceFrame = { force: AdviceForce.Instruction,
    predicate: { lemma: "contact", display: "Contact", semanticClass: "communicate" },
    args: [], span: { start: 0, end: 0 }, sourceText: "" };
  const preview = (graph: NonNullable<Parameters<typeof buildInstructionGraphExtension>[0]>) =>
    formatSig({ extension: [buildInstructionGraphExtension(graph)!] }, "long",
      { locale: "en", realizationMode: "normalized" });
  const th = (content: string) => ({ extension: [{ url: "http://hl7.org/fhir/StructureDefinition/translation",
    extension: [{ url: "lang", valueCode: "th" }, { url: "content", valueString: content }] }] });

  it("counts a pair only when the pair is the selected anatomy", () => {
    const coding = [{ system: "http://snomed.info/sct", code: "362804005" }];
    for (const text of ["left heel only (not both heels)", "heel, not both heels", "not on both heels"])
      expect(getBodySiteAdministrationTargetCount({ text, coding })).toBeUndefined();
    expect(getBodySiteAdministrationTargetCount({ text: "both heels after washing", coding })).toBe(2);
  });

  it("reads a fraction joined to a range as one clock duration", () => {
    const duration = (source: string) => parseSig(source).fhir.timing?.repeat;
    expect(duration("Infuse 100 mL over 1–2 and 1/2 of an hour"))
      .toEqual(duration("Infuse 100 mL over 1–2 and a half of an hour"));
  });

  it("shows measured leads and unresolved bounds beside supplied clock wording", () => {
    for (const label of ["08:00 Monday through Friday", "08:00 Monday and Friday"])
      expect(preview({ sourceText: "", sourceLocale: "en", actions: [{ ...call, args: [{
        role: AdviceArgumentRole.Time, text: "", relation: AdviceRelation.Before, normalized: "08:00",
        quantity: { value: 15, unit: "min" }, i18n: { en: label }
      }] }] })).toContain("15 minutes before " + label);
    expect(preview({ sourceText: "", sourceLocale: "en", actions: [call], relations: [{
      kind: AdviceRelation.If, toActionIndex: 0, condition: { role: AdviceArgumentRole.Condition, text: "08:00" },
      conditionTiming: { role: AdviceArgumentRole.Time, text: "08:00", normalized: "08:00",
        relation: AdviceRelation.Before, quantity: { value: 30, unit: "min" } }
    }] })).toContain("30 minutes before");
    expect(preview({ sourceText: "", sourceLocale: "en", actions: [{ ...call, args: [{
      role: AdviceArgumentRole.Time, text: "", clockAlternatives: [{ relation: AdviceRelation.After, time: "07:00:00",
        windowExtensions: [{ url: "beforeClockOption", _valueTime: { extension: [
          { url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown" }] } }] }]
    }] }] })).toMatch(/after 07:00 and before unspecified/);
  });

  it("keeps the appointment subtotal and the proved end of a dated infusion", () => {
    const appointments = { administrations: [{ kind: "administration" as const,
      amounts: [{ quantity: { value: 2, unit: "tab" } }], excludedDates: ["2027-01-06"],
      schedule: { explicitEvents: ["2027-01-04T09:00:00Z", "2027-01-05"], recurrence: {} } }] };
    const induction = { administrations: [{ kind: "administration" as const,
      amounts: [{ quantity: { value: 1, unit: "tab" } }], schedule: { recurrence: { frequency: 1, period: 1,
        periodUnit: FhirPeriodUnit.Day, clocks: ["08:00:00"],
        courseLength: { value: 1, unit: "d" as const, comparator: "~" as const } } } }] };
    expect(calculateTotalUnits({ dosage: { kind: "course", stages: [induction, appointments] },
      from: "2027-01-04T09:00:00Z", orderedAt: "2027-01-02T00:00:00Z", durationValue: 2,
      durationUnit: FhirPeriodUnit.Day, timeZone: "UTC" }).totalUnits).toBe(2);
    const course: CanonicalCourse = { kind: "course", stages: [
      { administrations: [{ kind: "administration", amounts: [{ quantity: { value: 100, unit: "mL" } }],
        schedule: { explicitEvents: ["2027-01-02T08:00:00Z"],
          recurrence: { occurrenceDuration: 24, occurrenceDurationUnit: FhirPeriodUnit.Hour } } }] },
      { start: { anchor: "previous-phase-next-day" }, administrations: [{ kind: "administration", delayMinutes: 30,
        amounts: [{ quantity: { value: 2, unit: "tab" } }], schedule: { recurrence: { count: 3 } } }] }
    ] };
    expect(nextDueDoses(course, { from: "2027-01-02T00:00:00Z", timeZone: "UTC", limit: 5 })).toHaveLength(2);
  });

  it("keeps authored seconds and a second condition's own persistence", () => {
    expect(parseSig("Take 1 tablet twice daily between 10:00:30 and 11 pm").longText).toContain("10:00:30");
    const relations = parseSig("Call your doctor if fever or if rash persists")
      .meta.canonical.clauses[0].instructionGraph?.relations ?? [];
    expect(JSON.stringify(relations.filter(relation => /fever/.test(JSON.stringify(relation)) &&
      !/rash/.test(JSON.stringify(relation))))).not.toContain("persist");
  });

  it("audits the method and advice wording the preview actually keeps", () => {
    const method = { method: { coding: [{ system: "urn:clinic", code: "x",
      display: "Apply a thin layer under the dressing", _display: th("ทา") }] } };
    expect(hasUntranslatedText(method, "th")).toBe(true);
    const advice = { additionalInstruction: [{ coding: [{ system: "http://snomed.info/sct", code: "419303009",
      display: "With plenty of water" }], _text: { extension: [{
        url: "http://hl7.org/fhir/StructureDefinition/translation", extension: [{ url: "lang", valueCode: "en" },
          { url: "content", valueString: "Take with plenty of water after breakfast" }] }] } }] };
    expect(hasUntranslatedText(advice, "th")).toBe(true);
  });

  it("keeps a supplied unit label and the selected route's own wording", () => {
    const unit = { extension: [{ url: "http://hl7.org/fhir/StructureDefinition/translation",
      extension: [{ url: "lang", valueCode: "en" }, { url: "content", valueString: "sachet" }] }] };
    expect(formatSig({ doseAndRate: [{ doseQuantity: { value: 1, _unit: unit } }] }, "short", { locale: "th" }))
      .not.toBe(formatSig({ doseAndRate: [{ doseQuantity: { value: 1 } }] }, "short", { locale: "th" }));
    const route = { coding: [{ system: "http://snomed.info/sct", code: "418114005" },
      { system: "http://snomed.info/sct", code: "47625008", display: "Intravenous route",
        _display: th("ฉีดเข้าหลอดเลือดดำทั่วไป") }] };
    expect(formatSig({ route }, "long", { locale: "th" })).not.toContain("ทั่วไป");
  });

  it("compares shared-administration flags and equivalent measured anchors", () => {
    const anchored = (normalized: string | undefined, text: string) => ({ extension: [buildInstructionGraphExtension({
      sourceText: "", sourceLocale: "en", actions: [{ ...call, args: [{ role: AdviceArgumentRole.Time, text,
        normalized, relation: AdviceRelation.Before, quantity: { value: 30, unit: "min" } }] }] })!] });
    expect(compareDosages(anchored("CM", "breakfast"), anchored(undefined, "breakfast")).status).not.toBe("different");
    expect(compareDosages(anchored("08:00:00", "8 น. ตามนัด"), anchored(undefined, "8 น. ตามนัด")).status).not.toBe("different");
  });
});

describe("borrowed sides, measured windows and translated triggers", () => {
  const call: AdviceFrame = { force: AdviceForce.Instruction,
    predicate: { lemma: "contact", display: "Contact", semanticClass: "communicate" },
    args: [], span: { start: 0, end: 15 }, sourceText: "Call the clinic" };
  const translated = (lang: string, content: string) => ({ extension: [{
    url: "http://hl7.org/fhir/StructureDefinition/translation",
    extension: [{ url: "lang", valueCode: lang }, { url: "content", valueString: content }] }] });

  it.each([".", ";", ","])("borrows the other eye across %s", separator => {
    const sites = parseSig("Instill 1 drop in the left eye each morning" + separator + " Right 2 drops at bedtime.")
      .meta.canonical.clauses.map(clause => clause.site?.text);
    expect(sites).toEqual(["left eye", "right eye"]);
  });

  it("binds a counted bilateral nose dose to both nostrils only", () => {
    const site = (source: string) => parseSig(source).meta.canonical.clauses[0].site;
    expect(site("พ่นจมูก 1 สเปรย์ ทั้งสองข้าง วันละครั้ง")).toMatchObject({ administrationTargetCount: 2 });
    expect(site("ทาจมูก 1 กรัม ทั้งสองข้าง วันละครั้ง")?.administrationTargetCount).toBeUndefined();
  });

  it("keeps a side named only in Thai or by a same-code placement", () => {
    const system = "http://snomed.info/sct";
    expect(formatSig({ site: { text: "เข่าซ้าย", _text: translated("en", "knee"),
      coding: [{ system, code: "82169009" }] } }, "long", { locale: "en" })).toContain("left knee");
    expect(formatSig({ site: { coding: [{ system, code: "58602004", display: "Left flank" }] } }, "long",
      { locale: "en" })).toContain("left flank");
  });

  it("adds no default meal dose beside an authored meal choice", () => {
    expect(parseSig("Take 1 tablet daily with or after meals", { smartMealExpansion: "cadence" })
      .meta.canonical.clauses.map(clause => clause.schedule?.when)).toEqual([["C"], ["PC"]]);
  });

  it("groups comma limits by the positions their measures select", () => {
    const windows = (delay: string) => parseSig(
      "Rinse 10 mL twice daily before 8 am, " + delay + " after 7 am, or after 8 pm")
      .meta.canonical.clauses[0].instructionGraph!.actions[0].args
      .find(arg => arg.clockAlternatives)!.clockAlternatives;
    expect(windows("2 hours")).toHaveLength(3);
    expect(windows("15 minutes")).toHaveLength(2);
  });

  it("matches ranged round limits and shifts a delayed daypart cutoff", () => {
    const rounds = parseSig("Rinse 10 mL twice daily 30 to 60 minutes before 6 pm and 30 to 60 minutes before 8 am");
    expect(nextDueDoses(rounds.fhir, { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
      timeZone: "UTC", limit: 2, frequencyDefaults: { byCode: { BID: ["07:15", "17:15"] } } })).toHaveLength(2);
    expect(calculateTotalUnits({ dosage: { kind: "course", stages: [{ administrations: [{ kind: "administration",
      delayMinutes: 120, amounts: [{ quantity: { value: 1, unit: "tab" } }], excludedDates: ["2027-01-03"],
      schedule: { recurrence: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day, clocks: ["12:00:00"],
        anchors: [EventTiming.Evening] } } }] }] }, from: "2027-01-02T12:30:00Z", orderedAt: "2027-01-02T00:00:00Z",
      durationValue: 6.5 / 24, durationUnit: FhirPeriodUnit.Day, timeZone: "UTC", eventClock: {} }).totalUnits).toBe(1);
  });

  it("marks a known appointment amount as incomplete", () => {
    const amount = (value: number) => [{ quantity: { value, unit: "tab" } }];
    const total = calculateTotalUnits({ dosage: { kind: "course", stages: [
      { administrations: [{ kind: "administration", amounts: amount(1), schedule: { recurrence: {
        frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, clocks: ["08:00:00"],
        courseLength: { value: 1, unit: "d", comparator: "~" } } } }] },
      { administrations: [
        { kind: "administration", amounts: amount(2),
          schedule: { explicitEvents: ["2027-02", "2027-02-15T09:00:00Z"] } },
        { kind: "administration", amounts: amount(1), schedule: { recurrence: { count: 1 } } }] }
    ] }, from: "2027-02-15T00:00:00Z", orderedAt: "2027-01-02T00:00:00Z", durationValue: 1,
      durationUnit: FhirPeriodUnit.Day, timeZone: "UTC" });
    expect(total).toMatchObject({ totalUnits: 2, incomplete: true });
  });

  it("shows condition windows and a When trigger the translation omits", () => {
    const source = "Do not drive if dizzy in the morning";
    const window = formatSig({ extension: [buildInstructionGraphExtension({ sourceText: source, sourceLocale: "en",
      actions: [{ ...call, polarity: AdvicePolarity.Negate, sourceText: "Do not drive",
        predicate: { lemma: "drive", display: "Drive", semanticClass: "activity" } }],
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: "if dizzy in the morning",
        span: { start: 13, end: source.length }, condition: { role: AdviceArgumentRole.Condition, text: "dizzy" },
        conditionTiming: { role: AdviceArgumentRole.Time, text: "in the morning",
          span: { start: 22, end: source.length }, clockAlternatives: [{ relation: AdviceRelation.After,
            time: "06:00:00", and: [{ relation: AdviceRelation.Before, time: "09:00:00" }] }] } }]
    })!] }, "long", { locale: "en" });
    expect(window).toMatch(/after 06:00 and before 09:00/);
    const when = "Call the clinic when dizzy";
    expect(formatSig({ additionalInstruction: [{ text: when, _text: translated("th", "โทรหาคลินิก") }],
      extension: [buildInstructionGraphExtension({ sourceText: when, sourceLocale: "en", actions: [call],
        relations: [{ kind: AdviceRelation.When, toActionIndex: 0, span: { start: 16, end: when.length },
          condition: { role: AdviceArgumentRole.Condition, text: "dizzy" } }] })!] }, "long", { locale: "th" }))
      .toContain("dizzy");
  });

  it("keeps a method qualifier, translation-only advice and distinct named starts", () => {
    const method = { method: { text: "Instill slowly", coding: [{ system: "http://snomed.info/sct", code: "421538008",
      display: "Instill slowly", _display: translated("th", "หยอด") }] } };
    expect(formatSig(method, "long", { locale: "th" })).toContain("slowly");
    expect(formatSig({ _patientInstruction: translated("en", "Rinse your mouth after use."),
      extension: [buildInstructionGraphExtension({ sourceText: "Inhale", sourceLocale: "en", actions: [
        { ...call, sourceText: "Inhale", span: { start: 0, end: 6 },
          predicate: { lemma: "inhale", display: "Inhale", semanticClass: "administration" } }] })!] },
      "long", { locale: "en" })).toContain("Rinse your mouth");
  });
});

describe("counted slots, unresolved visits and owned wording", () => {
  const day = FhirPeriodUnit.Day;
  const rows = (source: string) => parseSig(source).items.map(item => {
    const repeat = item.fhir.timing?.repeat;
    return [item.fhir.doseAndRate?.[0]?.doseQuantity?.value, repeat?.frequency, repeat?.period, repeat?.periodUnit];
  });
  const choice = "30 minutes before or 1 hour after breakfast";
  const clocks = "at 14:00 and 20:00";

  it.each([`${choice}, ${clocks}`, `${clocks}, ${choice}`])("counts clocks beside one option of a choice: %s", order => {
    expect(rows(`Take 1 tablet every other Monday, ${order}`))
      .toEqual([[1, 2, 2, "wk"], [1, 1, 2, "wk"], [1, 1, 2, "wk"]]);
  });

  it("yields a bare daily interval to the positions but keeps an authored count", () => {
    expect(rows(`Take 1 tablet daily, ${choice}, ${clocks}`))
      .toEqual([[1, 2, 1, "d"], [1, 1, 1, "d"], [1, 1, 1, "d"]]);
    expect(rows("Take 1 tablet daily in the morning at 08:00 and 10:00, and at bedtime")[0][1]).toBe(3);
  });

  it("recounts a weekly successor after a named omission", () => {
    const next = rows("Take 1 tablet every other Monday at 08:00 and 20:00 for 6 weeks, " +
      "then take 2 tablets at the same times except the 20:00 dose");
    expect(next).toEqual([[1, 2, 2, "wk"], [2, 1, 2, "wk"]]);
    const split = rows(`Take 1 tablet every other Monday, ${choice}, at 20:00 for 6 weeks, ` +
      "then take 2 tablets at the same times except the 20:00 dose");
    expect(split.slice(-2)).toEqual([[2, 1, 2, "wk"], [2, 1, 2, "wk"]]);
  });

  it("keeps a review-only cadence with its week bound", () => {
    const clause = parseSig("Week 1: take 1 tablet every day before breakfast with milk and dinner 30 minutes. " +
      "Week 2: take 2 tablets daily", { instructionConceptMap: { "breakfast with milk": {
        code: "qualified-meal", display: "breakfast with milk", role: AdviceArgumentRole.MealState } } })
      .meta.canonical.clauses[0];
    expect(clause.schedule).toBeUndefined();
    expect(clause.provisionalSchedule).toMatchObject({ frequency: 1, periodUnit: day, duration: 1 });
  });

  it("keeps a counted owner's known doses beside a month-only visit", () => {
    const amount = (value: number) => [{ quantity: { value, unit: "tab" } }];
    const total = calculateTotalUnits({ dosage: { kind: "course", stages: [
      { administrations: [{ kind: "administration", amounts: amount(1), schedule: { recurrence: {
        frequency: 1, period: 1, periodUnit: day, clocks: ["08:00:00"],
        courseLength: { value: 1, unit: "d", comparator: "~" },
        sharedCount: { groupId: "induction", count: 2 } } } }] },
      { administrations: [{ kind: "administration", amounts: amount(2),
        schedule: { explicitEvents: ["2027-01", "2027-02-04T09:00:00Z"] } }] }
    ] }, from: "2027-01-02T00:00:00Z", orderedAt: "2027-01-02T00:00:00Z", durationValue: 34,
      durationUnit: day, timeZone: "UTC" });
    expect(total).toMatchObject({ totalUnits: 3, incomplete: true, quantityKind: "scheduled" });
  });

  it("gives overlapping cycles their own PRN day when the length is anchored", () => {
    const course: CanonicalCourse = { kind: "course", cycleCount: 2, cycleInterval: { value: 1, unit: "d" },
      stages: [{ administrations: [{ kind: "administration", asNeeded: true,
        amounts: [{ quantity: { value: 1, unit: "tab" } }], anchoredLength: { quantity: { value: 3, unit: "d" } },
        schedule: { recurrence: { frequency: 1, period: 1, periodUnit: day, clocks: ["08:00:00"],
          calendarWindow: { end: "2027-01-10" } } } }] }] };
    expect(calculateTotalUnits({ dosage: course, from: "2027-01-03T00:00:00Z", orderedAt: "2027-01-02T00:00:00Z",
      timeZone: "UTC", durationValue: 1, durationUnit: day }).totalUnits).toBe(2);
  });

  it("reads a partitive strength range as the full dose", () => {
    expect(parseSig("Take 1 to 2 of the 500 mg tablets daily").fhir[0].doseAndRate?.[0]?.doseRange)
      .toMatchObject({ low: { value: 1 }, high: { value: 2 } });
  });

  it.each(["พ่นจมูกทั้งสองข้าง ข้างละ 1 สเปรย์ วันละครั้ง", "พ่นจมูก ข้างละ 1 สเปรย์ วันละครั้ง"])(
    "counts both nostrils when they are named before the dose: %s", source => {
      expect(parseSig(source).meta.canonical.clauses[0].site?.administrationTargetCount).toBe(2);
    });

  it.each([["ข้อเข่าซ้าย", "left knee"], ["หัวเข่าขวา", "right knee"], ["ข้อมือซ้าย", "left wrist"],
    ["ข้อเท้าซ้าย", "left ankle"]])("keeps the Thai joint and side of %s", (site, english) => {
    expect(formatSig(parseSig("ทา" + site + " วันละครั้ง").fhir, "long", { locale: "en" })).toContain(english);
  });

  it("keeps a route technique that only translations supply, without a dose", () => {
    const element = withPrimitiveTranslation(withPrimitiveTranslation(undefined, "en", "via IV catheter"),
      "en-GB", "intravenous");
    expect(formatSig({ route: { _text: element } }, "long", { locale: "en-GB" })).toContain("catheter");
  });

  it("compares named treatment starts that carry only codes", () => {
    const step = (code: string) => ({ step: [{ start: { contextCode: { coding: [
      { system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start" },
      { system: "urn:clinic", code }] },
      offsetDuration: { value: 1, system: "http://unitsofmeasure.org", code: "d" } },
      component: [{ doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] }] }] });
    expect(compareDosages(step("chemo"), step("radio")).status).toBe("different");
  });

  it("reads a global collective pattern the same way every time", () => {
    const stock = getInstructionActionLocaleAdapter("en");
    try {
      registerInstructionActionLocaleAdapter({ ...stock, collectiveDose: /\baltogether\b/giu });
      expect([1, 2, 3].map(() => collectiveDoseWarning("2 drops altogether"))).toEqual([true, true, true]);
    } finally { registerInstructionActionLocaleAdapter(stock); }
  });
});

describe("observation durations, imported wording and weekly allowances", () => {
  it.each([["systolic BP is below 90 mmHg for 1 and a half hours", "or pulse is below 50 bpm"],
    ["dizzy for 1 and a half hours", "and nauseous"]])("keeps one operand for %s", (first, rest) => {
    const row = parseSig("Call your doctor if " + first + " " + rest).fhir[0];
    const operands: string[] = [];
    const walk = (node: { url?: string; valueString?: string; extension?: any[] }) => {
      if (node.url === "condition") operands.push(node.extension?.find(item => item.url === "text")?.valueString);
      node.extension?.forEach(walk);
    };
    row.extension!.forEach(walk);
    expect(operands).toContain(first);
    expect(operands).not.toContain("a half hours");
  });

  it("keeps translation-only instructions, selected route wording and review-only timing", () => {
    const element = withPrimitiveTranslation(undefined, "th", "ห้ามเคี้ยว");
    expect(canonicalToFhir(canonicalFromFhir({ _patientInstruction: element }))._patientInstruction).toEqual(element);
    const coding = { system: "http://snomed.info/sct", code: "26643006", display: "Swallowed route" };
    expect(canonicalToFhir(canonicalFromFhir({ route: { coding: [coding] } })).route?.coding?.[0].display)
      .toBe("Swallowed route");
    const state = parserStateFromFhir({
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } },
      modifierExtension: [{ url: "urn:ezmedicationinput:StructureDefinition:medication-provisional-timing",
        valueBoolean: true }] });
    expect(state.primaryClause.schedule).toBeUndefined();
    expect(state.primaryClause.provisionalSchedule?.timeOfDay).toEqual(["08:00:00"]);
  });

  it.each(["en", "th"])("offers one of two weekdays for a seven-day allowance in %s", locale => {
    const text = formatSig({ doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 7, periodUnit: FhirPeriodUnit.Day, dayOfWeek: ["mon", "thu"] } } },
    "long", { locale });
    expect(text).toContain(locale === "en" ? "Monday or Thursday" : "วันจันทร์ หรือ วันพฤหัสบดี");
    expect(text).toContain(locale === "en" ? "every 7 days" : "ทุก 7 วัน");
  });

  it("keeps the parent choice on a restricted nested meal replacement", () => {
    const members = parseSig("If SBP > 160, take 2 tablets daily for 2 days; otherwise take 1 tablet " +
      "before or after breakfast and dinner for 2 days, then increase only the before-dinner dose to 3 tablets for 2 days")
      .meta.canonical.course!.stages.flatMap(stage => stage.administrations);
    const increased = members.filter(member => member.amounts?.[0].quantity?.value === 3);
    expect(increased).toHaveLength(1);
    expect(increased[0].choice).toMatchObject({ branchId: "branch-2", nested: { groupId: expect.any(String) } });
  });

  it("keeps the side of a registered eye alias under a generic selection", () => {
    expect(bodySiteTextWithInheritedLaterality("eye", { system: "http://snomed.info/sct", code: "81745001" },
      "left eye structure")).toBe("left eye");
  });

  it("leaves an independent clock ungoverned when the schedule owns the meal lead", () => {
    const frame = frameWithCanonicalPrimaryContext({ predicate: { lemma: "call" }, relation: AdviceRelation.After, sourceText: "", args: [
      { role: AdviceArgumentRole.Time, text: "breakfast", normalized: "breakfast", conceptId: "breakfast",
        relation: AdviceRelation.After, quantity: { value: 15, unit: "min" } },
      { role: AdviceArgumentRole.Time, text: "08:00", normalized: "08:00" }] } as unknown as AdviceFrame,
    { schedule: { when: [EventTiming["After Breakfast"]], offset: 15 }, sourceHasStructuredEvents: true } as any);
    expect(frame.relation).toBeUndefined();
    expect(frame.args.map(arg => arg.text)).toEqual(["08:00"]);
  });

  it("separates an added boundary qualifier under exact comparison", () => {
    const step = (translated: boolean) => ({ step: [{ start: { contextCode: { coding: [{
      system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start", display: "Start of infusion",
      ...(translated ? { _display: withPrimitiveTranslation(undefined, "en-GB", "Start of the second infusion") } : {}) }] } },
      component: [{ doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] }] }] });
    expect(compareDosages(step(false), step(true), { policy: { unknownContent: "exact" } }).status).not.toBe("equivalent");
    expect(compareDosages(step(true), step(true), { policy: { unknownContent: "exact" } }).status).toBe("equivalent");
  });
});

describe("round 19 root-cause fixes across formatting, execution, graph and agreement", () => {
  it("keeps loading-only rate qualification beside stock Ordered role text", () => {
    const course: CanonicalCourse = {
      kind: "course",
      stages: [{
        administrations: [{
          kind: "administration",
          amounts: [{
            quantity: { value: 100, unit: "mL" },
            rate: { value: 25, unit: "mL/h" },
            role: {
              text: "Ordered",
              coding: [
                { system: "http://terminology.hl7.org/CodeSystem/dose-rate-type", code: "ordered", display: "Ordered" },
                { system: "urn:example:role", code: "loading-only", display: "For the loading dose only" }
              ]
            }
          }]
        }]
      }]
    };
    const formatted = formatSig(course, "long", { locale: "en" });
    expect(formatted).toContain("For the loading dose only");
    expect(formatted).toContain("100 mL");
    expect(formatted).toContain("25 mL/h");
  });

  it("keeps course safety cap when a header-only course repeats the response text", () => {
    const course: CanonicalCourse = {
      kind: "course",
      instruction: "Call the clinic",
      stages: [],
      safety: {
        limits: [{ scope: "period", amount: { value: 4, unit: "tab" }, period: { value: 1, unit: "d" } }],
        ifExceeded: "Call the clinic"
      }
    };
    const formatted = formatSig(course, "long", { locale: "en" });
    expect(formatted).toContain("4 tablets");
    expect(formatted).toContain("Call the clinic");
  });

  it("keeps known supply subtotal when an uncounted later appointment is month-only", () => {
    const course: CanonicalCourse = {
      kind: "course",
      stages: [
        {
          administrations: [{
            kind: "administration",
            amounts: [{ quantity: { value: 1, unit: "tab" } }],
            schedule: {
              recurrence: {
                frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
                clocks: ["08:00:00"],
                courseLength: { value: 1, unit: "d", comparator: "~" }
              }
            }
          }]
        },
        {
          administrations: [{
            kind: "administration",
            amounts: [{ quantity: { value: 2, unit: "tab" } }],
            schedule: { explicitEvents: ["2027-01-04T09:00:00Z", "2027-02"] }
          }]
        }
      ]
    };
    const subtotal = calculateTotalUnits({
      dosage: course,
      orderedAt: "2027-01-02T00:00:00Z",
      from: "2027-01-02T00:00:00Z",
      durationValue: 58,
      durationUnit: FhirPeriodUnit.Day,
      timeZone: "UTC"
    });
    expect(subtotal.totalUnits).toBe(3);
    expect(subtotal.incomplete).toBe(true);
    expect(subtotal.quantityKind).toBe("scheduled");
    expect(() => calculateTotalUnits({
      dosage: course,
      orderedAt: "2027-01-02T00:00:00Z",
      from: "2027-02-01T00:00:00Z",
      durationValue: 24,
      durationUnit: FhirPeriodUnit.Hour,
      timeZone: "UTC"
    })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  });

  it("keeps feasible upper rounds for an independent member when a capped rinse rejects its upper plan", () => {
    const sourceText = "Rinse 10 mL before 8 am";
    const graph: CanonicalInstructionGraph = {
      sourceText, sourceLocale: "en", primaryOwnership: { administrationActionIndex: 0 },
      actions: [{
        force: AdviceForce.Sequence, predicate: { lemma: "rinse", display: "Rinse" },
        sourceText, span: { start: 0, end: sourceText.length },
        args: [{ role: AdviceArgumentRole.Time, text: "8 am", normalized: "08:00", relation: AdviceRelation.Before }]
      }]
    };
    const daily = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day as const };
    const base = importCanonicalCourse({
      extension: [buildInstructionGraphExtension(graph)!],
      doseAndRate: [{ doseQuantity: { value: 10, unit: "mL" } }],
      timing: { repeat: { ...daily, frequencyMax: 2, boundsDuration: { value: 2, unit: "d" } } }
    });
    const rinse = base.stages[0].administrations[0];
    const independentMember = {
      kind: "administration" as const,
      amounts: [{ quantity: { value: 10, unit: "mL" } }],
      schedule: {
        recurrence: {
          ...daily, frequencyMax: 2,
          courseLength: { value: 2, unit: "d" }
        }
      }
    };
    const course: CanonicalCourse = {
      ...base,
      cycleInterval: { value: 1, unit: "d" },
      cycleCount: 2,
      stages: [{
        ...base.stages[0],
        administrations: [
          { ...rinse, limits: [{ scope: "period", amount: { value: 100, unit: "mL" }, period: { value: 24, unit: "h" } }] },
          independentMember
        ]
      }]
    };
    const result = calculateTotalUnits({
      dosage: course,
      orderedAt: "2027-01-01T00:00:00Z",
      from: "2027-01-01T00:00:00Z",
      timeZone: "UTC",
      durationValue: 1,
      durationUnit: FhirPeriodUnit.Day,
      frequencyDefaults: { byFrequency: { "freq:1/d": ["07:00"], "freq:2/d": ["08:00", "20:00"] } }
    });
    expect(result.totalUnits).toBe(30);
    expect(result.explanation).toContain("Scheduled subtotal only.");
  });

  it("retains typed clock bounds in collective dose warnings for both first-Time and adjunct-Time without duplicating daypart", () => {
    const source = "Do not instill more than 2 drops total across both eyes in the morning";
    for (const asAdjunct of [false, true]) {
      const graph = fresh(parseSig("Do not instill 2 drops in each eye before 08:00.")
        .meta.canonical.clauses[0].instructionGraph!);
      const frame = graph.actions[0];
      graph.sourceText = frame.sourceText = source;
      frame.span.end = source.length;
      for (const argument of frame.args) {
        delete argument.span;
        if (argument.role === AdviceArgumentRole.Site) argument.text = "both eyes";
        if (argument.role === AdviceArgumentRole.Time) {
          argument.text = "in the morning";
          argument.normalized = "in the morning";
          argument.clockAlternatives = [{ relation: AdviceRelation.Before, time: "08:00:00" }];
        }
      }
      if (asAdjunct) {
        const timeIdx = frame.args.findIndex(a => a.role === AdviceArgumentRole.Time);
        frame.args.splice(timeIdx, 0, {
          role: AdviceArgumentRole.Time,
          text: "daily",
          normalized: "daily"
        });
      }
      const row = { extension: [buildInstructionGraphExtension(graph)!] };
      const text = formatSig([row], "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toContain("total across both eyes");
      expect(text).toContain("in the morning");
      expect(text).toMatch(/0?8:00/u);
      expect(text.match(/in the morning/gi)?.length).toBe(1);
    }
  });

  it("does not let an uncoded state guard hide a separately supplied measured cutoff for spanned or spanless relations", () => {
    for (const withSpan of [false, true]) {
      const sourceText = "Apply 1 g if low blood pressure";
      const graph: CanonicalInstructionGraph = {
        sourceText,
        sourceLocale: "en",
        actions: [{
          predicate: { lemma: "apply", display: "Apply", semanticClass: "administer" },
          force: AdviceForce.Instruction,
          span: { start: 0, end: 9 },
          sourceText: "Apply 1 g",
          args: [{ role: AdviceArgumentRole.Amount, text: "1 g", quantity: { value: 1, unit: "g" } }]
        }],
        relations: [{
          kind: AdviceRelation.If,
          toActionIndex: 0,
          text: "If low blood pressure",
          ...(withSpan ? { span: { start: 10, end: sourceText.length } } : {}),
          condition: {
            role: AdviceArgumentRole.Condition,
            text: "low blood pressure",
            measurement: {
              kind: "measurement", name: "systolic blood pressure",
              operation: "lt", value: 90, unit: "mmHg", text: "SBP < 90 mmHg"
            }
          }
        }]
      };
      const primaryConditions: InstructionGraphPrimaryCondition[] = [];
      realizeInstructionGraph(graph, "en", {
        omitRenderedAction: graph.actions[0],
        omitCanonicalAdministration: {
          ...parseSig("Apply 1 g").meta.canonical.clauses[0],
          clinicalAdjuncts: {
            condition: { kind: "state", name: "low blood pressure", text: "low blood pressure", expected: true }
          }
        },
        primaryConditions
      });
      expect(primaryConditions).toHaveLength(1);
      expect(primaryConditions[0].text).toMatch(/90\s*mmHg/i);

      // Control: an equivalent numeric guard renders once (graph skips duplicate)
      const deduped: InstructionGraphPrimaryCondition[] = [];
      realizeInstructionGraph(graph, "en", {
        omitRenderedAction: graph.actions[0],
        omitCanonicalAdministration: {
          ...parseSig("Apply 1 g").meta.canonical.clauses[0],
          clinicalAdjuncts: {
            condition: {
              kind: "measurement", name: "systolic blood pressure",
              operation: "lt", value: 90, unit: "mmHg", text: "low blood pressure"
            }
          }
        },
        primaryConditions: deduped
      });
      expect(deduped).toHaveLength(0);
    }
  });

  it("divides biweekly clock split frequencies across rows", () => {
    const parsed = parseSig("Take 1 tablet twice every 2 weeks at 8 am and 8 pm; hold the 8 pm dose if dizzy");
    expect(parsed.fhir).toHaveLength(2);
    for (const row of parsed.fhir) {
      expect(row.timing?.repeat?.frequency ?? 1).toBe(1);
      expect(row.timing?.repeat?.period).toBe(2);
      expect(row.timing?.repeat?.periodUnit).toBe(FhirPeriodUnit.Week);
    }
    const total = calculateTotalUnits({
      dosage: parsed.meta.canonical.course!,
      orderedAt: "2027-01-01T00:00:00Z",
      from: "2027-01-01T00:00:00Z",
      durationValue: 14,
      durationUnit: FhirPeriodUnit.Day,
      timeZone: "UTC"
    });
    expect(total.totalUnits).toBe(2);
  });

  it("retains product strength after a ranged tablet count", () => {
    const parsed = parseSig("Take between 1 and 2 of the 500 mg tablets daily");
    expect(parsed.fhir[0].doseAndRate?.[0].doseRange?.low?.value).toBe(1);
    expect(parsed.fhir[0].doseAndRate?.[0].doseRange?.high?.value).toBe(2);
    expect(parsed.fhir[0].patientInstruction).toContain("500 mg");
  });

  it("separates swapped primary and regional boundary labels under exact comparison", () => {
    const make = (primary: string, regional: string) => ({
      step: [{
        start: {
          contextCode: {
            coding: [{
              system: "http://hl7.org/fhir/evidence-variable-event",
              code: "treatment-start",
              display: primary,
              _display: withPrimitiveTranslation(undefined, "en-GB", regional)
            }]
          }
        },
        component: [{ doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] }]
      }]
    });
    const swapped = compareDosages(
      make("Start of infusion", "Start of the second infusion"),
      make("Start of the second infusion", "Start of infusion"),
      { policy: { unknownContent: "exact" } }
    );
    expect(swapped.status).not.toBe("equivalent");
  });

  it("marks differing qualifier measurement cutoffs as different rather than indeterminate", () => {
    const make = (label: string, cutoff: number): CanonicalCourse => ({
      kind: "course",
      stages: [{
        administrations: [{
          kind: "administration",
          amounts: [{ quantity: { value: 1, unit: "tab" } }],
          qualifiers: [{
            kind: "hold-if",
            text: label,
            wording: {
              text: label,
              measurement: { name: "systolic blood pressure", operation: "<", value: cutoff, unit: "mmHg" }
            }
          }]
        }]
      }]
    });
    const result = compareDosages(
      make("Hold if low systolic BP", 90),
      make("Hold if very low BP", 85)
    );
    expect(result.status).toBe("different");
  });

  it("imports multi-coding step details regardless of coding order", () => {
    const make = (codings: FhirCoding[]) => ({
      step: [{
        component: [{
          doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
          additionalInstruction: [{ text: "With meals", coding: codings }]
        }]
      }]
    });
    const primary = { system: "http://snomed.info/sct", code: "311504000", display: "With or after food" };
    const secondary = { system: "urn:example:inst", code: "with-meals", display: "With meals" };
    const forward = importCanonicalCourse(make([primary, secondary]));
    const reversed = importCanonicalCourse(make([secondary, primary]));
    expect(forward.stages[0].administrations[0].instruction).toEqual(
      reversed.stages[0].administrations[0].instruction
    );
  });

  it("keeps determinate totals when querying strictly before a clipped stage cutoff", () => {
    const course: CanonicalCourse = {
      kind: "course",
      stages: [
        {
          administrations: [{
            kind: "administration",
            amounts: [{ quantity: { value: 1, unit: "tab" } }],
            schedule: {
              recurrence: {
                frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
                clocks: ["08:00:00"],
                courseLength: { value: 3, unit: "d", comparator: "~" }
              }
            }
          }]
        },
        {
          administrations: [{
            kind: "administration",
            amounts: [{ quantity: { value: 2, unit: "tab" } }],
            schedule: { recurrence: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, clocks: ["08:00:00"] } }
          }]
        }
      ]
    };
    const early = calculateTotalUnits({
      dosage: course,
      orderedAt: "2027-01-01T00:00:00Z",
      from: "2027-01-01T00:00:00Z",
      durationValue: 2,
      durationUnit: FhirPeriodUnit.Day,
      timeZone: "UTC"
    });
    expect(early.totalUnits).toBe(2);
    expect(early.incomplete).toBeFalsy();
  });

  it("matches English laterality as a whole word in siteLabelKeepingSource", () => {
    expect(siteLabelKeepingSource("right heel", "heel (keep foot upright)", "en"))
      .toBe("heel (keep foot upright) (right heel)");
    expect(siteLabelKeepingSource("right heel", "right heel (keep foot elevated)", "en"))
      .toBe("right heel (keep foot elevated)");
  });

  it("checks known site mismatch before returning qualifier uncertainty in dosage agreement", () => {
    const base = parseSig("Take 1 tablet as needed for itching").meta.canonical.course!;
    const make = (name: string, label: string): CanonicalCourse => {
      const copy = fresh(base);
      const admin = copy.stages[0].administrations[0];
      admin.condition = {
        kind: "state",
        name,
        text: name,
        expected: true,
        wording: {
          role: AdviceArgumentRole.Condition,
          text: name,
          components: [{
            role: "qualifier",
            text: label,
            coding: { system: "http://snomed.info/sct", code: "72696002", display: "Knee region structure" }
          }]
        }
      };
      return copy;
    };
    const cmp = compareDosages(
      make("itching on skin at left knee", "left knee"),
      make("itching on skin at right knee", "right knee")
    );
    expect(cmp.status).toBe("different");
  });

  it("checks translated displays on a one-sided state Coding in dosage agreement", () => {
    const base = parseSig("Take 1 tablet as needed for itching").meta.canonical.course!;
    const left = fresh(base);
    const right = fresh(base);
    left.stages[0].administrations[0].condition = {
      kind: "state", name: "itching", text: "itching", expected: true
    };
    right.stages[0].administrations[0].condition = {
      kind: "state", name: "itching", text: "itching", expected: true,
      wording: {
        role: AdviceArgumentRole.Condition,
        text: "itching",
        coding: {
          system: "http://snomed.info/sct",
          code: "418290006",
          display: "itching",
          i18n: { th: "คันที่แผล" }
        }
      }
    };
    const cmp = compareDosages(left, right);
    expect(cmp.status).not.toBe("equivalent");
  });

  it("retains loading-dose qualification on a standard ordered amount Coding display", () => {
    const r6 = {
      step: [{
        component: [{
          doseAndRate: [{
            type: {
              text: "Ordered",
              coding: [{
                system: "http://terminology.hl7.org/CodeSystem/dose-rate-type",
                code: "ordered",
                display: "Ordered for the loading dose only"
              }]
            },
            doseQuantity: { value: 2, unit: "tablet" }
          }]
        }]
      }]
    };
    const preview = formatSig(r6, "long", { locale: "en" });
    expect(preview).toContain("for the loading dose only");
  });

  it("uses anchoredLength unit translations when projecting displayed duration wording", () => {
    const course: CanonicalCourse = {
      kind: "course",
      stages: [{
        administrations: [{
          kind: "administration",
          amounts: [{ quantity: { value: 1, unit: "tablet" } }],
          anchoredLength: {
            quantity: {
              value: 5, unit: "d",
              _unit: withPrimitiveTranslation(undefined, "en", "calendar days")
            } as unknown as { value: number; unit: string }
          },
          schedule: {
            recurrence: {
              frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
              anchors: [EventTiming.Breakfast]
            }
          }
        }]
      }]
    };
    const preview = formatSig(course, "long", { locale: "en" });
    expect(preview).toContain("calendar days");
  });

  it("keeps native SNOMED finding when logic predicate name resolves and clinic display does not", () => {
    const course = importCanonicalCourse({
      step: [{
        component: [{
          timing: { repeat: { frequency: 1, period: 1, periodUnit: "d" } },
          doseAndRate: [{ doseQuantity: { value: 1, unit: "tablet" } }],
          condition: [{
            code: { coding: [{ system: "http://hl7.org/fhir/CodeSystem/dosage-condition-code", code: "problem-presents" }] },
            operation: "eq",
            valueBoolean: true,
            details: {
              coding: [
                { system: "http://example.org/clinic", code: "derm-rash", display: "Dermatology rash finding" },
                { system: "http://snomed.info/sct", code: "271807003", display: "Rash" }
              ]
            },
            extension: [{
              url: c37Logic,
              extension: [{
                url: "predicate",
                extension: [
                  { url: "kind", valueCode: "state" },
                  { url: "name", valueString: "rash" },
                  { url: "text", valueString: "rash" },
                  { url: "expected", valueBoolean: true }
                ]
              }]
            }]
          }]
        }]
      }]
    });
    const cond = course.stages[0].administrations[0].predicate;
    expect(cond?.kind).toBe("state");
    if (cond?.kind === "state") {
      expect(cond.finding?.code).toBe("271807003");
    }
  });

  it("keeps an authored calendar end usable as a NEXT anchor without orderedAt", () => {
    const course: CanonicalCourse = {
      kind: "course",
      stages: [
        {
          administrations: [{
            kind: "administration",
            amounts: [{ quantity: { value: 1, unit: "tablet" } }],
            schedule: {
              recurrence: {
                frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
                clocks: ["08:00:00"],
                calendarWindow: { end: "2027-01-05T23:59:59Z" }
              }
            }
          }]
        },
        {
          start: { anchor: "previous-phase-end", displacement: { value: 1, unit: "d" } },
          administrations: [{
            kind: "administration",
            amounts: [{ quantity: { value: 2, unit: "tablet" } }],
            schedule: {
              recurrence: {
                frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
                clocks: ["08:00:00"]
              }
            }
          }]
        }
      ]
    };
    const dues = nextDueDoses(course, { from: "2027-01-06T00:00:00Z", timeZone: "UTC", limit: 1 });
    expect(dues).toHaveLength(1);
    expect(dues[0]).toBe("2027-01-07T08:00:00+00:00");
    const noPause: CanonicalCourse = {
      ...course,
      stages: [course.stages[0], { ...course.stages[1], start: { anchor: "previous-phase-end" } }]
    };
    const controlDues = nextDueDoses(noPause, { from: "2027-01-06T00:00:00Z", timeZone: "UTC", limit: 1 });
    expect(controlDues).toEqual(["2027-01-06T08:00:00+00:00"]);
  });

  it("does not flag companion-only en-GB left eye siteReference as untranslated in en-US", () => {
    const r6 = {
      step: [{
        component: [{
          doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }],
          site: {
            reference: {
              _display: withPrimitiveTranslation(undefined, "en-GB", "left eye")
            }
          }
        }]
      }]
    };
    expect(hasUntranslatedText(r6, "en-US")).toBe(false);
  });

  it("audits _unit companion label on an unspecified dose limit maximum", () => {
    const r6 = {
      step: [{
        component: [{
          doseAndRate: [{ doseQuantity: { value: 1, unit: "tablet" } }]
        }],
        safety: {
          doseLimit: [{
            scope: "period" as const,
            valueQuantity: { _unit: withPrimitiveTranslation(undefined, "en", "milliliters") },
            period: { value: 1, unit: "d" }
          }]
        }
      }]
    };
    expect(hasUntranslatedText(r6, "th")).toBe(true);
  });

  it("returns the complete dose boundary for a mixed count with attributive product strength", () => {
    const tokens = lexInput("1 and a half of the 5 mg tablets");
    expect(explicitDoseLexicalEnd(tokens, 0)).toBe(tokens.length);
  });

  it("includes leading Thai bilateral markers in the selected site source range", () => {
    const input = "พ่นจมูกทั้งสองข้าง ข้างละ 1 สเปรย์ วันละครั้ง";
    const requests: any[] = [];
    const parsed = parseSig(input, {
      siteCodeResolvers: [request => {
        requests.push(request);
        return undefined;
      }]
    });
    const site = parsed.meta.canonical.clauses[0].site;
    expect(site?.range).toBeDefined();
    const expectedText = input.slice(site!.range!.start, site!.range!.end);
    expect(expectedText).toContain("ทั้งสองข้าง");
    expect(requests.some(r => r.originalText === expectedText &&
      r.range?.start === site!.range!.start && r.range?.end === site!.range!.end)).toBe(true);
  });

  it("preserves oral wording on a fresh default Double action with an Object", () => {
    const graph: CanonicalInstructionGraph = {
      sourceText: "Double the morning dose",
      sourceLocale: "en",
      actions: [{
        predicate: {
          lemma: "double",
          display: "Double",
          semanticComponents: [{
            role: "technique",
            coding: { system: "http://snomed.info/sct", code: RouteCode["Oral route"], display: "Oral route" }
          }]
        },
        force: AdviceForce.Instruction,
        sourceText: "Double the morning dose",
        span: { start: 0, end: 23 },
        args: [{ role: AdviceArgumentRole.Object, text: "the morning dose", normalized: "the morning dose" }]
      }]
    };
    const text = realizeInstructionGraph(graph, "en", { preferSourceText: false }) ?? "";
    expect(text).toBe("Double the morning dose by mouth");
  });

  it("keeps frame-level After when a surviving unmarked clock inherited it", () => {
    const frame: AdviceFrame = {
      predicate: { lemma: "take", display: "Take", semanticClass: "administration" },
      force: AdviceForce.Instruction,
      relation: AdviceRelation.After,
      sourceText: "Take after breakfast and 08:00",
      span: { start: 0, end: 30 },
      args: [
        { role: AdviceArgumentRole.Time, text: "breakfast", normalized: "CM", quantity: { value: 15, unit: "min" } },
        { role: AdviceArgumentRole.Time, text: "08:00", normalized: "08:00" }
      ]
    };
    const clause = parseSig("Take 1 tablet 15 minutes after breakfast").meta.canonical.clauses[0];
    const updated = frameWithCanonicalPrimaryContext(frame, clause);
    expect(updated.relation).toBe(AdviceRelation.After);
    expect(updated.args.some(a => a.normalized === "08:00")).toBe(true);
  });

  it("evaluates comparator-qualified round limits as bounds and handles approximate limits", () => {
    const run = (sig: string, clock: string) =>
      nextDueDoses(parseSig(sig).fhir, {
        from: "2026-01-05T06:00:00Z",
        timeZone: "UTC",
        frequencyDefaults: { byCode: { QD: [clock] }, byFrequency: { "1": [clock] } },
      });

    expect(() => run("Take 1 tablet once daily more than 30 minutes before 08:00", "07:29")).not.toThrow();
    expect(() => run("Take 1 tablet once daily more than 30 minutes before 08:00", "07:30")).toThrow(/do not satisfy the administration time limits/i);
    expect(() => run("Take 1 tablet once daily less than 30 minutes before 08:00", "07:45")).not.toThrow();
    expect(() => run("Take 1 tablet once daily less than 30 minutes before 08:00", "07:30")).toThrow(/do not satisfy the administration time limits/i);
    expect(() => run("Take 1 tablet once daily less than 30 minutes before 08:00", "08:15")).toThrow(/do not satisfy the administration time limits/i);
    expect(() => run("Take 1 tablet once daily approximately 30 minutes before 08:00", "07:30")).not.toThrow();
    expect(() => run("Take 1 tablet once daily approximately 30 minutes before 08:00", "07:00")).toThrow(/do not satisfy the administration time limits/i);
  });

  it("checks body-site laterality coverage via locale data without false substring matches", () => {
    expect(siteLabelKeepingSource("left eye", "cleft palate", "en")).toBe("cleft palate (left eye)");
    expect(siteLabelKeepingSource("left eye", "left orbit", "en")).toBe("left orbit");
    expect(siteLabelKeepingSource("left eye", "ตาซ้าย", "th")).toBe("ตาซ้าย");
  });

  it("composes swallow-whole coding when two bound pronoun references share an earlier medication antecedent", () => {
    const bound = parseSig("Take the tablet. Swallow it whole. Do not chew it.");
    expect(bound.fhir[0]?.additionalInstruction?.some(
      ins => ins.coding?.some(c => c.code === "418693002")
    )).toBe(true);

    const unbound = parseSig("Swallow it whole. Do not chew it.");
    expect(unbound.fhir[0]?.additionalInstruction?.some(
      ins => ins.coding?.some(c => c.code === "418693002")
    )).toBeFalsy();

    const intervening = parseSig("Take the tablet. Swallow it whole. Take the capsule. Do not chew it.");
    expect(intervening.fhir.some(
      d => d.additionalInstruction?.some(ins => ins.coding?.some(c => c.code === "418693002"))
    )).toBe(false);
  });

  it("retains a typed worsening trigger when a locale omits renderConditionWorsening", () => {
    const locale = "zz-worsen-test";
    const en = getInstructionActionLocaleAdapter("en");
    registerInstructionActionLocaleAdapter({
      ...en,
      locale,
      renderConditionWorsening: undefined,
    });
    try {
      const graph: CanonicalInstructionGraph = {
        sourceLocale: "en",
        sourceText: "",
        actions: [{
          sequenceIndex: 0,
          force: AdviceForce.Instruction,
          predicate: { lemma: "call", display: "Call", semanticClass: "communication" },
          sourceText: "Call the clinic",
          span: { start: 0, end: 15 },
          args: [{ role: AdviceArgumentRole.Object, text: "the clinic" }],
        }],
        relations: [{
          kind: AdviceRelation.If,
          toActionIndex: 0,
          condition: {
            text: "dizziness",
            aspect: "worsens",
          },
        }],
      };
      const realized = realizeInstructionGraph(graph, locale);
      expect(realized.toLowerCase()).toContain("dizziness");
      expect(realized.toLowerCase()).toMatch(/worsen/);
    } finally {
      registerInstructionActionLocaleAdapter({ ...en, locale });
    }
  });

  it("translates registered Substance nominals via translatedArgumentConcept", () => {
    expect(translatedArgumentConcept({
      role: AdviceArgumentRole.Substance,
      text: "water",
      normalized: "water",
    }, "th")).toBe("น้ำ");
  });

  it("preserves UCUM coding on canonicalFromFhir -> canonicalToFhir round trips with translated unit wording", () => {
    const unitTranslation = {
      extension: [{
        url: "http://hl7.org/fhir/StructureDefinition/translation",
        extension: [
          { url: "lang", valueCode: "en" },
          { url: "content", valueString: "mg of elemental iron" },
        ],
      }],
    };
    const single: FhirDosage = {
      doseAndRate: [{
        doseQuantity: {
          value: 65,
          unit: "mg",
          _unit: unitTranslation,
          system: "http://unitsofmeasure.org",
          code: "mg",
        } as any,
      }],
    };
    const singleBack = canonicalToFhir(canonicalFromFhir(single, { locale: "en" }));
    expect(singleBack.doseAndRate?.[0]?.doseQuantity).toMatchObject({
      value: 65,
      unit: "mg of elemental iron",
      system: "http://unitsofmeasure.org",
      code: "mg",
    });

    const ranged: FhirDosage = {
      doseAndRate: [{
        doseRange: {
          low: { value: 30, unit: "mg", _unit: unitTranslation, system: "http://unitsofmeasure.org", code: "mg" } as any,
          high: { value: 65, unit: "mg", _unit: unitTranslation, system: "http://unitsofmeasure.org", code: "mg" } as any,
        },
      }],
    };
    const rangedBack = canonicalToFhir(canonicalFromFhir(ranged, { locale: "en" }));
    expect(rangedBack.doseAndRate?.[0]?.doseRange?.low).toMatchObject({
      value: 30,
      unit: "mg of elemental iron",
      system: "http://unitsofmeasure.org",
      code: "mg",
    });
    expect(rangedBack.doseAndRate?.[0]?.doseRange?.high).toMatchObject({
      value: 65,
      unit: "mg of elemental iron",
      system: "http://unitsofmeasure.org",
      code: "mg",
    });
  });

  it("renders preposed Manner in object-time generation for EN and TH", () => {
    const parsed = parseSig("Gently reinsert the ring", { locale: "en" });
    expect(parsed.fhir[0]?.text).toBe("Reinsert the ring gently.");
    expect(formatSig(parsed.meta.canonical.course!, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Reinsert the ring gently.");

    const localized = parseSig("Gently reinsert the ring", {
      locale: "en",
      instructionConceptMap: {
        ring: { code: "ring", display: "ring", i18n: { en: "the ring", th: "ห่วงยา" } },
      },
    });
    expect(formatSig(localized.meta.canonical.course!, "long", { locale: "th", realizationMode: "normalized" }))
      .toBe("ใส่กลับเบาๆ.");
  });

  it("transfers a For-governed duration before an At time complement in object-time parsing", () => {
    const parsed = parseSig("Reinsert the ring for 3 weeks at bedtime", { locale: "en" });
    expect(parsed.fhir[0]?.text).toBe("Reinsert the ring for 3 weeks at bedtime.");
    expect(formatSig(parsed.meta.canonical.course!, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Reinsert the ring for 3 weeks at bedtime.");
    const graphExt = parsed.fhir[0]?.extension?.find(e => e.url?.includes("medication-instruction-graph"));
    const action = graphExt?.extension?.find(e => e.url === "action");
    const args = action?.extension?.filter(e => e.url === "argument").map(a => ({
      role: a.extension?.find(x => x.url === "role")?.valueCode,
      text: a.extension?.find(x => x.url === "text")?.valueString,
      normalized: a.extension?.find(x => x.url === "normalized")?.valueString,
    }));
    expect(args).toEqual([
      { role: "object", text: "the ring", normalized: "the ring" },
      { role: "duration", text: "for 3 weeks", normalized: "3 wk" },
      { role: "time", text: "bedtime", normalized: "bedtime" },
    ]);
  });

  it("admits independently dated visits fenced by a non-relative successor stage end", () => {
    const start = "2027-01-01T00:00:00Z";
    const early = { orderedAt: start, timeZone: "UTC", from: start, limit: 10 };
    const makeCourse = (end: NonNullable<CanonicalCourse["stages"][number]["end"]>): CanonicalCourse => ({
      kind: "course",
      stages: [
        {
          administrations: [{
            kind: "administration",
            amounts: [{ quantity: { value: 1, unit: "tab" } }],
            schedule: { recurrence: { period: 1, periodUnit: "d", clocks: ["08:00:00"], courseLength: { value: 1, unit: "d", comparator: "~" } } },
          }],
        },
        {
          end,
          administrations: [
            {
              kind: "administration",
              amounts: [{ quantity: { value: 2, unit: "tab" } }],
              schedule: { explicitEvents: ["2027-01-04T09:00:00Z"] },
            },
            {
              kind: "administration",
              amounts: [{ quantity: { value: 3, unit: "tab" } }],
              schedule: { recurrence: { period: 1, periodUnit: "d", clocks: ["20:00:00"], count: 1 } },
            },
          ],
        },
      ],
    });

    const beforeEnd = makeCourse({ anchor: "treatment-start", displacement: { value: 4, unit: "d" } });
    expect(nextDueDoses(beforeEnd, early)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-04T09:00:00+00:00"]);
    expect(nextDueDosesDetailed(beforeEnd, early).some(item => item.administration.amounts?.[0].quantity?.value === 3)).toBe(false);
    expect(calculateTotalUnits({ dosage: beforeEnd, ...early, from: "2027-01-04T00:00:00Z", durationValue: 24, durationUnit: "h" }))
      .toMatchObject({ totalUnits: 2, unit: "tab", incomplete: true });

    const pastEnd = makeCourse({ anchor: "treatment-start", displacement: { value: 3, unit: "d" } });
    expect(nextDueDoses(pastEnd, early)).toEqual(["2027-01-01T08:00:00+00:00"]);
    expect(() => calculateTotalUnits({ dosage: pastEnd, ...early, from: "2027-01-04T00:00:00Z", durationValue: 24, durationUnit: "h" }))
      .toThrowError(expect.objectContaining({ code: "course-duration-unresolved" }));

    const relativeEnd = makeCourse({ anchor: "previous-phase-end", displacement: { value: 2, unit: "d" } });
    expect(nextDueDoses(relativeEnd, early)).toEqual(["2027-01-01T08:00:00+00:00"]);
    expect(() => calculateTotalUnits({ dosage: relativeEnd, ...early, from: "2027-01-04T00:00:00Z", durationValue: 24, durationUnit: "h" }))
      .toThrowError(expect.objectContaining({ code: "course-duration-unresolved" }));

    const recurringStart = "2027-01-02T00:00:00Z";
    const recurringOpts = { orderedAt: recurringStart, timeZone: "UTC", from: recurringStart, limit: 10 };
    const recurring: CanonicalCourse = {
      kind: "course",
      stages: [
        {
          administrations: [{
            kind: "administration",
            amounts: [{ quantity: { value: 1, unit: "tab" } }],
            schedule: { recurrence: { period: 1, periodUnit: "d", clocks: ["08:00:00", "20:00:00"], courseLength: { value: 1, unit: "d", comparator: "~" } } },
          }],
        },
        {
          end: { anchor: "treatment-start", displacement: { value: 3, unit: "d" } },
          administrations: [
            {
              kind: "administration",
              amounts: [{ quantity: { value: 2, unit: "tab" } }],
              schedule: { recurrence: { period: 1, periodUnit: "d", clocks: ["09:00:00"], calendarWindow: { start: "2027-01-04" } } },
            },
            {
              kind: "administration",
              amounts: [{ quantity: { value: 3, unit: "tab" } }],
              schedule: { recurrence: { period: 1, periodUnit: "d", clocks: ["20:00:00"], count: 1 } },
            },
          ],
        },
      ],
    };
    expect(nextDueDoses(recurring, recurringOpts)).toEqual([
      "2027-01-02T08:00:00+00:00",
      "2027-01-02T20:00:00+00:00",
      "2027-01-04T09:00:00+00:00",
    ]);
    expect(nextDueDosesDetailed(recurring, recurringOpts).some(item => item.administration.amounts?.[0].quantity?.value === 3)).toBe(false);
    expect(calculateTotalUnits({ dosage: recurring, ...recurringOpts, from: "2027-01-04T00:00:00Z", durationValue: 48, durationUnit: "h" }))
      .toMatchObject({ totalUnits: 2, unit: "tab", incomplete: true });
  });
});
