import { describe, expect, it, vi } from "vitest";
import { bindAuthoredInstructionOccurrences } from "../src/instruction-occurrence";
import { intrinsicConditionCandidatesAt, otherwiseConditionMarkerAt, parseMedicationGuard } from "../src/hpsg/constructions";
import { parseSig as parsePublicSig, getDosageCondition, toFhirR5Dosages, evaluateMedicationCondition,
  importCanonicalCourse, calculateTotalUnits } from "../src/index";
import * as structuredValues from "../src/stable-structure";
import { parseHpsgChart } from "../src/hpsg/chart";
import { selectedUtteranceClauseSigns } from "../src/hpsg/utterance-model";
import * as chartParser from "../src/hpsg/chart";
import { connectorLexicalRule, methodLexicalRule, productLexicalRule, routeLexicalRule } from "../src/hpsg/rules/core-rules";
import { siteLexicalRule } from "../src/hpsg/rules/site-rules";
import { FhirPeriodUnit, RouteCode } from "../src/types";
import { parseSig } from "./helpers/r5-parser";
import {
  HPSG_TYPE_SYSTEM,
  HpsgTypeSystem,
  canonicalFeatureStructure,
  featureAtom,
  featureNode,
  unifyFeatureStructures,
  validateFeatureStructure
} from "../src/hpsg/type-system";
import { combineSignFeatureStructures, signFeatureStructure, synsemFeatureStructure } from "../src/hpsg/feature-structure";
import { selectHpsgConstruction } from "../src/hpsg/constructions";
import { emptySynsem, lexicalSign } from "../src/hpsg/signature";
import type { HpsgSign, HpsgType } from "../src/hpsg/signature";
import { combineSigns } from "../src/hpsg/unification";
import { tokenize, parseClauseState, parseClauseSign } from "../src/parser";
import * as nativeParser from "../src/parser";
import { ParserState } from "../src/parser-state";
import { findMedicationDateListSpans } from "../src/date-interpretation";
import {
  calendarExclusionLexicalRule,
  conditionLexicalRule
} from "../src/hpsg/rules/condition-rules";

function clinicalRuleContext(input: string) {
  const tokens = tokenize(input);
  return {
    state: new ParserState(input, tokens),
    tokens,
    dateSpans: findMedicationDateListSpans(input),
    limit: tokens.length,
    clinicalCache: {},
    deps: {
      addDayOfWeekList: () => undefined,
      addWhen: () => undefined,
      isCompatibleRouteRefinement: () => true,
      markToken: () => undefined,
      normalizeSiteText: (text: string) => text,
      recordEvidence: () => undefined,
      refreshMethodSurface: () => undefined,
      setRoute: () => undefined
    }
  };
}

it("keeps a registered full route ahead of its shorter lexical alternative", () => {
  const source = "via intravenous central line";
  const ordinary = RouteCode["Intravenous route"];
  const central = RouteCode["Intravenous central route (qualifier value)"];
  const buildContext = () => ({ ...clinicalRuleContext(source), options: { routeMap: { "intravenous central line": central } } });
  const context = buildContext();
  const signs = routeLexicalRule().match(context, 0);
  expect(signs[0].synsem.head.route?.code).toBe(central);
  expect(signs[0].span.end).toBe(context.tokens.length);
  expect(signs.some(sign => sign.span.end === 2 && sign.synsem.head.route?.code === ordinary)).toBe(true);
  for (const ctx of [context, buildContext()]) {
    const [exact] = routeLexicalRule(2).match(ctx, 0);
    expect(exact.span).toEqual({ start: 0, end: 2 });
    expect(exact.synsem.head.route?.code).toBe(ordinary);
  }
  const interrupted = buildContext();
  interrupted.state.consumed.add(interrupted.tokens[2].index);
  expect(routeLexicalRule().match(interrupted, 0).map(sign => sign.span.end)).toEqual([2]);
});

function firstLexicalMatch(
  rule: ReturnType<typeof conditionLexicalRule>,
  input: string
) {
  const context = clinicalRuleContext(input);
  for (let index = 0; index < context.limit; index += 1) {
    const match = rule.match(context, index)[0];
    if (match) return match;
  }
  return undefined;
}

describe("registered product method ownership", () => {
  it("preserves bare and punctuated methods when no available product nominal owns them", () => {
    const method = methodLexicalRule();
    for (const [source, verb] of [
      ["Spray 1 puff twice daily", "spray"],
      ["nasal; Spray 1 puff twice daily", "spray"],
      ["Do not use soap; shampoo daily", "shampoo"],
      ["Do not use soap. shampoo daily", "shampoo"]
    ]) {
      const context = clinicalRuleContext(source);
      const head = context.tokens.findIndex(token => token.lower === verb);
      expect(method.match(context, head)[0]?.synsem.head.method?.verb).toBe(verb);
    }
    const product = clinicalRuleContext("nasal spray 1 puff twice daily");
    expect(productLexicalRule().match(product, 0).some(sign => sign.synsem.head.route?.code === "46713006")).toBe(true);
    expect(method.match(product, 1)).toEqual([]);
    product.state.consumed.add(product.tokens[0].index);
    expect(method.match(product, 1)[0]?.synsem.head.method?.verb).toBe("spray");
  });
});

describe("bounded coordination tokens", () => {
  it("does not consume a following connector past the constituent boundary", () => {
    const context = clinicalRuleContext("take 1 tab, and 2 tabs");
    const comma = context.tokens.findIndex(token => token.original === ",");
    expect(comma).toBeGreaterThan(0);
    context.limit = comma + 1;
    const sign = connectorLexicalRule().match(context, comma)[0];
    expect(sign?.consumedTokenIndices).toEqual([context.tokens[comma].index]);
  });

  it("does not reclaim a following connector already consumed by another construction", () => {
    const context = clinicalRuleContext("take 1 tab, and 2 tabs");
    const comma = context.tokens.findIndex(token => token.original === ",");
    const next = context.tokens[comma + 1];
    expect(next).toBeDefined();
    context.state.consumed.add(next.index);
    const sign = connectorLexicalRule().match(context, comma)[0];
    expect(sign?.consumedTokenIndices).toEqual([context.tokens[comma].index]);
  });
});

it("leaves the following administration coordinator outside a governed anatomical site", () => {
  const context = clinicalRuleContext(
    "instill 1 drop in left eye and 2 drops in right eye 30 minutes before breakfast");
  const site = siteLexicalRule().match(context, 3)
    .find(sign => sign.synsem.valence.site?.locativeGovernor === "in");
  expect(site?.tokens.map(token => token.original)).toEqual(["in", "left", "eye"]);
  expect(site?.synsem.valence.site).toMatchObject({
    text: "left eye", locativeGovernor: "in", range: { start: 18, end: 26 }
  });
  expect(context.tokens[site!.span.end].original).toBe("and");
});

it("retains the authored destination governor in every complete anatomical Site reading", () => {
  const source = "Shake bottle before use; pour product 1-2 mL into the palm";
  const chart = vi.spyOn(chartParser, "parseHpsgChart");
  try {
    parseClauseSign(source);
    const limit = tokenize(source).length;
    const complete = chart.mock.results.flatMap(result => result.type === "return"
      ? result.value.signs.filter(sign => sign.span.start === 0 && sign.span.end === limit) : []);
    const sites = complete.flatMap(sign => sign.synsem.valence.site ? [sign.synsem.valence.site] : []);
    expect(sites.length).toBeGreaterThan(0);
    expect(complete.some(sign => !sign.synsem.valence.site &&
      sign.synsem.valence.instructionActions?.some(action => action.predicate.lemma === "pour" &&
        action.args?.some(argument => argument.relation === "into" && argument.text === "the palm")))).toBe(true);
    for (const site of sites) {
      expect(site).toMatchObject({ text: "palm", locativeGovernor: "into",
        coding: { code: "731973001" }, range: { start: 54, end: 58 } });
    }
  } finally { chart.mockRestore(); }
});

it("keeps an administration clock out of a following warning clause", () => {
  const source = "Instill 1 drop in the right eye at 08:00 and 1 drop in the left eye at 20:00 daily for 7 days. Skip the drops in the left eye on Mondays. Skip the drops in the right eye on Fridays. Do not drive. Arrange a ride home.";
  const chart = vi.spyOn(chartParser, "parseHpsgChart");
  try {
    const selected = parseClauseSign(source);
    const selectedMembers = selected?.synsem.cont.utterance?.members.map(member => member.synsem) ?? [];
    expect(selectedMembers.map(member => ({
      site: member.valence.site?.text, clocks: member.head.schedule?.timeOfDay
    }))).toEqual([
      { site: "right eye", clocks: ["08:00:00"] },
      { site: "left eye", clocks: ["20:00:00"] }
    ]);
    const limit = tokenize(source).length;
    const complete = chart.mock.results.flatMap(result => result.type === "return"
      ? result.value.signs.filter(sign => sign.span.start === 0 && sign.span.end === limit) : []);
    expect(complete.length).toBeGreaterThan(0);
    for (const sign of complete) for (const member of sign.synsem.cont.utterance?.members ?? []) {
      if (member.synsem.valence.site?.text === "right eye" &&
          member.synsem.head.dose?.attachmentClass !== "procedure") {
        expect(member.synsem.head.schedule?.timeOfDay ?? []).not.toContain("20:00:00");
      }
    }
  } finally { chart.mockRestore(); }
});

