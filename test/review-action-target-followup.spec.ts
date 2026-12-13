import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, EventTiming, FhirPeriodUnit,
  calculateTotalUnits, evaluateMedicationCondition, formatSig, hasUntranslatedText, importCanonicalCourse,
  nextDueDoses, nextDueDosesDetailed, parseInstructionActions, parseSig, realizeInstructionGraph, toFhirR5Dosages, toDosageDetails,
  getAdviceLocaleAdapter, registerAdviceLocaleAdapter,
  type AdviceFrame, type FhirDosage, type ParseOptions
} from "../src/index";

import { buildInstructionGraphExtension } from "../src/instruction-graph-fhir";
import { canonicalChoiceSelected } from "../src/canonical/course";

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
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 20, unit: "mL" });
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toContain("5");
        expect(text).toContain("30");
        if (connector === "or") expect(text).toContain("8 am or 8 pm");
        else expect(text).toContain(locale === "en" ? "8 am and 8 pm" : "08:00:00 และ  เวลา 20:00:00");
        const clocks = connector === "or" ? "8 am or 8 pm"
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
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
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
  ] as const)("preserves the offset with %s and supplied label %s", (normalized, en, th, complete, expectedEn, expectedTh) => {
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
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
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
        expect(nextDueDoses(input, query)).toEqual(["2027-01-01T08:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 1, unit: "g" });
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
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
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
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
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
      expect(member.amounts[0].quantity).toMatchObject({ value: 10, unit: "mL" });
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
        for (const m of members) expect(m.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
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
        expect(members[0].amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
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
      expect(members[0].amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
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
        expect(members[0].amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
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
        expect(member.amounts[0].quantity).toMatchObject({ value: 5, unit: "mL" });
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
      const context = { state: new State630268(source, tokens), tokens, limit: tokens.length,
        dateSpans: [], clinicalCache: {}, deps: {} } as Context630268;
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
        expect(text).toBe(sourceText);
      }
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

  it("uses the resolver's registered surface to distinguish the oral Double technique", () => {
    for (const action of ["กินเพิ่มเป็นสองเท่า", "รับประทานเพิ่มเป็นสองเท่า", "double"]) {
      const result = parseSig("shake bottle before use and croon a song", {
        instructionSemanticResolvers: request => ({ actions: [{ action, range: { start: 0, end: request.sourceText.length } }] })
      });
      const frame = result.meta.canonical.clauses[0].instructionGraph?.actions.find(a => a.origin === "semantic-resolver");
      expect(frame?.predicate.lemma).toBe("double");
      expect(frame?.predicate.semanticComponents?.some(c => c.role === "technique" && c.coding.code === "26643006"))
        .toBe(action !== "double");
    }
  });
});
