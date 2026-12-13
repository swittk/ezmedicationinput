import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, EventTiming, FhirPeriodUnit,
  calculateTotalUnits, evaluateMedicationCondition, formatSig, importCanonicalCourse,
  nextDueDoses, parseInstructionActions, parseSig, realizeInstructionGraph, toFhirR5Dosages, toDosageDetails,
  getAdviceLocaleAdapter, registerAdviceLocaleAdapter,
  getInstructionActionLocaleAdapter, registerInstructionActionLocaleAdapter,
  withPrimitiveTranslation, type CanonicalInstructionGraph,
  type AdviceFrame, type FhirDosage, type ParseOptions
} from "../src/index";

import { buildInstructionGraphExtension } from "../src/instruction-graph-fhir";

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
    for (const [source, shared, immediate, boundary] of [
      ["Do not chew or immediately swallow the tablet", true, true, "shared"],
      ["Do not chew or swallow the tablet", true, false, "shared"],
      ["Do not chew; immediately swallow the tablet", false, true, "independent"],
      ["Do not chew or do immediately swallow the tablet", false, true, "explicit"]
    ] as const) {
      for (const { input, before, member, graph } of views(source)) {
        expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["chew", "swallow"]);
        const [chew, swallow] = graph.actions;
        expect(chew.polarity).toBe(AdvicePolarity.Negate);
        expect(swallow.polarity === AdvicePolarity.Negate).toBe(shared);
        expect(chew.args.some(arg => arg.conceptId === "immediacy")).toBe(false);
        expect(swallow.args.some(arg => arg.conceptId === "medication-tablet")).toBe(true);
        const localImmediate = swallow.args.some(arg =>
          arg.role === AdviceArgumentRole.Time && arg.conceptId === "immediacy");
        const alternatives = (graph.connectorSpans ?? []).filter(span => span.coordination === "disjunction");
        if (boundary === "independent") {
          // The independently scheduled Swallow owns IMD; it is not a duplicate Action argument.
          expect(alternatives).toHaveLength(0);
          expect(graph.primaryOwnership?.administrationActionIndex).toBe(1);
          expect(member.schedule?.recurrence?.anchors).toEqual([EventTiming.Immediate]);
          expect(localImmediate).toBe(false);
        } else {
          expect(localImmediate).toBe(immediate);
          expect(alternatives).toHaveLength(1);
          expect(alternatives[0]).toMatchObject({
            start: 12, end: 14, text: "or",
            actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
          });
          expect(alternatives[0].actionEndpoints?.explicitRight).toBe(
            boundary === "explicit" ? true : undefined);
          expect(swallow.polaritySource).toBe(shared ? "shared" : undefined);
        }
        if (shared) expect(member.schedule?.recurrence).toBeUndefined();
        for (const locale of ["en", "th"] as const) {
          const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
          if (shared) expect(text).toMatch(locale === "en" ? /do not swallow/i : /ห้ามกลืน/);
          if (boundary === "explicit") {
            expect(text).toMatch(locale === "en" ? /\bor do swallow\b/i : /หรือ\s*ให้กลืน/u);
            expect(text).not.toMatch(locale === "en" ? /do not swallow/i : /ห้ามกลืน/);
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

describe("preparation vehicles and modified conditional directives", () => {
  it.each([
    "Sprinkle the granules in applesauce",
    "Sprinkle the granules with breakfast, in applesauce"
  ])("retains an uncoded locative Material for %s", source => {
    for (const { input, before, member, graph } of views(source)) {
      expect(member.amounts).toBeUndefined();
      expect(member.schedule).toBeUndefined();
      expect(member.target).toBeUndefined();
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
        expect(times[0]).toMatchObject({
          relation: AdviceRelation.On,
          components: [
            { role: "head", text: "08:00:00" },
            { role: "qualifier", text: "or" },
            { role: "head", text: "20:00:00" }
          ],
          i18n: { th: "08:00:00 หรือ 20:00:00" }
        });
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
        if (connector === "or") {
          if (locale === "en") expect(text).toContain("8 am or 8 pm");
          else {
            expect(text).toContain("รับประทาน 1 เม็ด เวลา 08:00:00 หรือ 20:00:00 จากนั้นกลั้วปาก 5 มิลลิลิตร");
            expect(text).not.toContain("8 am or 8 pm");
          }
        } else expect(text).toContain(locale === "en" ? "8 am and 8 pm" : "08:00:00 และ เวลา 20:00:00");
      }
      expect(graph.sourceText).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([
    ["or", "and", "08:00:00 หรือ 14:00:00 และ 20:00:00"],
    ["and", "or", "08:00:00 และ 14:00:00 หรือ 20:00:00"]
  ] as const)("retains the referenced clock groups in %s followed by %s", (first, next, th) => {
    const text = "8 am " + first + " 2 pm " + next + " 8 pm";
    const source = "Swish 5 mL daily for 30 seconds after taking 1 tablet at " + text + ", then spit out";
    for (const { input, before, member, graph } of views(source)) {
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
      expect(member.choice).toBeUndefined();
      expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["swish", "take", "spit"]);
      expect(graph.actions[1].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Amount, quantity: expect.objectContaining({ value: 1, unit: "tab" })
      }));
      expect(graph.actions[1].args.filter(a => a.role === AdviceArgumentRole.Time)).toMatchObject([{
        text, relation: AdviceRelation.On, components: [
          { role: "head", text: "08:00:00" },
          { role: "qualifier", text: first },
          { role: "head", text: "14:00:00" },
          { role: "qualifier", text: next },
          { role: "head", text: "20:00:00" }
        ], i18n: { th }
      }]);
      expect(graph.relations).toEqual(expect.arrayContaining([
        expect.objectContaining({ kind: AdviceRelation.After, fromActionIndex: 0, toActionIndex: 1 }),
        expect.objectContaining({ kind: AdviceRelation.Then, fromActionIndex: 0, toActionIndex: 2 })
      ]));
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("Taking 1 tablet at " + text + "; then swish 5 mL for 30 seconds once daily; then spit out");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("รับประทาน 1 เม็ด เวลา " + th + " จากนั้นกลั้วปาก 5 มิลลิลิตร นาน 30 วินาที วันละครั้ง จากนั้นบ้วนทิ้ง");
      const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
        frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } } };
      expect(nextDueDoses(input, { ...query, limit: 2 }))
        .toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 20, unit: "mL", quantityKind: "scheduled" });
      expect(graph.sourceText).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([
    ["8 am and/or 8 pm", ["08:00:00", "and/or", "20:00:00"], "08:00:00 และ/หรือ 20:00:00"],
    ["8 am or 2 pm or 8 pm", ["08:00:00", "or", "14:00:00", "or", "20:00:00"], "08:00:00 หรือ 14:00:00 หรือ 20:00:00"]
  ] as const)("keeps both governed ends of %s within the reference", (text, parts, th) => {
    const source = "Swish 5 mL daily for 30 seconds after taking 1 tablet at " + text + ", then spit out";
    for (const { input, before, member, graph } of views(source)) {
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
      expect(member.choice).toBeUndefined();
      expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["swish", "take", "spit"]);
      expect(graph.actions[1].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Amount, quantity: expect.objectContaining({ value: 1, unit: "tab" })
      }));
      expect(graph.actions[1].args.filter(arg => arg.role === AdviceArgumentRole.Time)).toMatchObject([{
        relation: AdviceRelation.On, text, normalized: text, i18n: { th },
        components: parts.map((part, n) => ({ role: n % 2 ? "qualifier" : "head", text: part }))
      }]);
      expect(graph.relations).toEqual(expect.arrayContaining([
        expect.objectContaining({ kind: AdviceRelation.After, fromActionIndex: 0, toActionIndex: 1 }),
        expect.objectContaining({ kind: AdviceRelation.Then, fromActionIndex: 0, toActionIndex: 2 })
      ]));
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("Taking 1 tablet at " + text + "; then swish 5 mL for 30 seconds once daily; then spit out");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("รับประทาน 1 เม็ด เวลา " + th + " จากนั้นกลั้วปาก 5 มิลลิลิตร นาน 30 วินาที วันละครั้ง จากนั้นบ้วนทิ้ง");
      const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
        frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } } };
      expect(nextDueDoses(input, { ...query, limit: 2 }))
        .toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 20, unit: "mL", quantityKind: "scheduled" });
      expect(graph.sourceText).toBe(source);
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
      expect(value.member.schedule).toBeUndefined();
      expect(value.member.route).toBeUndefined();
      expect(value.member.target).toBeUndefined();
      expect(nextDueDoses(value.input, {
        from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2
      })).toEqual([]);
      const en = formatSig(value.input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toContain("Sprinkle the granules in applesauce");
      expect(en.match(/breakfast/g) ?? []).toHaveLength(hasTime ? 1 : 0);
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
      if (!configured) expect(vehicle.components).toEqual([
        expect.objectContaining({ role: "head", text: "milk", coding: expect.objectContaining({ code: "70813002" }) }),
        { role: "qualifier", text: "or" },
        expect.objectContaining({ role: "head", text: "water", coding: expect.objectContaining({ code: "11713004" }) })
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


describe("selected Should delimiter ownership", () => {
  it.each([";", "."])("retains a prior condition and independent Should command across %s", delimiter => {
    const source = "Rinse your mouth if irritation persists" + delimiter + " you should contact the clinic";
    for (const { input, before, member, graph } of views(source)) {
      expect(member.amounts).toBeUndefined();
      expect(member.schedule).toBeUndefined();
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["rinse_mouth", "contact"]);
      expect(graph.actions[1]).toMatchObject({ modality: "should",
        sourceText: "you should contact the clinic", span: { start: 41, end: 70 } });
      // The full stop or semicolon separates two instructions. Neither
      // requires completing the rinse before contacting the clinic. The
      // comma case selects contact as the consequent instead.
      expect(graph.relations).toHaveLength(1);
      expect(graph.relations?.[0]).toMatchObject({
        kind: AdviceRelation.If, toActionIndex: 0, span: { start: 17, end: 39 },
        condition: { text: "irritation persists", coding: { code: "257553007" }, aspect: "persists" }
      });
      expect(graph.actions[0].span).toEqual({ start: 0, end: 16 });
      expect(graph.relations?.[0].fromActionIndex).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Rinse mouth if irritation persists; should contact the clinic.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("บ้วนปากถ้ายังระคายเคือง; ควรติดต่อคลินิก.");
      expect(nextDueDoses(input, {
        from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2
      })).toEqual([]);
      expect(graph.sourceText).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("preserves an overt sequence after the same postfix guard", () => {
    const source = "Rinse your mouth if irritation persists then you should contact the clinic";
    for (const { input, before, member, graph } of views(source)) {
      expect(member.amounts).toBeUndefined();
      expect(member.schedule).toBeUndefined();
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["rinse_mouth", "contact"]);
      expect(graph.actions[1].modality).toBe("should");
      expect(graph.relations).toHaveLength(2);
      expect(graph.relations?.[0]).toMatchObject({ kind: AdviceRelation.If, toActionIndex: 0,
        condition: { text: "irritation persists", coding: { code: "257553007" }, aspect: "persists" } });
      expect(graph.relations?.[1]).toMatchObject({ kind: AdviceRelation.Then,
        fromActionIndex: 0, toActionIndex: 1, text: "then", span: { start: 40, end: 44 } });
      expect(graph.relations?.[1].implicit).toBeFalsy();
      expect(graph.sourceText).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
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

describe("an overt sequence after a postfix guard with a modified modal action", () => {
  it.each([
    ["Rinse your mouth if irritation persists", "immediately"],
    ["บ้วนปากถ้ายังระคายเคือง", "immediately"],
    ["Rinse your mouth if irritation persists", "statim"]
  ])("keeps the selected condition on %s and %s on contact", (lead, modifier) => {
    const source = lead + " then you should " + modifier + " contact the clinic";
    const options: ParseOptions | undefined = modifier === "immediately" ? undefined : {
      instructionConceptMap: { statim: { role: AdviceArgumentRole.Time, code: "immediacy",
        display: "Immediately", i18n: { en: "immediately", th: "ทันที" } } }
    };
    const p = parseSig(source, options);
    for (const input of [p.meta.canonical.course!, fresh(toFhirR5Dosages(p.fhir, p.course)), fresh(p.fhirNext)]) {
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toBeUndefined();
      expect(members[0].schedule).toBeUndefined();
      const graph = members[0].syntax!.instructionGraph!;
      expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["rinse_mouth", "contact"]);
      const [first, second] = graph.actions;
      expect(first.args.some(a => a.role === AdviceArgumentRole.Time)).toBe(false);
      expect(second.modality).toBe("should");
      expect(second.sourceText).toBe("you should " + modifier + " contact the clinic");
      const time = second.args.filter(a => a.role === AdviceArgumentRole.Time);
      expect(time).toHaveLength(1);
      expect(time[0]).toMatchObject({ text: modifier, conceptId: "immediacy" });
      expect(source.slice(time[0].span!.start, time[0].span!.end)).toBe(modifier);
      expect(graph.relations).toHaveLength(2);
      expect(graph.relations?.[0]).toMatchObject({ kind: AdviceRelation.If, toActionIndex: 0,
        condition: { coding: { code: "257553007" }, aspect: "persists" } });
      expect(graph.relations?.[1]).toMatchObject({ kind: AdviceRelation.Then, text: "then",
        fromActionIndex: 0, toActionIndex: 1 });
      expect(graph.relations?.[1].implicit).toBeFalsy();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Rinse mouth if irritation persists. Should contact the clinic immediately.");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("บ้วนปากถ้ายังระคายเคือง. ควรติดต่อคลินิกทันที.");
      expect(nextDueDoses(input, { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
        timeZone: "UTC", limit: 2 })).toEqual([]);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});

describe("relative clock alternatives after an instruction object", () => {
  it.each([
    ["before 8 am or after 8 pm", false],
    ["after 8 pm or before 8 am", false],
    ["before 8 am or before 8 pm", false],
    ["before 8 am or after 8 pm", true]
  ] as const)("keeps both bounds on the action in %s with follow-up %s", (bounds, followUp) => {
    const instruction = "Reinsert the ring " + bounds;
    const source = instruction + (followUp ? ", then call the clinic" : "");
    const check = (actions: readonly AdviceFrame[]) => {
      expect(actions.map(action => action.predicate.lemma)).toEqual(followUp ? ["reinsert", "call"] : ["reinsert"]);
      const action = actions[0];
      expect(action.args).toMatchObject([
        { role: AdviceArgumentRole.Object, text: "the ring", span: { start: 9, end: 17 } },
        { role: AdviceArgumentRole.Time, text: bounds, authoredPhrase: true, span: { start: 18, end: instruction.length } }
      ]);
      expect(action.args[1].normalized).toBeUndefined();
      expect(action.args[1].relation).toBeUndefined();
      expect(action).not.toMatchObject({ relation: expect.anything() });
    };
    check(parseInstructionActions(source));
    for (const { input, before, graph, member } of views(source)) {
      expect(graph.sourceText).toBe(source);
      check(graph.actions);
      expect(member.amounts).toBeUndefined();
      expect(member.schedule).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe(instruction + (followUp ? "; then call the clinic." : "."));
      const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC" };
      expect(nextDueDoses(input, { ...query, limit: 4 })).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationUnit: FhirPeriodUnit.Day, durationValue: 2 }))
        .toThrow(expect.objectContaining({ code: "missing-dose" }));
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("keeps two independent limits under conjunction", () => {
    const source = "Reinsert the ring before 8 am and after 8 pm";
    for (const { input, graph, member } of views(source)) {
      expect(graph.actions).toMatchObject([{
        predicate: { lemma: "reinsert" },
        args: [{ role: AdviceArgumentRole.Object, text: "the ring" },
          { role: AdviceArgumentRole.Time, relation: AdviceRelation.Before, normalized: "08:00:00" },
          { role: AdviceArgumentRole.Time, relation: AdviceRelation.After, normalized: "20:00:00" }]
      }]);
      expect(member.schedule).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Reinsert the ring before 08:00:00 and after 20:00:00.");
    }
  });
});

describe("631776 independent graph conditions and clock windows", () => {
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
        expect(formatSig(input, "long", { locale: "en" })).toMatch(/0?8:00/);
      }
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

  it.each([
    "before 08:00, or after 20:00",
    "before 08:00 or after 20:00 on clinic days",
    "before 8 am or after 8 pm"
  ])("retains one authored choice with all the limits in %s", text => {
    const sourceText = "Do not drive " + text;
    const action = item(sourceText, [{ role: A.Time, text, clockAlternatives: [
      { relation: R.Before, time: "08:00:00" }, { relation: R.After, time: "20:00:00" }
    ] }]);
    for (const input of inputs({ sourceText, sourceLocale: "en", actions: [action] })) {
      const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
      expect(realizeInstructionGraph(graph, "en", { preferSourceText: true })).toBe(sourceText);
    }
  });

  it("retains an authored condition and every limit on a timed guard", () => {
    const graph: Graph = { sourceText: "", sourceLocale: "en", actions: [item("", [])],
      relations: [{ kind: R.If, toActionIndex: 0, condition: { role: A.Condition, text: "dizziness" },
        conditionTiming: { role: A.Time, text: "outside clinic hours", clockAlternatives: [
          { relation: R.Before, time: "08:00:00" }, { relation: R.After, time: "20:00:00" }
        ] } }] };
    for (const input of inputs(graph)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.syntax?.instructionGraph?.relations?.[0]?.conditionTiming?.clockAlternatives).toHaveLength(2);
      expect(member.schedule).toBeUndefined();
      const text = formatSig(input, "long", { locale: "en" });
      expect(text).toMatch(/dizziness.*outside clinic hours.*before 08:00.*or after 20:00/i);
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
});

describe("Independent time and condition wording on imported actions", () => {
  const R = AdviceRelation, A = AdviceArgumentRole;
  const preview = (input: Parameters<typeof formatSig>[0], locale: string) =>
    formatSig(input, "long", { locale, realizationMode: "normalized" });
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
      const before = JSON.stringify(input);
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
      expect(JSON.stringify(input)).toBe(before);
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
        const provider = { ...getInstructionActionLocaleAdapter("en"), locale, directTime(text: string) {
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