it("keeps an unfinished withholding Time from becoming a positive administration schedule", () => {
  const source = "Instill 1 drop in the right eye at 08:00 and 1 drop in the left eye at 20:00 daily for 7 days. Skip the drops in the left eye on Mondays. Skip the drops in the right eye on Fridays. Do not drive. Arrange a ride home.";
  const chart = vi.spyOn(chartParser, "parseHpsgChart");
  try {
    parseClauseSign(source);
    const limit = tokenize(source).length;
    const complete = chart.mock.results.flatMap(result => result.type === "return"
      ? result.value.signs.filter(sign => sign.span.start === 0 && sign.span.end === limit) : []);
    expect(complete.length).toBeGreaterThan(0);
    const members = complete.flatMap(sign => sign.synsem.cont.utterance?.members.map(member => member.synsem) ?? [sign.synsem]);
    expect(members.some(member => member.valence.site?.text === "left eye" &&
      member.head.schedule?.dayOfWeek?.join(",") === "tue,wed,thu,fri,sat,sun")).toBe(true);
    for (const member of members) {
      expect(member.head.schedule?.dayOfWeek).not.toEqual(["mon"]);
    }
  } finally { chart.mockRestore(); }
});

it("keeps postposed Activity with its preceding action across a later command", () => {
  const source = "Shake bottle before use; use in the morning";
  const chart = vi.spyOn(chartParser, "parseHpsgChart");
  try {
    parseClauseSign(source);
    const limit = tokenize(source).length;
    const complete = chart.mock.results.flatMap(result => result.type === "return"
      ? result.value.signs.filter(sign => sign.span.start === 0 && sign.span.end === limit) : []);
    expect(complete.length).toBeGreaterThan(0);
    for (const sign of complete) {
      const members = sign.synsem.cont.utterance?.members.map(member => member.synsem) ?? [sign.synsem];
      const shake = members.flatMap(member => member.valence.instructionActions ?? [])
        .find(action => action.predicate.lemma === "shake");
      expect(shake).toMatchObject({ sourceText: "Shake bottle before use", span: { start: 0, end: 23 } });
      expect(shake?.args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: "activity", relation: "before", span: { start: 20, end: 23 } })
      ]));
    }
  } finally { chart.mockRestore(); }
});

it("keeps postposed Substance with its preceding action across a later command", () => {
  const source = "rinse with clean water; use in the morning";
  const chart = vi.spyOn(chartParser, "parseHpsgChart");
  try {
    parseClauseSign(source);
    const limit = tokenize(source).length;
    const complete = chart.mock.results.flatMap(result => result.type === "return"
      ? result.value.signs.filter(sign => sign.span.start === 0 && sign.span.end === limit) : []);
    expect(complete.length).toBeGreaterThan(0);
    for (const sign of complete) {
      const members = sign.synsem.cont.utterance?.members.map(member => member.synsem) ?? [sign.synsem];
      const rinse = members.flatMap(member => member.valence.instructionActions ?? [])
        .find(action => action.predicate.lemma === "rinse");
      expect(rinse).toMatchObject({ sourceText: "rinse with clean water", span: { start: 0, end: 22 },
        args: [{ role: "substance", conceptId: "clean_water", span: { start: 11, end: 22 } }] });
      const material = members.flatMap(member => member.cont.eventSelections ?? [])
        .find(event => event.source.start === 6 && event.source.end === 22);
      expect(material?.owner?.predicate.lemma).toBe("rinse");
    }
  } finally { chart.mockRestore(); }
});

it("keeps a registered Activity under its actual Event governor in every complete reading", () => {
  const source = "Shake bottle before use";
  const chart = vi.spyOn(chartParser, "parseHpsgChart");
  try {
    parseClauseSign(source);
    const limit = tokenize(source).length;
    const complete = chart.mock.results.flatMap(result => result.type === "return"
      ? result.value.signs.filter(sign => sign.span.start === 0 && sign.span.end === limit) : []);
    expect(complete.length).toBeGreaterThan(0);
    const nominals = complete.flatMap(sign => sign.synsem.cont.eventSelections ?? [])
      .flatMap(selection => selection.daughters.map(daughter => daughter.nominal));
    expect(nominals.some(nominal => nominal.temporalActivity)).toBe(true);
    // The unqualified support Method and its registered Activity can
    // have exactly the same lexical meaning. Test the independent Action
    // where it actually contributes another authored argument below.
    for (const sign of complete) {
      expect(sign.synsem.valence.instructionActions?.map(action => action.predicate.lemma)).toEqual(["shake"]);
      expect(sign.synsem.cont.eventSelections).toMatchObject([{ source: { start: 13, end: 23 },
        owner: { predicate: { lemma: "shake" } }, daughters: [{ relation: "before",
          nominal: { kind: "activity", argument: { role: "activity", conceptId: "use" } } }] }]);
    }
  } finally { chart.mockRestore(); }
});

it("keeps a nested support Action when its own selected Time distinguishes it from the bare Activity", () => {
  const source = "Shake bottle before use in the morning";
  const chart = vi.spyOn(chartParser, "parseHpsgChart");
  try {
    parseClauseSign(source);
    const limit = tokenize(source).length;
    const complete = chart.mock.results.flatMap(result => result.type === "return"
      ? result.value.signs.filter(sign => sign.span.start === 0 && sign.span.end === limit) : []);
    const events = complete.flatMap(sign => sign.synsem.cont.eventSelections ?? []);
    const activities = events.filter(event => event.owner?.predicate.lemma === "shake")
      .flatMap(event => event.daughters.filter(part => part.relation === "before").map(part => part.nominal));
    expect(activities.some(nominal => nominal.temporalActivity && nominal.argument?.conceptId === "use")).toBe(true);
    const nested = activities.find(nominal => nominal.actionSynsem?.head.schedule?.when?.[0] === "MORN")?.actionSynsem;
    expect(nested?.valence.instructionActions).toMatchObject([
      { predicate: { lemma: "use" }, args: [{ role: "time", normalized: "MORN" }] }
    ]);
    expect(nested?.cont.eventSelections?.[0].owner).toBe(nested!.valence.instructionActions![0]);
  } finally { chart.mockRestore(); }
});

it("retains governed morning and evening Time in every complete administration reading", () => {
  const source = "use in the morning in the evening";
  const chart = vi.spyOn(chartParser, "parseHpsgChart");
  try {
    parseClauseSign(source);
    const limit = tokenize(source).length;
    const complete = chart.mock.results.flatMap(result => result.type === "return"
      ? result.value.signs.filter(sign => sign.span.start === 0 && sign.span.end === limit) : []);
    const administrations = complete.filter(sign => sign.synsem.head.schedule);
    expect(administrations.length).toBeGreaterThan(0);
    expect(complete.some(sign => !sign.synsem.head.schedule &&
      sign.synsem.valence.temporal?.eventAnchors?.some(anchor => anchor.selectedScope === "procedure"))).toBe(true);
    for (const sign of complete) {
      if (sign.synsem.head.schedule) continue;
      const { valence, cont } = sign.synsem;
      expect(valence.instructions).toHaveLength(1);
      const frame = valence.instructionActions![0], row = valence.instructions![0];
      expect(frame.args.map(argument => argument.conceptId)).toEqual(["morning", "evening"]);
      expect(row.frames?.[0]).toBe(frame);
      const anchors = valence.temporal?.eventAnchors;
      expect(anchors?.map(anchor => [anchor.event, anchor.selectedScope, anchor.sourceRange, anchor.phraseRange])).toEqual([
        ["MORN", "procedure", { start: 7, end: 18 }, { start: 4, end: 18 }],
        ["EVE", "procedure", { start: 22, end: 33 }, { start: 19, end: 33 }]
      ]);
      expect(cont.eventSelections).toHaveLength(2);
      for (let i = 0; i < anchors!.length; i++) {
        const selection = cont.eventSelections![i];
        expect(anchors![i].owner).toBe(frame);
        expect(anchors![i].lexicalArgument).toBe(frame.args[i]);
        expect(selection.owner).toBe(frame);
        expect(selection.arguments?.[0]).toBe(frame.args[i]);
        expect(selection.instruction).toBe(row);
      }
    }
    for (const sign of administrations) {
      expect(sign.synsem.head.schedule?.when).toEqual(["MORN", "EVE"]);
      expect(sign.synsem.cont.eventSelections?.flatMap(selection =>
        selection.daughters.map(daughter => daughter.nominal.event?.timing))).toEqual(["MORN", "EVE"]);
      expect(sign.synsem.valence.temporal?.eventAnchors?.map(anchor => ({
        event: anchor.event, range: anchor.phraseRange ?? anchor.sourceRange
      }))).toEqual([
        { event: "MORN", range: { start: 4, end: 18 } },
        { event: "EVE", range: { start: 19, end: 33 } }
      ]);
    }
  } finally { chart.mockRestore(); }
});

