import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, AdviceForce, EventTiming, type ParseOptions } from "../src/types";
import { lexInput } from "../src/lexer/lex";
import { parseClauseSign } from "../src/parser";
import { parseSig, formatSig } from "../src/index";
import { buildInstructionGraphExtension, parseInstructionGraphExtension } from "../src/instruction-graph-fhir";
import { realizeSelectedInstructionAction } from "../src/instruction-graph";
import { HPSG_TYPE_SYSTEM, validateFeatureStructure, type HpsgFeatureNode } from "../src/hpsg/type-system";
import { eventChart } from "./helpers/event-chart";

function content(sign: NonNullable<ReturnType<typeof parseClauseSign>>) {
  return ((sign.fs.features.SYNSEM as HpsgFeatureNode).features.CONT as HpsgFeatureNode).features;
}

describe("main-chart event candidate selection", () => {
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

  it("does not discharge an open event head through generic clause adjacency", () => {
    const selected = parseClauseSign("Take 1 tablet before daily")!;
    expect(selected.synsem.cont.eventSyntax).toBeUndefined();
    expect(selected.synsem.cont.eventSelections).toBeUndefined();
    expect(selected.synsem.head.schedule?.when ?? []).toEqual([]);
    expect(selected.synsem.head.schedule).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
  });
});
