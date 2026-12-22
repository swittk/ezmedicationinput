import { selectedActionOrigin } from "../src/action-origin";
import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, AdviceForce, AdviceRelation, EventTiming, type AdviceArgument, type ParseOptions } from "../src/types";
import { lexInput } from "../src/lexer/lex";
import { parseClauseSign } from "../src/parser";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src/index";
import { buildInstructionGraphExtension, parseInstructionGraphExtension } from "../src/instruction-graph-fhir";
import { realizeSelectedInstructionAction } from "../src/instruction-graph";
import { HPSG_TYPE_SYSTEM, validateFeatureStructure, type HpsgFeatureNode } from "../src/hpsg/type-system";
import { eventChart } from "./helpers/event-chart";

function content(sign: NonNullable<ReturnType<typeof parseClauseSign>>) {
  return ((sign.fs.features.SYNSEM as HpsgFeatureNode).features.CONT as HpsgFeatureNode).features;
}

describe("main-chart event candidate selection", () => {
  it.each(["morning", "evening"])("retains event order when binding an admitted %s daughter", first => {
    const second = first === "morning" ? "evening" : "morning";
    const text = `Use in the ${first} in the ${second}`;
    const parsed = parseSig(text);
    const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
    expect(parsed.meta.leftoverText).toBeFalsy();
    const r6 = structuredClone(parsed.fhirNext);
    let selectedMeaning: string | undefined;
    for (const input of [structuredClone(parsed.meta.canonical.course!), structuredClone(parsed.fhir),
      r6, structuredClone(toFhirR5Dosages(r6))]) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      expect(course.instruction).toBe(text);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members.flatMap(member => member.amounts ?? [])).toEqual([]);
      expect(members.every(member => member.choice === undefined)).toBe(true);
      const args = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? [])
        .filter(action => action.predicate.lemma === "use")
        .flatMap(action => action.args.filter(arg => arg.role === AdviceArgumentRole.Time));
      const anchors = members.flatMap(member => member.schedule?.recurrence?.anchors ?? []);
      const meaning = args.length ? "local-time" : "recurrence";
      selectedMeaning ??= meaning;
      expect(meaning).toBe(selectedMeaning);
      if (meaning === "local-time") {
        expect(args.map(arg => [arg.conceptId, arg.relation, text.slice(arg.span?.start, arg.span?.end)]))
          .toEqual([first, second].map(point => [point, "in", "the " + point]));
        expect(anchors).toEqual([]);
        expect(nextDueDoses(input, query)).toEqual([]);
      } else {
        expect(anchors.slice().sort()).toEqual(["EVE", "MORN"]);
        expect(nextDueDosesDetailed(input, query).every(event =>
          !event.administration.amounts?.length)).toBe(true);
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("keeps a completed Substance with its actual action across a sequence", () => {
    const source = "Shake bottle before use; rinse with clean water";
    const selected = parseClauseSign(source)!;
    const rinse = selected.synsem.valence.instructionActions!
      .find(action => action.predicate.lemma === "rinse")!;
    expect(rinse.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Substance,
      text: "clean water", conceptId: "clean_water", relation: AdviceRelation.With,
      span: { start: source.indexOf("clean water"), end: source.length } }));
    expect(rinse.sourceText).toBe("rinse with clean water");
    const event = selected.synsem.cont.eventSelections!.find(value =>
      value.source.start === source.indexOf("with clean water"))!;
    expect(event.owner).toBeDefined();
    expect(selectedActionOrigin(event.owner!)).toBe(selectedActionOrigin(rinse));
    expect(validateFeatureStructure(selected.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
  });

  it.each([AdviceRelation.Before, AdviceRelation.After])(
    "keeps repeated Clean actions and each Rinse material on its own %s daughter", relation => {
      const phrases = [`Clean skin ${relation} rinse with warm water`,
        `Clean face ${relation} rinse with clean water`];
      const source = phrases.join(" and ");
      const selected = parseClauseSign(source)!;
      const actions = selected.synsem.valence.instructionActions!;
      expect(actions.map(action => action.predicate.lemma)).toEqual(["clean", "clean"]);
      expect(actions.map(action => action.sourceText)).toEqual(phrases);
      expect(actions.map(action => action.args.find(argument => argument.role === AdviceArgumentRole.Site)?.text))
        .toEqual(["skin", "face"]);
      const events = selected.synsem.cont.eventSelections!;
      expect(events).toHaveLength(2);
      for (let index = 0; index < events.length; index++) {
        const event = events[index];
        expect(selectedActionOrigin(event.owner!)).toBe(selectedActionOrigin(actions[index]));
        expect(event.daughters).toHaveLength(1);
        expect(event.daughters[0].relation).toBe(relation);
        const rinse = event.daughters[0].nominal.actionSynsem!;
        expect(rinse.valence.instructionActions).toHaveLength(1);
        const action = rinse.valence.instructionActions![0];
        const material = index === 0 ? "warm water" : "clean water";
        expect(action.predicate.lemma).toBe("rinse");
        expect(action.sourceText).toBe(`rinse with ${material}`);
        expect(action.args).toEqual([expect.objectContaining({ role: AdviceArgumentRole.Substance,
          relation: AdviceRelation.With, text: material,
          span: { start: source.indexOf(material), end: source.indexOf(material) + material.length } })]);
        const accompaniment = rinse.cont.eventSelections!;
        expect(accompaniment).toHaveLength(1);
        expect(selectedActionOrigin(accompaniment[0].owner!)).toBe(selectedActionOrigin(action));
        expect(actions[index].args.some(argument => argument.role === AdviceArgumentRole.Substance)).toBe(false);
      }
      expect(validateFeatureStructure(selected.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
    });

  it("retains a caller-declared Activity nominal that also spells a procedural verb", () => {
    const source = "after rinse";
    const options: ParseOptions = { instructionConceptMap: { rinse: {
      code: "clinic-rinse", role: AdviceArgumentRole.Activity, display: "clinic rinse",
      i18n: { th: "การล้างของคลินิก" }
    } } };
    const chart = eventChart(lexInput(source, options), undefined, options, source);
    expect(chart.signs.some(sign => {
      const syntax = sign.synsem.cont.eventSyntax;
      return syntax?.kind === "nominal" && syntax.nominal.kind === "activity" &&
        syntax.nominal.argument?.conceptId === "clinic-rinse";
    })).toBe(true);
    const selected = parseClauseSign("Take 1 tablet " + source, options)!;
    expect(selected.synsem.head.schedule?.activityTiming).toMatchObject([
      { relation: "after", activity: { coding: { code: "clinic-rinse" } } }
    ]);
    expect(validateFeatureStructure(selected.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
  });

  it("binds both authored Method heads and each material to its own coordinated action", () => {
    const source = "Rinse with warm water and then rinse with clean water";
    const parsed = parseSig(source);
    const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC" };
    const r6 = structuredClone(parsed.fhirNext);
    for (const input of [structuredClone(parsed.meta.canonical.course!), structuredClone(parsed.fhir),
      r6, structuredClone(toFhirR5Dosages(r6))]) {
      const course = importCanonicalCourse(input);
      expect(course.instruction).toBe(source);
      const rows = course.stages.flatMap(stage => stage.administrations);
      const actions = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
      expect(actions.map(action => [action.predicate.lemma, source.slice(action.span.start, action.span.end)]))
        .toEqual([["rinse", "Rinse with warm water"], ["rinse", "rinse with clean water"]]);
      for (const [i, text] of ["warm water", "clean water"].entries()) {
        const action = actions[i];
        expect(action.args).toMatchObject([{
          role: AdviceArgumentRole.Substance, relation: AdviceRelation.With, text,
          span: { start: source.indexOf(text), end: source.indexOf(text) + text.length }
        }]);
      }
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/warm water.*\bthen\b.*clean water/iu);
      expect(rows.flatMap(row => row.amounts ?? [])).toEqual([]);
      expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([]);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 0 });
    }
  });

  it.each([["warm water", "clean water"], ["clean water", "warm water"]])(
    "binds the elapsed duration only to the second rinse after %s and %s", (first, second) => {
      const source = `Rinse with ${first} and then rinse with ${second} for 30 seconds`;
      const sign = parseClauseSign(source)!;
      const actions = sign.synsem.valence.instructionActions!;
      const secondHead = source.indexOf("rinse");
      expect(sign.synsem.head.method?.sourceRanges).toEqual([{ start: 0, end: 5 }, { start: secondHead, end: secondHead + 5 }]);
      expect(actions.map(frame => frame.predicate.lemma)).toEqual(["rinse", "rinse"]);
      expect(actions.map(frame => frame.sourceText)).toEqual([`Rinse with ${first}`, source.slice(secondHead)]);
      const events = sign.synsem.cont.eventSelections!;
      expect(events).toHaveLength(2);
      for (const [index, text] of [first, second].entries()) {
        const event = events[index], start = source.indexOf(text);
        expect(event.owner).toBe(actions[index]);
        expect(event.arguments?.[0]).toMatchObject({ text, span: { start, end: start + text.length } });
        expect(actions[index].args).toContain(event.arguments![0]);
      }
      const durations = actions.map(frame => frame.args.filter(arg => arg.role === AdviceArgumentRole.Duration));
      expect(durations[0]).toEqual([]);
      expect(durations[1]).toEqual([expect.objectContaining({ relation: AdviceRelation.For, quantity: { value: 30, unit: "s" },
        span: { start: source.indexOf("for"), end: source.length } })]);
      expect(validateFeatureStructure(sign.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
    });

  it("keeps the primary Wash method and the second Rinse duration through both projections", () => {
    const source = "Wash with warm water and then rinse with clean water for 30 seconds";
    const parsed = parseSig(source);
    for (const input of [parsed.fhir, parsed.fhirNext]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.method?.text).toBe("Wash");
      const actions = member.syntax!.instructionGraph!.actions;
      expect(actions.map(frame => frame.predicate.lemma)).toEqual(["wash", "rinse"]);
      expect(actions.map(frame => frame.sourceText)).toEqual(["Wash with warm water", source.slice(source.indexOf("rinse"))]);
      expect(actions[0].args.map(value => value.text)).toEqual(["warm water"]);
      expect(actions[1].args.map(value => value.text)).toEqual(["clean water", "for 30 seconds"]);
      expect(actions[1].args[1].quantity).toEqual({ value: 30, unit: "s" });
    }
  });

  it("packs a registered Substance reached through lexical and modifier daughters", () => {
    const source = "with clean water";
    const chart = eventChart(lexInput(source), undefined, undefined, source);
    const complete = chart.signs.filter(sign => sign.span.start === 0 &&
      sign.span.end === 3 && sign.type === "event-complement-phrase");
    expect(complete.length).toBeGreaterThan(0);
    const material = { role: AdviceArgumentRole.Substance,
      conceptId: "clean_water", text: "clean water", relation: "with",
      components: [
        { role: "head", text: "water", coding: { code: "11713004" } },
        { role: "qualifier", text: "clean" }
      ] };
    for (const sign of complete) {
      const selection = sign.synsem.cont.eventSelections?.[0];
      expect(selection?.source).toEqual({ start: 0, end: source.length });
      expect(selection?.arguments).toMatchObject([{ ...material, span: { start: 5, end: source.length } }]);
      expect(validateFeatureStructure(sign.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
    }
    // Equivalent derivation witnesses must not duplicate the actual material
    // or turn a local rinse duration into a medication amount or schedule.
    const parsed = parseSig("Rinse with clean water for 30 seconds");
    const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
    const r6 = fresh(parsed.fhirNext);
    const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const wire of [fresh(parsed.meta.canonical.course!), fresh(parsed.fhir), r6, fresh(toFhirR5Dosages(r6))]) {
      const members = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
      expect(members.flatMap(member => member.amounts ?? [])).toEqual([]);
      expect(members.some(member => member.schedule !== undefined)).toBe(false);
      const selected = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      expect(selected.map(action => action.predicate.lemma)).toEqual(["rinse"]);
      expect(selected[0].args.filter(arg => arg.role === AdviceArgumentRole.Substance)).toMatchObject([material]);
      expect(selected[0].args.filter(arg => arg.role === AdviceArgumentRole.Duration))
        .toMatchObject([{ quantity: { value: 30, unit: "s" } }]);
      expect(nextDueDoses(wire, query)).toEqual([]);
      const supply = () => calculateTotalUnits({ dosage: wire, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day });
      let total;
      try { total = supply(); }
      catch (error) {
        expect(error).toMatchObject({ code: expect.stringMatching(/^(?:missing-dose|timing-required)$/) });
      }
      if (total !== undefined) expect(total.totalUnits).toBe(0);
    }
  });

  it("retains competing provider and exact-event signs before selecting the complete nominal", () => {
    const source = "before breakfast";
    const options: ParseOptions = { instructionConceptMap: {
      breakfast: { code: "clinic-breakfast", display: "clinic breakfast", role: AdviceArgumentRole.MealState,
        i18n: { th: "อาหารเช้าของคลินิก" } }
    } };
    const chart = eventChart(lexInput(source, options), undefined, options, source);
    const nominalSigns = chart.signs.filter(sign => sign.type === "event-nominal-sign" && sign.span.start === 1);
    expect(nominalSigns.map(sign => sign.synsem.cont.eventSyntax?.kind === "nominal"
      ? sign.synsem.cont.eventSyntax.nominal.kind : undefined)).toEqual(expect.arrayContaining(["event", "qualified-meal"]));
    expect(chart.signs.some(sign => sign.synsem.head.schedule?.when?.[0] === EventTiming["Before Breakfast"])).toBe(true);
    const selected = chart.best!;
    expect(selected.type).toBe("event-complement-phrase");
    expect(selected.synsem.head.schedule).toBeUndefined();
    expect(selected.synsem.cont.eventSelections?.[0].arguments?.[0]).toMatchObject({
      role: AdviceArgumentRole.MealState, conceptId: "clinic-breakfast", relation: "before",
      span: { start: 7, end: source.length }
    });
    expect(validateFeatureStructure(selected.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
    expect(selected.fs.features.HEAD_DTR).toBe(selected.fs.features.LEFT_DTR);
    const syntax = content(selected).EVENT_SYNTAX as HpsgFeatureNode;
    const selection = syntax.features.SELECTION as HpsgFeatureNode;
    const daughter = ((selection.features.DAUGHTERS as HpsgFeatureNode).features.FIRST as HpsgFeatureNode);
    expect(daughter.features.RELATION).toMatchObject({ value: "before" });
    expect((daughter.features.NOMINAL as HpsgFeatureNode).features.CONCEPT)
      .toMatchObject({ value: "clinic-breakfast" });
    const main = parseClauseSign("Take 1 tablet " + source + " daily", options)!;
    expect(main.synsem.head.schedule?.when ?? []).toEqual([]);
    expect(main.synsem.cont.eventSelections?.[0].arguments?.[0].conceptId).toBe("clinic-breakfast");
  });

  it.each([
    ["Take 1 tablet after peritoneal dialysis", "after peritoneal dialysis"],
    ["รับประทาน 1 เม็ดหลังล้างไตทางช่องท้อง", "หลังล้างไตทางช่องท้อง"]
  ])("closes the registered Activity daughter before scheduling: %s", (source, phrase) => {
    const selected = parseClauseSign(source)!;
    const expected = { relation: "after", activity: { coding: { code: "71192002" } } };
    expect(selected.synsem.head.schedule?.activityTiming).toMatchObject([expected]);
    const event = selected.synsem.cont.eventSelections?.find(selection =>
      selection.source.start === source.indexOf(phrase));
    expect(event).toMatchObject({ representation: "schedule",
      source: { start: source.indexOf(phrase), end: source.length },
      daughters: [{ relation: "after", nominal: { kind: "activity",
        temporalActivity: { coding: { code: "71192002" } } } }] });
    expect(event?.arguments).toBeUndefined();
    expect(validateFeatureStructure(selected.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
    const chart = eventChart(lexInput(source), undefined, undefined, source);
    const composed = chart.signs.find(sign => sign.type === "event-complement-phrase" &&
      sign.synsem.head.schedule?.activityTiming?.[0]?.activity.coding?.code === "71192002");
    expect(composed?.fs.features.HEAD_DTR).toBe(composed?.fs.features.LEFT_DTR);
    expect(composed?.fs.features.RIGHT_DTR).toBeDefined();
    expect(selected.evidence.some(item => item.rule === "hpsg.lex.schedule.activityTiming.registeredNoun")).toBe(false);
  });

  it("selects the complete unresolved nominal and alternative while keeping each exact candidate visible", () => {
    const source = "30 minutes before a heavy meal or bedtime";
    const chart = eventChart(lexInput(source), undefined, undefined, source);
    const selected = chart.best!;
    expect(selected.span).toEqual({ start: 0, end: lexInput(source).length });
    expect(selected.synsem.head.schedule).toBeUndefined();
    expect(selected.synsem.cont.eventSelections?.[0]).toMatchObject({
      kind: "coordination", coordination: "disjunction", source: { start: 0, end: source.length }
    });
    expect(selected.synsem.valence.instructions?.[0].text).toBe(source);
    expect(chart.signs.some(sign => sign.synsem.cont.eventSyntax?.kind === "nominal" &&
      sign.synsem.cont.eventSyntax.nominal.event?.timing === EventTiming.Meal)).toBe(true);
    expect(chart.signs.some(sign => sign.synsem.cont.eventSyntax?.kind === "nominal" &&
      sign.synsem.cont.eventSyntax.nominal.event?.timing === EventTiming["Before Sleep"])).toBe(true);
    expect(validateFeatureStructure(selected.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
    expect(selected.fs.features.LEFT_DTR).toBeDefined();
    expect(selected.fs.features.RIGHT_DTR).toBeDefined();
  });

  it("composes two measured relation heads with one shared event daughter", () => {
    const source = "1 hour before or 2 hours after meals";
    const chart = eventChart(lexInput(source), undefined, undefined, source);
    const selected = chart.best!, selection = selected.synsem.cont.eventSelections?.[0];
    expect(selection?.kind).toBe("relation-coordination");
    expect(selection?.daughters[0].nominal).toBe(selection?.daughters[1].nominal);
    expect(selection?.daughters.map(daughter => [daughter.relation, daughter.quantity?.minutes]))
      .toEqual([["before", 60], ["after", 120]]);
    expect(selected.synsem.head.schedule?.eventAlternatives).toEqual([
      { when: [EventTiming["Before Meal"]], offset: 60 },
      { when: [EventTiming["After Meal"]], offset: 120 }
    ]);
    expect(selection?.arguments).toBeUndefined();
    expect(validateFeatureStructure(selected.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
  });

  it("keeps WITHOUT and a provider MealState inside the same selected coordinated phrase", () => {
    const source = "without breakfast or a recovery meal";
    const options: ParseOptions = { instructionConceptMap: {
      "recovery meal": { code: "recovery-meal", display: "recovery meal", role: AdviceArgumentRole.MealState }
    } };
    const tokens = lexInput(source, options), chart = eventChart(tokens, undefined, options, source);
    const selected = chart.best!;
    expect(selected.synsem.head.schedule).toBeUndefined();
    expect(selected.synsem.cont.eventSelections?.[0].daughters.map(daughter =>
      [daughter.relation, daughter.nominal.kind])).toEqual([
      ["without", "event"], ["without", "qualified-meal"]
    ]);
    expect(selected.synsem.cont.eventSelections?.[0].source).toEqual({ start: 0, end: source.length });
    const unavailable = tokens.find(token => token.original === "recovery")!;
    const consumed = eventChart(tokens, new Set([unavailable.index]), options, source);
    expect(consumed.best?.synsem.cont.eventSelections?.some(selection => selection.end === tokens.length)).toBe(false);
  });

  it("selects a shared meal relation over actual Thai daypart daughters", () => {
    const source = "เช้าและเย็นหลังอาหาร";
    const selected = eventChart(lexInput(source), undefined, undefined, source).best!;
    expect(selected.synsem.head.schedule).toMatchObject({
      when: [EventTiming["After Breakfast"], EventTiming["After Dinner"]], frequency: 2, period: 1, periodUnit: "d"
    });
    expect(selected.synsem.cont.eventSelections?.[0]).toMatchObject({
      kind: "daypart-relation", source: { start: 0, end: source.length }
    });
    expect(selected.synsem.cont.eventSelections?.[0].daughters.map(daughter => daughter.nominal.event?.timing))
      .toEqual([EventTiming.Morning, EventTiming.Evening]);
    expect(validateFeatureStructure(selected.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
  });

  it("binds one overt meal relation over adjacent meal daughters and closes before bedtime", () => {
    const selected = parseClauseSign("pc breakfast lunch dinner hs")!;
    expect(selected.synsem.head.schedule?.when).toEqual([
      EventTiming["After Breakfast"], EventTiming["After Lunch"], EventTiming["After Dinner"], EventTiming["Before Sleep"]
    ]);
    const event = selected.synsem.cont.eventSelections?.find(selection => selection.daughters.length === 3);
    expect(event?.daughters.map(daughter => daughter.relation)).toEqual(["after", "after", "after"]);
    expect(event?.source).toEqual({ start: 0, end: "pc breakfast lunch dinner".length });
  });

  it("keeps an explicitly coordinated evening independent of a generic before-meal event", () => {
    const selected = parseClauseSign("รับประทานก่อนอาหาร และ ตอนเย็น", { locale: "th" })!;
    expect(selected.synsem.head.schedule?.when).toEqual([EventTiming["Before Meal"], EventTiming.Evening]);
    const event = selected.synsem.cont.eventSelections?.find(selection => selection.daughters.length === 2);
    expect(event?.daughters.map(daughter => daughter.relation)).toEqual(["before", undefined]);
  });

  it("retains a complete unresolved bound as one authored Time without borrowing its known event suffix", () => {
    const phrase = "within 30 minutes of waking", source = "Take 1 tablet " + phrase + " daily";
    const selected = parseClauseSign(source)!;
    expect(selected.synsem.head.schedule).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(selected.synsem.head.schedule?.when ?? []).toEqual([]);
    expect(selected.synsem.cont.eventSelections?.[0]).toMatchObject({
      source: { start: 14, end: 14 + phrase.length },
      arguments: [{ role: AdviceArgumentRole.Time, text: phrase, authoredPhrase: true,
        span: { start: 14, end: 14 + phrase.length } }]
    });
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      expect(text.split(phrase)).toHaveLength(2);
      expect(text).not.toContain("at " + phrase);
    }
  });

  it("preserves marked Time source and leaves independent unmarked Time realization unchanged", () => {
    const source = "Take within 30 minutes of waking";
    const marked = { force: AdviceForce.Instruction, predicate: { lemma: "take", semanticClass: "administration" },
      args: [{ role: AdviceArgumentRole.Time, text: "within 30 minutes of waking", authoredPhrase: true as const }],
      span: { start: 0, end: source.length }, sourceText: source };
    const saved = JSON.parse(JSON.stringify(buildInstructionGraphExtension({ sourceText: source, actions: [marked] })!));
    const restored = parseInstructionGraphExtension([saved])!;
    expect(restored.actions[0].args[0].authoredPhrase).toBe(true);
    expect(realizeSelectedInstructionAction(restored.actions[0], "en")).toBe(source);
    const unmarked = { ...marked, args: [{ role: AdviceArgumentRole.Time, text: "10 am" }] };
    expect(realizeSelectedInstructionAction(unmarked, "en")).toBe("Take at 10 am");
    expect(unmarked.args[0]).not.toHaveProperty("authoredPhrase");
  });

  it("retains declared shared-head ellipsis and complete relation facts on selected anchors", () => {
    const source = "หลังอาหารเช้าหรือเย็น";
    const selected = eventChart(lexInput(source), undefined, undefined, source).best!;
    const anchors = selected.synsem.valence.temporal?.eventAnchors;
    expect(anchors).toMatchObject([
      { event: EventTiming["After Breakfast"], relation: "after", nominalEvent: EventTiming.Breakfast },
      { event: EventTiming["After Dinner"], relation: "after", nominalEvent: EventTiming.Dinner }
    ]);
    expect(anchors?.[0].nominalEllipsis).toMatchObject({
      [EventTiming.Morning]: EventTiming.Breakfast, [EventTiming.Evening]: EventTiming.Dinner
    });
    expect(anchors?.[1].nominalEllipsis).toBe(anchors?.[0].nominalEllipsis);
    expect(anchors?.some(anchor => anchor.bare)).toBe(false);
    expect(parseClauseSign("evening")?.synsem.valence.temporal?.eventAnchors)
      .toMatchObject([{ event: EventTiming.Evening, bare: true, nominalEvent: EventTiming.Evening }]);
    expect(parseClauseSign("PCV")?.synsem.valence.temporal?.eventAnchors)
      .toMatchObject([{ event: EventTiming["After Dinner"], relation: "after", nominalEvent: EventTiming.Dinner }]);
    expect(parseClauseSign("PCV")?.synsem.valence.temporal?.eventAnchors?.[0].bare).toBeUndefined();
  });

  it.each([
    ["ทาระหว่างร่องนิ้ว วันละ 2 ครั้ง เช้า เย็น หลังทาไม่ควรทานอาหาร", "ไม่ควรทานอาหาร", "eat-food"],
    ["ทา 1 กรัม ระหว่างร่องนิ้ว เช้าและเย็น นาน 3 วัน หลังทาให้ล้างมือ", "ให้ล้างมือ", "wash"]
  ])("closes a selected post-application Activity over its actual following head: %s", (source, target, predicate) => {
    const selected = parseClauseSign(source, { locale: "th" })!;
    const scope = selected.synsem.cont.scopedAdministrations?.find(candidate =>
      candidate.condition.sourceStart === source.indexOf("หลังทา"));
    expect(scope?.condition).toMatchObject({
      relation: "after", text: "หลังทา",
      sourceStart: source.indexOf("หลังทา"), sourceEnd: source.indexOf(target),
      targetStart: source.indexOf(target), targetEnd: source.length,
      predicateTiming: { role: AdviceArgumentRole.Activity, coding: { code: "129425003" } }
    });
    const action = selected.synsem.valence.instructionActions?.find(frame => frame.predicate.lemma === predicate);
    expect(action).toBeDefined();
    expect(selectedActionOrigin(scope!.condition.frames[0])).toBe(selectedActionOrigin(action!));
    expect(action!.args.some(argument => argument.role === AdviceArgumentRole.Activity)).toBe(false);
    expect(selected.synsem.head.schedule?.activityTiming).toBeUndefined();
    expect(selected.synsem.nonlocal?.scopeRequirements ?? []).toEqual([]);
    expect(validateFeatureStructure(selected.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
  });

  it("selects an unresolved activity and its internal material as one complete temporal daughter", () => {
    const phrase = "after cleansing skin with water";
    const selected = eventChart(lexInput(phrase), undefined, undefined, phrase).best!;
    expect(selected.synsem.head.schedule).toBeUndefined();
    expect(selected.synsem.cont.eventSelections).toMatchObject([{
      source: { start: 0, end: phrase.length },
      arguments: [{ role: AdviceArgumentRole.Time, text: phrase, authoredPhrase: true,
        span: { start: 0, end: phrase.length } }]
    }]);
    const syntax = content(selected).EVENT_SYNTAX as HpsgFeatureNode;
    const selection = syntax.features.SELECTION as HpsgFeatureNode;
    const daughter = ((selection.features.DAUGHTERS as HpsgFeatureNode).features.FIRST as HpsgFeatureNode);
    expect((daughter.features.NOMINAL as HpsgFeatureNode).features.ADJUNCTS).toBeDefined();
    expect(validateFeatureStructure(selected.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
    const main = parseClauseSign("Apply 1 g gel twice daily " + phrase)!;
    expect(main.synsem.head.dose).toMatchObject({ value: 1, unit: "g" });
    expect(main.synsem.head.schedule).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(main.synsem.head.schedule?.when).toBeUndefined();
    const action = main.synsem.valence.instructionActions?.find(frame => frame.predicate.lemma === "apply");
    expect(action?.args.some(argument => argument.role === AdviceArgumentRole.Substance)).toBe(false);
    expect(action?.args.find(argument => argument.role === AdviceArgumentRole.Time))
      .toMatchObject({ text: phrase, authoredPhrase: true });
    const adjunct = main.synsem.cont.eventSelections?.[0];
    expect(adjunct?.owner).toBeDefined();
    expect(selectedActionOrigin(adjunct!.owner!)).toBe(selectedActionOrigin(action!));
  });

  it("licenses registered activity nominals only under temporal governors", () => {
    const source = "Swallow two tablets whole without chewing";
    const selected = parseClauseSign(source)!;
    expect(selected.synsem.cont.eventSelections).toBeUndefined();
    expect(selected.synsem.valence.instructionActions).toEqual(expect.arrayContaining([
      expect.objectContaining({ predicate: expect.objectContaining({ lemma: "chew" }),
        polarity: "negate", sourceText: "without chewing" })
    ]));
    expect(selected.synsem.head.dose).toMatchObject({ value: 2, unit: "tab" });
    const temporal = eventChart(lexInput("after rinsing with water"), undefined, undefined,
      "after rinsing with water").best!;
    expect(temporal.synsem.cont.eventSelections?.[0]).toMatchObject({
      representation: "instruction",
      arguments: [{ role: AdviceArgumentRole.Time, text: "after rinsing with water", authoredPhrase: true }]
    });
    expect(temporal.synsem.valence.instructionActions).toBeUndefined();
  });

  it.each([
    { source: "Swallow two tablets whole without chewing", complement: "without chewing", actions: ["chew"] },
    { source: "Take 2 capsules whole without crushing or chewing twice daily",
      complement: "without crushing or chewing", actions: ["crush", "chew"] }
  ])("retains discharged instruction complement source and formal Action reentrancy: $source", fixture => {
    const selected = parseClauseSign(fixture.source)!;
    expect(selected.synsem.cont.eventSelections).toBeUndefined();
    const directives = selected.synsem.valence.instructionDirectives!
      .filter(directive => directive.complementRelation === AdviceRelation.Without);
    expect(directives.map(directive => directive.frame.predicate.lemma)).toEqual(fixture.actions);
    const start = fixture.source.indexOf(fixture.complement);
    const list = (value: HpsgFeatureNode): HpsgFeatureNode[] => {
      const items: HpsgFeatureNode[] = [];
      for (let current = value; current.features.FIRST; current = current.features.REST as HpsgFeatureNode)
        items.push(current.features.FIRST as HpsgFeatureNode);
      return items;
    };
    const valence = ((selected.fs.features.SYNSEM as HpsgFeatureNode).features.VALENCE as HpsgFeatureNode).features;
    const actions = list((valence.ACTIONS as HpsgFeatureNode).features.MEMBERS as HpsgFeatureNode);
    const complements = list(valence.INSTRUCTION_COMPLEMENTS as HpsgFeatureNode);
    for (const directive of directives) {
      expect(directive.complementSource).toEqual({ start, end: start + fixture.complement.length });
      expect(directive.complementSource).toBe(directives[0].complementSource);
      expect(directive.frame.polarity).toBe("negate");
      const index = selected.synsem.valence.instructionActions!.indexOf(directive.frame);
      expect(index).toBeGreaterThanOrEqual(0);
      const formal = complements.find(node => node.features.OWNER === actions[index])!;
      expect(formal).toBeDefined();
      expect(formal.features.COMPLEMENT_START).toMatchObject({ kind: "atom", type: "number", value: start });
      expect(formal.features.COMPLEMENT_END).toMatchObject({
        kind: "atom", type: "number", value: start + fixture.complement.length });
    }
    expect(validateFeatureStructure(selected.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
  });

  it("does not discharge an open event head through generic clause adjacency", () => {
    const source = "Take 1 tablet before daily";
    const parsed = parseSig(source);
    const configured = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC",
      limit: 2, durationValue: 2, durationUnit: FhirPeriodUnit.Day, eventClock: { CM: "08:00" } };
    const wireViews = (value: ReturnType<typeof parseSig>) => [
      value.meta.canonical.course!, value.fhir, value.fhirNext, toFhirR5Dosages(value.fhirNext)
    ].map(input => structuredClone(input));
    for (const input of wireViews(parsed)) {
      const course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(course.instruction).toBe(source);
      expect(members.flatMap(member => member.amounts ?? [])).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(members.every(member => member.schedule?.recurrence === undefined)).toBe(true);
      expect(nextDueDoses(input, configured)).toEqual([]);
      expect(() => calculateTotalUnits({ ...configured, dosage: input }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/\bbefore daily\b/iu);
    }
    for (const control of ["Take 1 tablet daily", "Take 1 tablet daily before breakfast"]) {
      for (const input of wireViews(parseSig(control))) {
        expect(nextDueDoses(input, configured)).toHaveLength(2);
        expect(calculateTotalUnits({ ...configured, dosage: input })).toMatchObject({ totalUnits: 2, unit: "tab" });
      }
    }
  });
});


describe("selected shared-nominal relation alternatives", () => {
  it.each([
    ["with or without food", [AdviceRelation.With, AdviceRelation.Without]],
    ["without or with food", [AdviceRelation.Without, AdviceRelation.With]],
    ["with or without meals", [AdviceRelation.With, AdviceRelation.Without]],
    ["without or with meals", [AdviceRelation.Without, AdviceRelation.With]]
  ] as const)("retains OR as one selected argument through fresh wire input: %s", (phrase, alternatives) => {
    const source = "Take 1 tablet " + phrase + " daily";
    const sign = parseClauseSign(source)!;
    const selected = sign.synsem.cont.eventSelections?.find(selection => selection.kind === "relation-coordination");
    expect(selected?.coordination).toBe("disjunction");
    expect(selected?.arguments).toHaveLength(1);
    expect(selected?.arguments?.[0]).toMatchObject({ role: AdviceArgumentRole.Substance,
      conceptId: "food", relationAlternatives: alternatives });
    expect(selected?.arguments?.[0].relation).toBeUndefined();
    expect(selected?.daughters[0].nominal).toBe(selected?.daughters[1].nominal);
    expect(validateFeatureStructure(sign.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input)!;
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const member = course.stages[0].administrations[0];
      const syntax = member.syntax!;
      const arguments_: AdviceArgument[] = [];
      for (const action of syntax.instructionGraph?.actions ?? []) arguments_.push(...action.args);
      for (const row of syntax.additionalInstructions ?? [])
        for (const frame of row.frames ?? []) arguments_.push(...frame.args);
      const argument = arguments_.find(argument => argument.relationAlternatives?.length);
      expect(argument?.relationAlternatives).toEqual(alternatives);
      expect(argument?.conceptId).toBe("food");
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain(alternatives[0] + " or " + alternatives[1] + " food");
      expect((en.match(/\bor\b/gi) ?? []).length).toBe(1);
      expect(th).toContain("หรือ");
      expect(th).toContain("อาหาร");
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("keeps conjunctive different relations and nominal OR distinct", () => {
    const conjunction = parseClauseSign("Take 1 tablet with food and without alcohol daily")!;
    expect(conjunction.synsem.cont.eventSelections?.some(selection =>
      selection.arguments?.some(argument => argument.relationAlternatives?.length))).toBe(false);
    const nominal = parseSig("Take 1 tablet daily with food or milk");
    for (const input of [nominal.meta.canonical.course!, JSON.parse(JSON.stringify(nominal.fhir)),
      JSON.parse(JSON.stringify(nominal.fhirNext))]) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("with food or milk");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("หรือ");
    }
  });

  it("retains the selected provider nominal inside a relational choice", () => {
    const source = "Take 1 tablet with or without clinic food daily";
    const options: ParseOptions = { instructionConceptMap: { "clinic food": {
      code: "clinic-food", role: AdviceArgumentRole.Substance, display: "clinic food",
      i18n: { th: "อาหารของคลินิก" }
    } } };
    const sign = parseClauseSign(source, options)!;
    expect(sign.synsem.cont.eventSelections?.find(selection => selection.kind === "relation-coordination")
      ?.arguments?.[0]).toMatchObject({ conceptId: "clinic-food",
        relationAlternatives: [AdviceRelation.With, AdviceRelation.Without] });
    const parsed = parseSig(source, options);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("with or without clinic food");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("อาหารของคลินิก");
    }
  });
});

it("keeps both exact provider meanings when a longer declared Time actually overlaps a cadence spelling", () => {
  const source = "after restbell once daily";
  const options: ParseOptions = { instructionConceptMap: {
    restbell: { code: "ordinary-rest-bell", display: "Ordinary rest bell", role: AdviceArgumentRole.Time, eventTiming: EventTiming.Dinner },
    "restbell once": { code: "special-rest-bell", display: "Special rest bell", role: AdviceArgumentRole.Time, eventTiming: EventTiming.Lunch }
  } };
  const chart = eventChart(lexInput(source, options), undefined, options, source);
  const meanings = new Map<string, EventTiming>();
  for (const sign of chart.signs) for (const event of sign.synsem.cont.eventSelections ?? []) {
    const argument = event.daughters[0]?.nominal.argument;
    const when = event.timing?.schedule.when;
    if (event.daughters.length === 1 && argument?.conceptId && when?.length === 1) meanings.set(argument.conceptId, when[0]);
  }
  expect(meanings.get("ordinary-rest-bell")).toBe(EventTiming["After Dinner"]);
  expect(meanings.get("special-rest-bell")).toBe(EventTiming["After Lunch"]);
});