it("retains the authored clock governor in every complete reading", () => {
  const source = "From day 4 1 drop OD at 08:00 daily for 5 days";
  const chart = vi.spyOn(chartParser, "parseHpsgChart");
  try {
    parseClauseSign(source);
    const limit = tokenize(source).length;
    const complete = chart.mock.results.flatMap(result => result.type === "return"
      ? result.value.signs.filter(sign => sign.span.start === 0 && sign.span.end === limit) : []);
    expect(complete.length).toBeGreaterThan(0);
    // OD retains both actual lexical readings. Each must still account for AT.
    expect(complete.some(sign => sign.synsem.valence.site?.text === "right eye")).toBe(true);
    expect(complete.some(sign => sign.synsem.head.schedule?.timingCode === "QD" &&
      !sign.synsem.valence.site)).toBe(true);
    for (const sign of complete) {
      expect(sign.synsem.valence.temporal?.clocks?.[0]).toMatchObject({
        values: ["08:00:00"], sourceRange: { start: 21, end: 29 },
        arguments: [expect.objectContaining({ relation: "on" })]
      });
    }
  } finally { chart.mockRestore(); }
});

it.each([
  ["From day 4 1 drop OD at 08:00 daily for 5 days", "at 08:00", "08:00:00", "on"],
  ["Take 1 tablet @09:00", "@09:00", "09:00:00", undefined],
  ["Take 1 tablet 08:00", "08:00", "08:00:00", undefined]
] as const)("retains the authored clock daughter in %s", (source, authored, value, relation) => {
  const selected = parseClauseSign(source)!;
  const clock = selected.synsem.valence.temporal?.clocks?.[0];
  expect(clock?.values).toEqual([value]);
  const start = source.indexOf(authored);
  expect(clock?.sourceRange).toEqual({ start, end: start + authored.length });
  expect(clock?.arguments?.[0].relation).toBe(relation);
  expect(selected.synsem.head.schedule?.timeOfDay).toEqual([value]);
});

describe("formal HPSG typed feature structures", () => {
  it("uses a real subtype hierarchy for signs", () => {
    expect(HPSG_TYPE_SYSTEM.isSubtype("method-sign", "word-sign")).toBe(true);
    expect(HPSG_TYPE_SYSTEM.isSubtype("method-sign", "sign")).toBe(true);
    expect(HPSG_TYPE_SYSTEM.isSubtype("clause-sign", "phrase-sign")).toBe(true);
    expect(HPSG_TYPE_SYSTEM.isSubtype("conditional-sign", "word-sign")).toBe(true);
    expect(HPSG_TYPE_SYSTEM.isSubtype("adjustment-sign", "word-sign")).toBe(true);
    expect(HPSG_TYPE_SYSTEM.isSubtype("clause-sign", "word-sign")).toBe(false);
  });

  it("supports multiple inheritance and computes a compatible subtype", () => {
    const types = new HpsgTypeSystem([
      { name: "top" },
      { name: "left", parents: ["top"] },
      { name: "right", parents: ["top"] },
      { name: "both", parents: ["left", "right"] }
    ]);
    expect(types.isSubtype("both", "left")).toBe(true);
    expect(types.isSubtype("both", "right")).toBe(true);
    expect(types.mostSpecificCompatibleType("left", "right")).toBe("both");
  });

  it("enforces appropriateness constraints", () => {
    const malformed = featureNode("method-sign", {
      SYNSEM: featureNode("synsem", {
        HEAD: featureNode("head", { ILLEGAL: featureNode("method-feature") }),
        VALENCE: featureNode("valence"),
        CONT: featureNode("content")
      })
    });
    const issues = validateFeatureStructure(malformed, HPSG_TYPE_SYSTEM);
    expect(issues.some((issue) => issue.message.includes("not appropriate"))).toBe(true);
  });

  it("performs general feature unification and rejects atom conflicts", () => {
    const types = new HpsgTypeSystem([
      { name: "top" },
      { name: "atom", parents: ["top"] },
      { name: "string", parents: ["atom"] },
      { name: "record", parents: ["top"], features: { NAME: { valueType: "string" } } }
    ]);
    const left = featureNode("record", { NAME: featureAtom("alpha") });
    const same = featureNode("record", { NAME: featureAtom("alpha") });
    const different = featureNode("record", { NAME: featureAtom("beta") });
    expect(unifyFeatureStructures(left, same, types).value).toBeDefined();
    expect(unifyFeatureStructures(left, different, types).value).toBeUndefined();
  });

  it("preserves reentrancy when a shared feature value is unified", () => {
    const types = new HpsgTypeSystem([
      { name: "top" },
      { name: "thing", parents: ["top"] },
      {
        name: "pair",
        parents: ["top"],
        features: { LEFT: { valueType: "thing" }, RIGHT: { valueType: "thing" } }
      }
    ]);
    const shared = featureNode("thing");
    const left = featureNode("pair", { LEFT: shared, RIGHT: shared });
    const right = featureNode("pair");
    const unified = unifyFeatureStructures(left, right, types).value;
    expect(unified?.kind).toBe("node");
    if (!unified || unified.kind !== "node") return;
    expect(unified.features.LEFT).toBe(unified.features.RIGHT);
    expect(canonicalFeatureStructure(unified)).toMatchObject({ features: { RIGHT: { ref: 2 } } });
  });

  it("types headed phrase constructions with the expected inheritance", () => {
    expect(HPSG_TYPE_SYSTEM.isSubtype("head-complement-phrase", "headed-phrase")).toBe(true);
    expect(HPSG_TYPE_SYSTEM.isSubtype("head-adjunct-phrase", "phrase-sign")).toBe(true);
    expect(HPSG_TYPE_SYSTEM.isSubtype("administration-clause", "clause-sign")).toBe(true);
    expect(HPSG_TYPE_SYSTEM.isSubtype("administration-clause", "headed-phrase")).toBe(true);
  });

  it("rejects ambiguous headed schemas instead of returning a headed phrase without daughter identity", () => {
    const tokens = tokenize("take apply");
    const makeAmbiguous = (index: number) => lexicalSign({
      type: "method-sign",
      rule: "test.ambiguous-head",
      tokens: [tokens[index]],
      synsem: {
        head: {
          method: { verb: index === 0 ? "take" : "apply", text: index === 0 ? "Take" : "Apply" },
          dose: { value: 1, unit: "tab" }
        },
        valence: {},
        cont: { clauseKind: "administration" }
      }
    });
    const selected = selectHpsgConstruction(makeAmbiguous(0), makeAmbiguous(1));
    expect(selected).toBeUndefined();
  });

  it("stores formal head and non-head daughter identity on headed phrase AVMs", () => {
    const head = signFeatureStructure("method-sign", {
      head: { method: { verb: "apply" } },
      valence: {},
      cont: { clauseKind: "administration" }
    });
    const complement = signFeatureStructure("site-sign", {
      head: {},
      valence: { site: { text: "lesion" } },
      cont: { clauseKind: "administration" }
    });
    const mother = combineSignFeatureStructures(
      head,
      complement,
      "head-complement-phrase",
      "left"
    );
    expect(mother).toBeDefined();
    expect(mother?.features.HEAD_DTR).toBe(head);
    expect(mother?.features.NON_HEAD_DTR).toBe(complement);
    expect(mother?.features.LEFT_DTR).toBe(head);
    expect(mother?.features.RIGHT_DTR).toBe(complement);
    expect(mother ? validateFeatureStructure(mother, HPSG_TYPE_SYSTEM) : []).toEqual([]);
  });

  it("preserves each condition relation when the marker changes at the same position", () => {
    for (const [lead, relation] of [
      ["if nauseated", "if"], ["unless nauseated", "unless"], ["When nauseated or dizzy", "when"]
    ]) {
      const prefix = "Take 1 tablet daily; ";
      const context = clinicalRuleContext(prefix + lead + ", do not take unlisted adjunct or eat for 30 minutes");
      const index = context.tokens.findIndex(token => token.sourceStart === prefix.length);
      const readings = intrinsicConditionCandidatesAt(context, index)
        .filter(sign => sign.synsem.valence.instructionCondition?.sourceEnd === prefix.length + lead.length);
      expect(readings.length).toBeGreaterThan(0);
      for (const sign of readings) {
        expect(sign.synsem.valence.instructionCondition?.relation).toBe(relation);
        const path = "features.VALENCE.features.INSTRUCTION_CONDITION.features.RELATION.value";
        // The composed guard has a new graph. Check the actual lexical
        // SYNSEM as well, before a mother can supply its own graph.
        expect(sign.fs.features.SYNSEM).toHaveProperty(path, relation);
        const lexical = signFeatureStructure("conditional-sign", sign.synsem);
        expect(lexical.features.SYNSEM).toHaveProperty(path, relation);
        expect(lexical.features.SYNSEM).toBe(sign.fs.features.SYNSEM);
      }
    }
  });

  it("keeps each otherwise marker's formal condition at its own source occurrence", () => {
    const markers = [
      "Take 1 tablet BID only if BP above 160, otherwise hold",
      "Only if SBP > 100, take 2 tabs as directed, otherwise hold"
    ].map(input => {
      const context = clinicalRuleContext(input);
      const start = input.indexOf("otherwise");
      const index = context.tokens.findIndex(token => token.sourceStart === start);
      const marker = otherwiseConditionMarkerAt(context, index)!;
      expect(marker.synsem.valence.instructionCondition).toMatchObject({
        sourceStart: start, sourceEnd: start + "otherwise".length, alternative: true
      });
      expect(marker.fs.features.SYNSEM).toBe(synsemFeatureStructure(marker.synsem));
      expect(marker.fs).toBe(signFeatureStructure(marker.type, marker.synsem));
      expect(marker.fs).toMatchObject({ features: { SYNSEM: { features: { VALENCE: { features: {
        INSTRUCTION_CONDITION: { features: {
          SOURCE_START: { value: start }, SOURCE_END: { value: start + "otherwise".length }
        } }
      } } } } } });
      return marker;
    });
    expect(markers[0].fs).not.toBe(markers[1].fs);
  });

  it("materializes existing medication SYNSEM as an appropriate typed sign", () => {
    const fs = signFeatureStructure("method-sign", {
      head: { method: { verb: "apply" } },
      valence: {},
      cont: { clauseKind: "administration" }
    });
    expect(validateFeatureStructure(fs, HPSG_TYPE_SYSTEM)).toEqual([]);
    expect(fs.features.SYNSEM?.kind).toBe("node");
  });

  it("owns composed medication guards and lexical calendar exclusions in typed HPSG", () => {
    expect(HPSG_TYPE_SYSTEM.isSubtype("clinical-adjunct-sign", "word-sign")).toBe(true);

    const guard = firstLexicalMatch(
      conditionLexicalRule(),
      "take 1 tab BID only if BP > 160, otherwise hold"
    );
    expect(guard?.type).toBe("medication-guard-phrase");
    expect(guard?.fs.features.HEAD_DTR).toBeDefined();
    expect(guard?.evidence.some(item => item.rule === "hpsg.cx.guard.head-predicate")).toBe(true);
    expect(guard?.synsem.cont.clinicalAdjunct).toBeUndefined();
    expect(guard?.synsem.valence.instructionCondition?.clinicalCondition).toMatchObject({
      kind: "measurement",
      name: "bp",
      operation: "gt",
      value: 160
    });
    const closed = parseClauseSign("take 1 tab BID only if BP > 160");
    expect(closed?.synsem.valence.instructionCondition).toBeUndefined();
    expect(closed?.synsem.cont.clinicalAdjunct?.condition).toMatchObject({
      kind: "measurement", name: "bp", operation: "gt", value: 160
    });
    expect(closed ? validateFeatureStructure(closed.fs, HPSG_TYPE_SYSTEM) : ["missing closed mother"]).toEqual([]);
    expect(guard ? validateFeatureStructure(guard.fs, HPSG_TYPE_SYSTEM) : []).toEqual([]);
    const diagnosticTypes = (node: unknown): string[] => {
      if (!node || typeof node !== "object") return [];
      const record = node as Record<string, unknown>;
      return [...(typeof record.type === "string" ? [record.type] : []),
        ...Object.values(record).flatMap(diagnosticTypes)];
    };
    expect(diagnosticTypes(guard && canonicalFeatureStructure(guard.fs)))
      .toContain("instruction-condition-daughter-feature");
    expect(diagnosticTypes(closed && canonicalFeatureStructure(closed.fs)))
      .toContain("clinical-adjunct-feature");

    const exclusion = firstLexicalMatch(
      calendarExclusionLexicalRule(),
      "take 1 tab daily except Sundays"
    );
    expect(exclusion?.type).toBe("clinical-adjunct-sign");
    expect(exclusion?.synsem.cont.clinicalAdjunct?.excludedWeekdays).toEqual(["sun"]);
    expect(exclusion ? validateFeatureStructure(exclusion.fs, HPSG_TYPE_SYSTEM) : []).toEqual([]);
  });
});


/** Exercise diagnostic changes on actual selected daughters before public lowering. */
function parseWithSelectedDaughterDiagnostics(
  input: string, annotate: (state: ParserState, index: number) => void
) {
  const project = nativeParser.projectSelectedClauseSign;
  const states: ParserState[] = [];
  const projection = vi.spyOn(nativeParser, "projectSelectedClauseSign").mockImplementation((...args) => {
    const state = project(...args);
    annotate(state, states.length);
    states.push(state);
    return state;
  });
  try {
    return { parsed: parsePublicSig(input), states };
  } finally {
    projection.mockRestore();
  }
}

function expectCoordinatedEyeDoses(parsed: ReturnType<typeof parsePublicSig>) {
  expect(parsed.items).toHaveLength(2);
  const clauses = parsed.items.map(item => item.meta.canonical.clauses[0]);
  expect(clauses.map(clause => clause.dose?.value)).toEqual([1, 2]);
  expect(clauses.map(clause => clause.site?.text)).toEqual(["left eye", "right eye"]);
  for (const clause of clauses)
    expect(clause.schedule).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
  const administrations = parsed.meta.canonical.course!.stages.flatMap(stage => stage.administrations);
  expect(administrations).toHaveLength(2);
  expect(administrations.map(administration => administration.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
  expect(administrations.map(administration => administration.target?.text)).toEqual(["left eye", "right eye"]);
  for (const administration of administrations)
    expect(administration.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
  return { clauses, administrations };
}

describe("typed lexical provenance independent of production names", () => {
  it("records lexical categories from typed signs, not diagnostic labels", () => {
    const tokens = tokenize("1");
    const dose = lexicalSign({
      type: "dose-sign", rule: "an.unrelated.diagnostic.label", tokens,
      synsem: { head: { dose: { value: 1, unit: "tab" } }, valence: {}, cont: {} }
    });
    expect(dose.evidence[0].lexicalCategory).toBe("dose");
    expect(dose.evidence[0].rule).toBe("an.unrelated.diagnostic.label");
  });

  it("does not claim undefined optional schedule fields as contributed meaning", () => {
    const sign = lexicalSign({
      type: "schedule-sign", rule: "custom.schedule.alias", tokens: tokenize("BID"),
      synsem: {
        head: { schedule: {
          frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day, timingCode: undefined,
          boundsStart: undefined
        } }, valence: {}, cont: {}
      }
    });
    expect(sign.evidence[0].scheduleFields).toEqual(["frequency", "period", "periodUnit"]);
  });

  it.each([
    ["instill 1 drop in left eye and 2 drops in right eye twice daily", false],
    ["instill 1 drop in left eye and 2 drops in right eye twice daily as needed", true]
  ])("preserves coordination after every diagnostic production label is renamed: %s", (input, prn) => {
    const { parsed, states } = parseWithSelectedDaughterDiagnostics(input, state => {
      for (const clause of state.clauses) {
        for (const evidence of clause.evidence) evidence.rule = "renamed-diagnostic-label";
        for (const evidence of clause.schedule?.evidence ?? []) evidence.rule = "renamed-schedule-label";
        for (const evidence of clause.prn?.evidence ?? []) evidence.rule = "renamed-prn-label";
      }
    });
    expect(states).toHaveLength(2);
    const { clauses, administrations } = expectCoordinatedEyeDoses(parsed);
    if (prn) {
      expect(clauses.every(clause => clause.prn?.enabled)).toBe(true);
      expect(administrations.every(administration => administration.asNeeded)).toBe(true);
    }
  });
});


describe("typed coordination ignores diagnostic prose", () => {
  it.each(["Unresolved schedule", "incompatible timing", "timing conflict", "some localized warning"])(
    "retains a licensed shared cadence regardless of warning wording: %s", warning => {
      const input = "instill 1 drop in left eye and 2 drops in right eye twice daily";
      const { parsed, states } = parseWithSelectedDaughterDiagnostics(input, (state, index) => {
        if (index === 1) state.warnings.push(warning);
      });
      expect(states).toHaveLength(2);
      expectCoordinatedEyeDoses(parsed);
      expect(states[1].warnings).toContain(warning);
      expect(parsed.warnings).toContain(warning);
    }
  );
});


describe("HPSG structural equality hygiene", () => {
  it("keeps a fractional alternative live when the highest forest edge rejects", () => {
    const tokens = tokenize("1 tab");
    const complete = () => {
      const result = emptySynsem();
      result.cont.utterance = {
        members: [{ synsem: emptySynsem(), sourceRange: { start: 0, end: 5 }, phase: 0 }], links: []
      };
      return result;
    };
    const make = (type: "method-sign" | "dose-sign", index: number, score: number) =>
      lexicalSign({ type, tokens: [tokens[index]], score, rule: "test.part", synsem: emptySynsem() });
    const high = make("method-sign", 0, 9), low = make("dose-sign", 0, 8.75);
    const right = make("method-sign", 1, 1);
    const incumbent = lexicalSign({
      type: "method-sign", tokens, score: 9.5, rule: "test.whole", synsem: complete()
    });
    const synsem = complete();
    const fs = combineSignFeatureStructures(low.fs, right.fs, "head-adjunct-phrase", "left", synsem);
    if (!fs) throw new Error("Expected the lower-scoring daughters to unify");
    const winner = {
      type: "head-adjunct-phrase" as const, span: { start: 0, end: 2 }, synsem, fs, tokens,
      score: low.score + right.score, consumedTokenIndices: [0, 1], evidence: low.evidence.concat(right.evidence)
    };
    const result = parseHpsgChart({ tokens }, {
      lexicalRules: [
        { id: "test.head", type: "method-sign", match: (_, start) => start ? [right] : [high, incumbent] },
        { id: "test.amount", type: "dose-sign", match: (_, start) => start ? [] : [low] }
      ],
      phraseRules: [{
        admission: "exhaustive" as const,
        id: "test.root",
        restricted: {
          ranking: {
            memberFeatures: () => 0, memberCount: () => 1, ownedSourceBound: () => 0,
            scoreIncrement: 0, evidenceIncrement: 0
          },
          classify: (_, sign, id) => sign === incumbent ? undefined : { key: String(id) },
          compose: () => ({ key: "root" })
        },
        combine: (_, l, r) => l === low && r === right ? winner : undefined
      }]
    });
    // The bound of 10 cannot exclude 9.75 in favor of the 9.5 incumbent.
    expect(result.best?.score).toBe(9.75);
    expect(result.best).toBe(winner);
    expect(result.signs).toContain(winner);
  });

  it("unifies equal structured atoms regardless of property order, without serialization", () => {
    const left = featureAtom({ code: "x", coding: { system: "urn:test", display: "Apply" } }, "json");
    const right = featureAtom({ coding: { display: "Apply", system: "urn:test" }, code: "x" }, "json");
    const stringify = vi.spyOn(JSON, "stringify").mockImplementation(() => { throw new Error("grammar must stay structured"); });
    let result: ReturnType<typeof unifyFeatureStructures>;
    try {
      result = unifyFeatureStructures(left, right, HPSG_TYPE_SYSTEM);
    } finally {
      stringify.mockRestore();
    }
    expect(result!.value).toBeDefined();
    expect(result!.issues).toEqual([]);
    expect(unifyFeatureStructures(left, featureAtom({ code: "different" }, "json"), HPSG_TYPE_SYSTEM).value)
      .toBeUndefined();
  });

  it("does not serialize ordinary typed clause parsing", () => {
    const stringify = vi.spyOn(JSON, "stringify").mockImplementation(() => { throw new Error("grammar must stay structured"); });
    let state: ReturnType<typeof parseClauseState>;
    try {
      state = parseClauseState("instill 1 drop OD QID");
    } finally {
      stringify.mockRestore();
    }
    expect(state!.primaryClause.dose?.value).toBe(1);
    expect(state!.primaryClause.schedule?.frequency).toBe(4);
  });

  it("visits each live chart pair once and adds neighbors discovered later", () => {
    const tokens = tokenize("1 tab daily");
    const makeSign = (rule: string, start: number, end: number, value: number, score = 1) =>
      lexicalSign({ type: "dose-sign", rule, tokens: tokens.slice(start, end), score,
        synsem: { head: { dose: { value, unit: "tab" } }, valence: {}, cont: {} } });
    const provisional = makeSign("test.provisional", 0, 2, 1);
    const first = makeSign("test.first", 0, 1, 1);
    const second = makeSign("test.second", 1, 2, 2);
    const third = makeSign("test.third", 2, 3, 3);
    const packed = makeSign("test.packed", 0, 2, 1, 4);
    const later = makeSign("test.later", 1, 3, 4);
    const complete = makeSign("test.complete", 0, 3, 5);
    const visited: string[] = [];
    const result = parseHpsgChart({ tokens }, {
      lexicalRules: [{ id: "test.words", type: "dose-sign", match: (_context, start) =>
        start === 0 ? [provisional, first] : start === 1 ? [second] : [third] }],
      phraseRules: [{ admission: "exhaustive" as const, id: "test.join", combine: (_context, left, right) => {
        visited.push(left.evidence[0].rule + "+" + right.evidence[0].rule);
        if (left === first && right === second) return packed;
        if (left === second && right === third) return later;
        if (left === first && right === later) return complete;
        return undefined;
      } }]
    });
    expect(visited).toEqual([
      "test.provisional+test.third",
      "test.first+test.second",
      "test.second+test.third",
      "test.packed+test.third",
      "test.first+test.later"
    ]);
    expect(result.signs[0]).toBe(packed);
    expect(result.signs).toContain(later);
    expect(result.best).toBe(complete);
  });

  it("exhausts the live agenda after many distinct lexical readings", () => {
    const tokens = tokenize("1 tab");
    const readings = Array.from({ length: 256 }, (_, index) =>
      lexicalSign({ type: "dose-sign", rule: "test.reading", tokens: tokens.slice(0, 1),
        synsem: { head: { dose: { value: index + 1, unit: "tab" } }, valence: {}, cont: {} } }));
    const last = readings[readings.length - 1];
    const unit = lexicalSign({ type: "connector-sign", rule: "test.unit", tokens: tokens.slice(1),
      synsem: { head: {}, valence: {}, cont: {} } });
    const complete = lexicalSign({ type: "dose-sign", rule: "test.complete", tokens,
      synsem: last.synsem });
    const visited: number[] = [];
    const result = parseHpsgChart({ tokens }, {
      lexicalRules: [{ id: "test.readings", type: "dose-sign", match: (_context, start) =>
        start === 0 ? readings : [unit] }],
      phraseRules: [{ admission: "exhaustive" as const, id: "test.selected-reading", combine: (_context, left, right) => {
        if (right !== unit) return undefined;
        visited.push(left.synsem.head.dose!.value!);
        return left === last ? complete : undefined;
      } }]
    });
    expect(visited).toEqual(readings.map(sign => sign.synsem.head.dose!.value));
    expect(result.signs).toContain(complete);
    expect(result.best).toBe(complete);
  });

  it("retains distinct meanings and incumbents until a preferred mother materializes", () => {
    const tokens = tokenize("1 tab");
    const makeSign = (rule: string, start: number, end: number, value: number, score = 1) =>
      lexicalSign({ type: "dose-sign", rule, tokens: tokens.slice(start, end), score,
        synsem: { head: { dose: { value, unit: "tab" } }, valence: {}, cont: {} } });
    const incumbents = Array.from({ length: 9 }, (_, index) =>
      makeSign("test.incumbent", 0, 2, index + 1));
    const first = makeSign("test.first", 0, 1, 20);
    const second = makeSign("test.second", 1, 2, 21);
    const proposals = [
      { value: 1, score: 0 },
      { value: 10, score: 1 },
      { value: 1, score: 20 },
      { value: 2, score: 30, failsMaterialization: true },
      { value: 2, score: 0 }
    ];
    const admitted: boolean[] = [];
    const materialized: number[] = [];
    const hash = vi.spyOn(structuredValues, "hashStructuredValue").mockReturnValue(7);
    let result: ReturnType<typeof parseHpsgChart>;
    try {
      result = parseHpsgChart({ tokens }, {
        lexicalRules: [{ id: "test.words", type: "dose-sign", match: (_context, start) =>
          start === 0 ? [...incumbents, first] : [second] }],
        phraseRules: proposals.map(proposal => ({ admission: "exhaustive" as const, id: "test.proposal", combine: (_context, left, right, acceptMother) => {
          if (left !== first || right !== second) return undefined;
          const synsem = proposal.value <= incumbents.length ? incumbents[proposal.value - 1].synsem
            : { ...incumbents[0].synsem, head: { dose: { value: proposal.value, unit: "tab" } } };
          // makeSign publishes a bare lexical dose with no additional traits.
          const accepted = acceptMother!("dose-sign", 0, 2, synsem, 2, proposal.score, 1, undefined, undefined, {});
          admitted.push(accepted);
          if (!accepted || proposal.failsMaterialization) return undefined;
          materialized.push(proposal.value);
          return makeSign("test.materialized", 0, 2, proposal.value, proposal.score);
        } }))
      });
    } finally {
      hash.mockRestore();
    }
    expect(admitted).toEqual([false, true, true, true, false]);
    expect(materialized).toEqual([10, 1]);
    const packed = result!.signs.filter(sign => sign.span.start === 0 && sign.span.end === 2);
    expect(packed).toHaveLength(10);
    expect(packed.find(sign => sign.synsem.head.dose?.value === 1)?.score).toBe(20);
    expect(packed).not.toContain(incumbents[0]);
    expect(packed).toContain(incumbents[1]);
    expect(packed.some(sign => sign.synsem.head.dose?.value === 10)).toBe(true);
  });

  it("ranks adjacent mothers by the exact consumed union when daughter evidence overlaps", () => {
    const context = clinicalRuleContext("1 tab daily");
    const left = lexicalSign({ type: "dose-sign", rule: "test.dose", tokens: context.tokens.slice(0, 2),
      consumedTokenIndices: [0, 1, 2],
      synsem: { head: { dose: { value: 1, unit: "tab" } }, valence: {}, cont: {} } });
    const right = lexicalSign({ type: "schedule-sign", rule: "test.daily", tokens: context.tokens.slice(2),
      synsem: { head: { schedule: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } }, valence: {}, cont: {} } });
    expect(left.span.end).toBe(right.span.start);
    const ordinary = combineSigns(left, right, context.deps, "test.join");
    expect(ordinary).toBeDefined();
    expect(ordinary!.consumedTokenIndices).toEqual([0, 1, 2]);
    const incumbent = { ...ordinary!, score: ordinary!.score + 1 };
    const offeredCounts: number[] = [];
    const result = parseHpsgChart(context, {
      lexicalRules: [{ id: "test.words", type: "dose-sign", match: (_context, start) =>
        start === 0 ? [incumbent, left] : start === 2 ? [right] : [] }],
      phraseRules: [{ admission: "exhaustive" as const, id: "test.join", combine: (ctx, first, second, acceptMother) => {
        if (first !== left || second !== right) return undefined;
        return combineSigns(first, second, ctx.deps, "test.join",
          (type, start, end, synsem, consumedCount, score, evidenceCount) => {
            offeredCounts.push(consumedCount);
            return acceptMother!(type, start, end, synsem, consumedCount, score, evidenceCount);
          });
      } }]
    });
    expect(offeredCounts).toEqual([3]);
    expect(result.signs).toContain(incumbent);
    expect(result.best).toBe(incumbent);
  });

  it("keeps distinct doses on a hash collision while packing equivalent derivations", () => {
    const tokens = tokenize("1 tab");
    const one = lexicalSign({ type: "dose-sign", rule: "test.dose.one", tokens,
      synsem: { head: { dose: { value: 1, unit: "tab" } }, valence: {}, cont: {} } });
    const alternatives = [2, 3, 4].map(value => lexicalSign({
      type: "dose-sign", rule: "test.dose.alternative", tokens,
      synsem: { head: { dose: { value, unit: "tab" } }, valence: {}, cont: {} }
    }));
    const equivalent = lexicalSign({ type: "dose-sign", rule: "test.dose.reordered", tokens, score: 10,
      synsem: { cont: {}, valence: {}, head: { dose: { unit: "tab", value: 1 } } } });
    const hash = vi.spyOn(structuredValues, "hashStructuredValue").mockReturnValue(7);
    let result: ReturnType<typeof parseHpsgChart>;
    try {
      result = parseHpsgChart({ tokens }, {
        lexicalRules: [{ id: "test.doses", type: "dose-sign", match: (_context, start) =>
          start === 0 ? [one, ...alternatives, equivalent] : [] }],
        phraseRules: []
      });
    } finally {
      hash.mockRestore();
    }
    expect(result!.signs).toEqual([equivalent, ...alternatives]);
    expect(result!.best).toBe(equivalent);
  });
});


describe("bounded medication lexical complement ownership", () => {
  it("returns no product sign at or beyond the source token boundary", () => {
    const context = clinicalRuleContext("take half tablet");
    const rule = productLexicalRule();
    expect(rule.match(context, context.limit)).toEqual([]);
    expect(rule.match(context, context.limit + 1)).toEqual([]);
  });

  it.each([
    "Take 1 tablet at 07:00, 11:00, 15:00 and 19:00; take an extra half tablet at bedtime if symptoms worsen.",
    "Take 1 tablet at 07:00, 11:00 and 15:00; take an extra tablet at bedtime if symptoms worsen.",
    "Take 1 tablet at 07:00 and 11:00; take half a tablet at bedtime if needed."
  ])("does not crash on ordinary Parkinsonian rescue-dose complements: %s", input => {
    const parsed = parseSig(input);
    expect(parsed.input).toBe(input);
    expect(parsed.fhirNext.renderedInstruction).toBe(input);
    expect(parsed.items.length).toBeGreaterThan(0);
  });
});


describe("HPSG medication guard semantic authority", () => {
  it("composes Boolean predicates and omitted measurement heads as typed daughters", () => {
    const source = "Take 1 tablet only if systolic BP > 100 mmHg and < 140 or heart rate < 60 bpm.";
    const guard = parseMedicationGuard(source)!;
    expect(guard.condition).toMatchObject({ kind: "any", conditions: [
      { kind: "all", conditions: [
        { kind: "measurement", name: "sbp", operation: "gt", value: 100, unit: "mmHg" },
        { kind: "measurement", name: "sbp", operation: "lt", value: 140, unit: "mmHg" }
      ] },
      { kind: "measurement", name: "heart rate", operation: "lt", value: 60, unit: "bpm" }
    ] });
    expect(guard.sign.type).toBe("medication-guard-phrase");
    expect(guard.sign.construction?.kind).toBe("head-marker");
    expect(guard.sign.fs.features.HEAD_DTR).toBeDefined();
    expect(guard.sign.fs.features.NON_HEAD_DTR).toBeDefined();
    expect(guard.sign.evidence.filter(item => item.rule === "hpsg.cx.guard.predicate-coordination")).toHaveLength(2);
    expect(guard.sign.evidence.some(item => item.rule === "hpsg.cx.guard.head-predicate")).toBe(true);
    expect(validateFeatureStructure(guard.sign.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
    const parsed = parsePublicSig(source);
    expect(parsed.meta.canonical.clauses[0].evidence.some(item =>
      item.rule === "hpsg.cx.guard.administration-scope")).toBe(true);
  });

  it("shares only the nearest explicit head and keeps UNLESS scope over the complete predicate", () => {
    const guard = parseMedicationGuard("Use 1 tablet unless SBP < 90 or pulse > 100 and < 120.")!;
    expect(guard.condition).toMatchObject({ kind: "not", condition: { kind: "any", conditions: [
      { kind: "measurement", name: "sbp", operation: "lt", value: 90 },
      { kind: "all", conditions: [
        { kind: "measurement", name: "pulse", operation: "gt", value: 100 },
        { kind: "measurement", name: "pulse", operation: "lt", value: 120 }
      ] }
    ] } });
    expect(parseMedicationGuard("Take 1 tablet if pain.")).toBeUndefined();
    expect(parsePublicSig("Take 1 tablet if pain.").fhir[0].asNeeded).toBe(true);
  });
});


describe("conditional predicate negation is a typed HPSG constituent", () => {
  it.each([
    ["Take 1 tablet only if not fasting.", "fasting"],
    ["Take 1 tablet only if no fever.", "fever"],
    ["รับประทาน 1 เม็ด เฉพาะเมื่อไม่มีไข้", "ไข้"]
  ])("preserves the negated state instead of inventing a positive state label: %s", (source, name) => {
    const guard = parseMedicationGuard(source)!;
    expect(guard.condition).toMatchObject({ kind: "not", condition: { kind: "state", name, expected: true } });
    expect(evaluateMedicationCondition(guard.condition, { [name]: true })).toBe(false);
    expect(evaluateMedicationCondition(guard.condition, { [name]: false })).toBe(true);
    expect(guard.sign.evidence.some(item => item.rule === "hpsg.cx.guard.negated-predicate")).toBe(true);
    expect(validateFeatureStructure(guard.sign.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
    const parsed = parsePublicSig(source);
    expect(getDosageCondition(toFhirR5Dosages(parsed.fhirNext)[0])).toEqual(guard.condition);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it("scopes a negator over its own predicate rather than the coordinated comparison", () => {
    const source = "Take 1 tablet only if not fasting and systolic BP > 100 mmHg.";
    const guard = parseMedicationGuard(source)!;
    expect(guard.condition).toMatchObject({ kind: "all", conditions: [
      { kind: "not", condition: { kind: "state", name: "fasting" } },
      { kind: "measurement", name: "sbp", operation: "gt", value: 100 }
    ] });
    expect(evaluateMedicationCondition(guard.condition, { fasting: false, "systolic bp": 110 })).toBe(true);
    expect(evaluateMedicationCondition(guard.condition, { fasting: true, "systolic bp": 110 })).toBe(false);
    expect(evaluateMedicationCondition(guard.condition, { fasting: false, "systolic bp": 90 })).toBe(false);
  });

  it("keeps lexical no-less-than comparisons intact", () => {
    const guard = parseMedicationGuard("Take 1 tablet only if SBP no less than 100 mmHg.")!;
    expect(guard.condition).toMatchObject({ kind: "measurement", name: "sbp", operation: "ge", value: 100 });
    expect(evaluateMedicationCondition(guard.condition, { sbp: 100 })).toBe(true);
    expect(evaluateMedicationCondition(guard.condition, { sbp: 99 })).toBe(false);
  });
});

describe("review691 repeated exception guards and Thai weekday exclusions", () => {
  it.each([
    { join: "and", kind: "all", measurements: { sbp: 90, hr: 70 }, allowed: false },
    { join: "or", kind: "any", measurements: { sbp: 90, hr: 70 }, allowed: true }
  ] as const)("scopes each explicitly repeated UNLESS before $join coordination", ({ join, kind, measurements, allowed }) => {
    const source = "Unless SBP < 100 " + join + " unless HR < 60, take 1 tablet";
    const guard = parseMedicationGuard(source)!;
    expect(guard.condition).toMatchObject({ kind, conditions: [
      { kind: "not", condition: { kind: "measurement", name: "sbp", operation: "lt", value: 100 } },
      { kind: "not", condition: { kind: "measurement", name: "hr", operation: "lt", value: 60 } }
    ] });
    expect(evaluateMedicationCondition(guard.condition, measurements)).toBe(allowed);
    expect(evaluateMedicationCondition(guard.condition, { sbp: 90, hr: 50 })).toBe(false);
    expect(evaluateMedicationCondition(guard.condition, { sbp: 110, hr: 70 })).toBe(true);
    expect(validateFeatureStructure(guard.sign.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      expect(course.stages[0].administrations[0].predicate).toEqual(guard.condition);
      expect(course.stages[0].administrations[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(course.instruction).toBe(source);
    }
    expect(parsed.meta.canonical.clauses[0].rawText).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it("keeps ordinary predicate coordination inside its single exception head", () => {
    const single = parseMedicationGuard("Unless SBP < 100 and HR < 60, take 1 tablet")!;
    expect(single.condition).toMatchObject({ kind: "not", condition: { kind: "all", conditions: [
      { kind: "measurement", name: "sbp" }, { kind: "measurement", name: "hr" }
    ] } });
    expect(evaluateMedicationCondition(single.condition, { sbp: 90, hr: 70 })).toBe(true);
    const repeated = parseMedicationGuard("Unless SBP < 100 and HR < 60 and unless pulse > 120, take 1 tablet")!;
    expect(repeated.condition).toMatchObject({ kind: "all", conditions: [
      { kind: "not", condition: { kind: "all", conditions: [
        { kind: "measurement", name: "sbp" }, { kind: "measurement", name: "hr" }
      ] } },
      { kind: "not", condition: { kind: "measurement", name: "pulse", operation: "gt", value: 120 } }
    ] });
    expect(evaluateMedicationCondition(repeated.condition, { sbp: 90, hr: 70, pulse: 130 })).toBe(false);
    expect(evaluateMedicationCondition(repeated.condition, { sbp: 90, hr: 70, pulse: 100 })).toBe(true);
    expect(validateFeatureStructure(repeated.sign.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
  });

  it.each([
    { source: "รับประทาน 1 เม็ด ทุกวัน เว้นวันจ. และ พ.", days: ["mon", "wed"] },
    { source: "รับประทาน 1 เม็ด ทุกวัน เว้นวันจันทร์ และ วันพุธ", days: ["mon", "wed"] },
    { source: "รับประทาน 1 เม็ด ทุกวัน เว้นวันพฤหัสบดี", days: ["thu"] }
  ])("retains the complete declarative exclusion without confusing Thursday: $source", ({ source, days }) => {
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
      expect(member.excludedWeekdays).toEqual(days);
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(calculateTotalUnits({ dosage: input, orderedAt: "2026-01-05T00:00:00Z",
        from: "2026-01-05T00:00:00Z", timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 7 - days.length, unit: "tab" });
      expect(course.instruction).toBe(source);
    }
    expect(parsed.meta.canonical.clauses[0].rawText).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });
});

it("assigns output occurrences without mutating its selected event daughter", () => {
  const source = "1 tab po PC PRN constipation, take with plenty of water, do not take when having fever";
  const whole = parseClauseState(source, { locale: "en" });
  // An utterance is projected member by member. Check the actual selected
  // daughter in its original coordinates, without another parse.
  const root = whole.selectedHpsgSign, members = selectedUtteranceClauseSigns(root);
  if (members) expect(members).toHaveLength(1);
  const selected = members ? members[0] : root;
  const state = members ? nativeParser.projectSelectedClauseSign(source, whole.tokens, members[0],
    { locale: "en" }, root!.synsem.cont.utterance!.members[0].sourceRange) : whole;
  expect(state.selectedEventConstituents).toBe(selected?.synsem.cont.eventSelections);
  const event = state.selectedEventConstituents?.find(value =>
    value.arguments?.some(argument => argument.conceptId === "plenty-of-water"));
  expect(event).toBeDefined();
  const selectedFrame = event!.instruction?.frames?.[0];
  expect(selectedFrame).toBeDefined();
  const before = JSON.stringify(state.selectedEventConstituents);
  const output = state.additionalInstructions.find(instruction =>
    instruction.frames?.some(frame => frame.args.some(argument => argument.conceptId === "plenty-of-water")));
  expect(output?.frames).toHaveLength(1);
  bindAuthoredInstructionOccurrences(state.primaryClause, 100);
  expect(output!.frames![0].authoredOccurrenceId).toBe("130:155:take");
  expect(selectedFrame!.authoredOccurrenceId).toBeUndefined();
  expect(JSON.stringify(state.selectedEventConstituents)).toBe(before);
});

it.each([
  { source: "Take 1 tablet daily", amounts: [1], total: 7 },
  { source: "Take 1 tablet in the morning and 2 tablets at bedtime for 7 days", amounts: [1, 2], total: 21 }
])("preserves native admission with an unused configured route for $source", ({ source, amounts, total }) => {
  const code = RouteCode["Intravenous route"];
  const routeMap = { "peripheral line": code };
  const expected = parsePublicSig(source);
  const parsed = parsePublicSig(source, { routeMap });
  expect(parsed).toEqual(expected);
  const forms = (p: typeof parsed) => [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]
    .map(value => JSON.parse(JSON.stringify(value)));
  const start = "2027-01-04T00:00:00Z";
  for (const input of forms(parsed)) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual(amounts);
    expect(rows.every(row => row.route?.coding?.[0]?.code === "26643006")).toBe(true);
    expect(calculateTotalUnits({ dosage: input, from: start, orderedAt: start, timeZone: "UTC",
      durationValue: 7, durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: total, unit: "tab" });
  }
  const configured = parsePublicSig("Inject 1 mL via peripheral line", { routeMap });
  for (const input of forms(configured)) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].route?.coding?.[0]?.code).toBe("47625008");
    expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "mL" });
  }
});

it("preserves utterance admission with an unused configured route", () => {
  const source = "Take half a tablet in the morning and one tablet at bedtime for 7 days, then one tablet in the morning and one tablet at bedtime for 7 days.";
  const original = chartParser.parseHpsgChart;
  let admissions = 0;
  // Preserve the native grammar, lexical closure and ranking arguments.
  // Substituting a custom production asks for the opaque grammar instead.
  const spy = vi.spyOn(chartParser, "parseHpsgChart").mockImplementation((context, grammar, options, closure, ranks) => {
    const rule = grammar.phraseRules.find(r => r.id === "hpsg.phrase.utterance")!;
    const combine = rule.combine;
    const watch = vi.spyOn(rule, "combine").mockImplementation((ctx, left, right, accept, deduction) => {
      if (!accept) return combine.call(rule, ctx, left, right, accept, deduction);
      const observe: typeof accept = (...args) => {
        const admitted = accept(...args);
        if (admitted && args[1] === 0 && args[2] === options?.limit) admissions++;
        return admitted;
      };
      return combine.call(rule, ctx, left, right, Object.assign(observe, accept), deduction);
    });
    try {
      return original(context, grammar, options, closure, ranks);
    } finally {
      watch.mockRestore();
    }
  });
  try {
    const expected = parsePublicSig(source);
    const native = admissions;
    admissions = 0;
    const parsed = parsePublicSig(source, { routeMap: { "peripheral line": RouteCode["Intravenous route"] } });
    expect(parsed.fhir).toEqual(expected.fhir);
    expect(parsed.meta.canonical.course).toEqual(expected.meta.canonical.course);
    expect(admissions).toBeGreaterThan(0);
    expect(admissions).toBe(native);
    expect(parsed).toEqual(expected);
  } finally {
    spy.mockRestore();
  }
});

it("does not reopen closed scope competition for unreachable registered productions", () => {
  const source = "Instill 1 drop in both eyes at 06:00 or instill 2 drops in both eyes at 08:00 " +
    "and instill 3 drops in both eyes at 10:00 or instill 4 drops in both eyes at 12:00; " +
    "if eye pain, omit the right eye at 08:00; if irritation, omit the right eye at 08:00.";
  const expected = parsePublicSig(source, { locale: "en" });
  expect(expected.warnings).toEqual([]);
  const original = chartParser.parseHpsgChart;
  const unused = "test.unreachable.scope.daughter" as HpsgType;
  HPSG_TYPE_SYSTEM.addType({ name: unused, parents: ["word-sign"] });
  const combine = vi.fn(() => undefined);
  const chart = vi.spyOn(chartParser, "parseHpsgChart").mockImplementation(
    (context, grammar, options, closure, ranks) => original(context, { ...grammar,
      phraseRules: [...grammar.phraseRules, { admission: "exhaustive" as const, id: "test.unreachable.scope.rule", left: unused, right: "word-sign", combine }]
    }, options, closure, ranks));
  try {
    expect(parsePublicSig(source, { locale: "en" })).toEqual(expected);
    expect(combine).not.toHaveBeenCalled();
  } finally {
    chart.mockRestore();
  }
});

it("still supplies adjacent native daughters to a reachable registered production", () => {
  const source = "Instill 1 drop in both eyes at 06:00 or instill 2 drops in both eyes at 08:00; " +
    "if eye pain, omit the right eye at 08:00.";
  const expected = parsePublicSig(source, { locale: "en" });
  const original = chartParser.parseHpsgChart;
  const operands = new Set<string>();
  const combine = vi.fn((_context: unknown, left: HpsgSign, right: HpsgSign) => {
    operands.add(left.tokens.map(token => token.lower).join(" ") + "|" + right.tokens.map(token => token.lower).join(" "));
    return undefined;
  });
  const chart = vi.spyOn(chartParser, "parseHpsgChart").mockImplementation(
    (context, grammar, options, closure, ranks) => original(context, { ...grammar,
      phraseRules: [...grammar.phraseRules, { admission: "exhaustive" as const, id: "test.reachable.scope.rule", left: "dose-sign", right: "site-sign", combine }]
    }, options, closure, ranks));
  try {
    expect(parsePublicSig(source, { locale: "en" })).toEqual(expected);
    expect(operands).toEqual(new Set(["1 drop|in both eyes", "2 drops|in both eyes"]));
  } finally {
    chart.mockRestore();
  }
});

it("lets a reachable coded-site production beat the built-in reading", () => {
  const input = "1 drop in right eye";
  const coding = { system: "urn:test:clinic-anatomy", code: "R", display: "Right eye" };
  expect(parsePublicSig(input).fhir[0].site?.coding?.[0].system).not.toBe(coding.system);
  const original = chartParser.parseHpsgChart;
  const chart = vi.spyOn(chartParser, "parseHpsgChart").mockImplementation(
    (context, grammar, options, closure, ranks) => original(context, { ...grammar,
      phraseRules: [...grammar.phraseRules, { admission: "exhaustive", id: "test.clinic-measured-site",
        left: "dose-sign", right: "site-sign", combine: (_ctx, dose, site) => {
          const target = site.synsem.valence.site;
          if (!target) return;
          const coded = lexicalSign({ type: site.type, tokens: site.tokens, score: site.score,
            siteTokenIndices: site.siteTokenIndices, rule: "test.clinic-target",
            synsem: { ...site.synsem, valence: { ...site.synsem.valence,
              site: { ...target, lookupRequest: undefined, coding } } } });
          const result = combineSigns(dose, coded, clinicalRuleContext(input).deps, "test.clinic-measured-site");
          return result && { ...result, score: result.score + 1 };
        } }]
    }, options, closure, ranks));
  try {
    const parsed = parsePublicSig(input);
    for (const form of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
      const fresh = importCanonicalCourse(JSON.parse(JSON.stringify(form)));
      expect(fresh.stages[0].administrations[0].target?.coding?.[0]).toMatchObject(coding);
    }
  } finally { chart.mockRestore(); }
});

it("keeps an authored successor cadence free of an earlier daily source", () => {
  const source = "1 drop OS at 12:00 daily for 7 days then 2 drops OS at 12:00 daily";
  const targetStart = source.indexOf("2 drops");
  const daily = { start: source.lastIndexOf("daily"), end: source.length };
  // Check the ordinary selected sign and every complete reading. The
  // production call can return just the winner for closed scalar courses.
  const selected = parseClauseSign(source)!.synsem.cont.utterance!;
  expect(selected.members).toHaveLength(2);
  const original = chartParser.parseHpsgChart;
  const chart = vi.spyOn(chartParser, "parseHpsgChart").mockImplementation(
    (context, grammar, options, closure, ranks) => {
      const exhaustive = { ...options, bestOnly: false };
      return original(context, grammar, exhaustive, closure, ranks);
    });
  try {
    parseClauseSign(source);
    const limit = tokenize(source).length;
    const complete = chart.mock.results.flatMap(result => result.type === "return"
      ? result.value.signs.filter(sign => sign.span.start === 0 && sign.span.end === limit)
        .flatMap(sign => {
          const value = sign.synsem.cont.utterance;
          return value && !value.pending && value.members.length === 2 ? [value] : [];
        }) : []);
    expect(complete.length).toBeGreaterThan(0);
    for (const value of [selected, ...complete]) {
      const target = value.members[1].synsem;
      expect(target.valence.temporal?.recurrenceRanges).toContainEqual(daily);
      expect(target.head.schedule).toMatchObject({ frequency: 1, period: 1, periodUnit: "d",
        timeOfDay: ["12:00:00"] });
      expect(target.head.schedule?.sourceRanges).toContainEqual(daily);
      expect(target.head.schedule?.sourceRanges?.filter(range => range.start < targetStart)).toEqual([]);
    }
  } finally { chart.mockRestore(); }
});

it("keeps NEXT onset and local OD readings free of preceding cadence sources", () => {
  const source = "2 drops OD at 20:00 daily for 3 days then 3 drops OD at 06:00 the next morning";
  const targetStart = source.indexOf("3 drops"), odStart = source.indexOf("OD", targetStart);
  // The selected chart need not enumerate the competing cadence reading.
  const selected = parseClauseSign(source)!.synsem.cont.utterance!.members;
  expect(selected).toHaveLength(2);
  expect(selected[1].synsem.head.route?.code).toBe("54485002");
  expect(selected[1].synsem.head.schedule?.count).toBe(1);
  const original = chartParser.parseHpsgChart;
  const chart = vi.spyOn(chartParser, "parseHpsgChart").mockImplementation(
    (context, grammar, options, closure, ranks) => {
      const exhaustive = { ...options, bestOnly: false };
      return original(context, grammar, exhaustive, closure, ranks);
    });
  try {
    parseClauseSign(source);
    const limit = tokenize(source).length;
    const targets = chart.mock.results.flatMap(result => result.type === "return"
      ? result.value.signs.filter(sign => sign.span.start === 0 && sign.span.end === limit)
        .flatMap(sign => {
          const value = sign.synsem.cont.utterance;
          return value && !value.pending && value.members.length === 2 ? [value.members[1].synsem] : [];
        }) : []);
    expect(targets.length).toBeGreaterThan(0);
    expect(targets.some(target => target.head.route?.code === "54485002")).toBe(true);
    expect(targets.some(target => target.valence.temporal?.recurrenceRanges?.some(range =>
      range.start === odStart && range.end === odStart + 2))).toBe(true);
    for (const target of targets) {
      expect(target.valence.temporal?.singleDayOnset).toBe(true);
      expect(target.head.schedule?.sourceRanges?.filter(range => range.start < targetStart)).toEqual([]);
      if (target.head.route?.code === "54485002") {
        expect(target.head.schedule?.count).toBe(1);
        expect(target.head.schedule?.frequency).toBeUndefined();
        expect(target.head.schedule?.period).toBeUndefined();
        expect(target.head.schedule?.timingCode).toBeUndefined();
      } else {
        expect(target.head.schedule).toMatchObject({ timingCode: "QD", frequency: 1, period: 1, periodUnit: "d" });
        expect(target.head.schedule?.count).toBeUndefined();
      }
    }
  } finally { chart.mockRestore(); }
});

it("shares one selected predicate across repeated eligibility checks", () => {
  const source = "Only if nausea, up to 2 doses, take 1 tablet";
  for (const code of ["finding-a", "finding-b"]) {
    const context = { ...clinicalRuleContext(source), options: { locale: "en",
      symptomMap: { nausea: { coding: { system: "urn:findings", code } } } } };
    const end = source.indexOf(",");
    const readings = intrinsicConditionCandidatesAt(context, 0).filter(sign =>
      sign.synsem.valence.instructionCondition?.sourceEnd === end);
    expect(readings.length).toBeGreaterThan(0);
    const predicates = new Set(readings.map(sign =>
      sign.synsem.valence.instructionCondition!.predicate));
    expect(predicates.size).toBe(1);
    expect(new Set(readings.map(sign => sign.evidence)).size).toBe(1);
    for (const sign of readings) {
      expect(sign.synsem.valence.instructionCondition).toMatchObject({
        relation: "if", restrictive: true, sourceStart: 0, sourceEnd: end,
        predicate: { text: "nausea", coding: { system: "urn:findings", code } }
      });
    }
  }
});
