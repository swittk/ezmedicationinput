import "../src/index";
import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { eventContext } from "./helpers/event-chart";
import { methodLexicalRule, doseLexicalRule } from "../src/hpsg/rules/core-rules";
import { countFrequencyRule, cadenceFirstFrequencyRule, timeOfDayRule, countAndDurationRule } from "../src/hpsg/rules/timing-rules";
import { prnLexicalRule } from "../src/hpsg/rules/prn-rules";
import { prepareInstructionCandidates } from "../src/hpsg/procedural-context";
import { selectedActionOrigin } from "../src/hpsg/action-binding";
import { FhirPeriodUnit } from "../src/types";
import { lexicalSign, type HpsgSign, type HpsgSynsem } from "../src/hpsg/signature";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { JoinedCoverage, JoinedVector, nativeSourceIdentity } from "../src/hpsg/source-history";
import { nonlocalConditionTarget } from "../src/hpsg/condition-source";
import { canonicalFeatureStructure } from "../src/hpsg/type-system";
import { composeScalarUnificationConstraint, scalarUnificationConstraint } from "../src/hpsg/guarded-directive-domains";
import {
  combineSigns, composeNativeScalarSource, materializeNativeScalarSource, nativeScalarSource, unificationDaughterPorts,
  type HpsgUnificationContext, type NativeScalarSource, type NativeScalarUnificationSource
} from "../src/hpsg/unification";

const rule = "hpsg.phrase.unify-adjacent";
function native(sign: HpsgSign) {
  const producing = scalarUnificationConstraint(sign);
  expect(producing).toBeDefined();
  return nativeScalarSource(sign, producing!);
}

function operands(parts: Array<{ text: string; type: HpsgSign["type"]; synsem: HpsgSynsem }>) {
  const text = parts.map(part => part.text).join(" "), tokens = tokenize(text);
  const context: HpsgUnificationContext = nativeUnificationContext({
    normalizeSiteText: value => value,
    isCompatibleRouteRefinement: (current, next) => current === undefined || current === next,
    sourceTokens: tokens, sourceText: (start, end) => text.slice(start, end)
  });
  const signs: HpsgSign[] = [];
  let start = 0;
  for (const part of parts) {
    const end = start + part.text.length;
    signs.push(lexicalSign({ type: part.type, rule: "test.scalar-lexical", synsem: part.synsem,
      tokens: tokens.filter(token => start <= token.sourceStart && token.sourceEnd <= end) }));
    start = end + 1;
  }
  return { context, signs };
}

function join(left: NativeScalarSource, right: NativeScalarSource, context: HpsgUnificationContext) {
  const producing = composeScalarUnificationConstraint(left.producing, right.producing,
    left.firstToken.sourceStart, right.lastToken.sourceEnd);
  expect(producing).toBeDefined();
  const source = composeNativeScalarSource(producing!, left, right, left.conditionInput, right.conditionInput, context);
  expect(source).toBeDefined();
  return source!;
}

function unforced(source: NativeScalarUnificationSource) {
  expect(source.tokens).toBeInstanceOf(JoinedVector);
  expect(source.coverage).toBeInstanceOf(JoinedCoverage);
  if (source.tokens instanceof JoinedVector) expect(source.tokens.values).toBeUndefined();
  if (source.coverage instanceof JoinedCoverage) expect(source.coverage.values).toBeUndefined();
  expect(source.sign).toBeUndefined();
}

function parity(source: NativeScalarUnificationSource, ordinary: HpsgSign) {
  expect(nonlocalConditionTarget(source)).toBe(nonlocalConditionTarget(ordinary));
  expect(source.sign).toBeUndefined();
  const selected = materializeNativeScalarSource(source);
  expect(nativeSourceIdentity(selected)).toBe(source);
  expect(nativeSourceIdentity(source)).toBe(source);
  expect(selected.synsem).toEqual(ordinary.synsem);
  expect(scalarUnificationConstraint(selected)).toEqual(source.producing);
  // Compare the actual typed graph, including shared daughter edges, rather
  // than the private lazy observation cache on a SYNSEM node.
  expect(canonicalFeatureStructure(selected.fs)).toEqual(canonicalFeatureStructure(ordinary.fs));
  expect(selected.consumedTokenIndices).toEqual(ordinary.consumedTokenIndices);
  expect(selected.tokens).toEqual(ordinary.tokens);
  expect(selected.evidence).toEqual(ordinary.evidence);
  expect(selected.score).toBe(ordinary.score);
  expect(selected.construction).toEqual(ordinary.construction);
  expect(selected.siteTokenIndices).toEqual(ordinary.siteTokenIndices);
  expect(selected.warnings).toEqual(ordinary.warnings);
  expect(selected.selectedScheduleDaughters).toEqual(ordinary.selectedScheduleDaughters);
  expect(materializeNativeScalarSource(source)).toBe(selected);
  return selected;
}

it.each([
  ["1 tablet", "twice daily", "for 7 days"],
  ["1 เม็ด", "วันละ 2 ครั้ง", "นาน 7 วัน"]
])("retains the authored amount, cadence and course through native source joins: %s", (amount, cadence, course) => {
  const { context, signs } = operands([
    { text: amount, type: "dose-sign", synsem: { head: { dose: { value: 1, unit: "tab" } }, valence: {}, cont: {} } },
    { text: cadence, type: "schedule-sign", synsem: { head: { schedule: {
      frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day
    } }, valence: {}, cont: {} } },
    { text: course, type: "schedule-sign", synsem: { head: { schedule: {
      duration: 7, durationUnit: FhirPeriodUnit.Day
    } }, valence: {}, cont: {} } }
  ]);
  const leaves = signs.map(native);
  const first = join(leaves[0], leaves[1], context);
  const last = join(first, leaves[2], context);
  unforced(first); unforced(last);
  expect(last.semantic.head.dose).toMatchObject({ value: 1, unit: "tab" });
  expect(last.semantic.head.schedule).toMatchObject({
    frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day, duration: 7, durationUnit: FhirPeriodUnit.Day
  });
  const firstSign = combineSigns(signs[0], signs[1], context, rule)!;
  const ordinary = combineSigns(firstSign, signs[2], context, rule)!;
  expect(ordinary).toBeDefined();
  parity(last, ordinary);
  // Publishing the requested result must not publish an intermediate Sign.
  expect(first.sign).toBeUndefined();
  expect(leaves[0].semantic).toBe(signs[0].synsem);
  expect(leaves[0].fs).toBe(signs[0].fs);
});

it("preserves the exact clock and PRN while retaining an unmaterialized amount prefix", () => {
  const { context, signs } = operands([
    { text: "1 tablet", type: "dose-sign", synsem: { head: { dose: { value: 1, unit: "tab" } }, valence: {}, cont: {} } },
    { text: "at 08:00", type: "schedule-sign", synsem: { head: { schedule: { timeOfDay: ["08:00:00"] } }, valence: {}, cont: {} } },
    { text: "as needed", type: "prn-sign", synsem: { head: {}, valence: { prn: { enabled: true } }, cont: {} } }
  ]);
  const leaves = signs.map(native);
  const prefix = join(leaves[0], leaves[1], context);
  const source = join(prefix, leaves[2], context);
  unforced(prefix); unforced(source);
  expect(source.semantic.head.dose).toMatchObject({ value: 1, unit: "tab" });
  expect(source.semantic.head.schedule?.timeOfDay).toEqual(["08:00:00"]);
  expect(source.semantic.valence.prn?.enabled).toBe(true);
  const first = combineSigns(signs[0], signs[1], context, rule)!;
  parity(source, combineSigns(first, signs[2], context, rule)!);
  expect(prefix.sign).toBeUndefined();
});

it("keeps supported opaque plain metadata and source warnings on the selected native result", () => {
  const vendorQuantity = { display: "clinic scoop", calibration: { volume: 5, unit: "mL" } };
  const dose = { value: 1, unit: "scoop", vendorQuantity };
  const { context, signs } = operands([
    { text: "1 scoop", type: "dose-sign", synsem: { head: { dose }, valence: {}, cont: {} } },
    { text: "daily", type: "schedule-sign", synsem: { head: { schedule: {
      frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day
    } }, valence: {}, cont: {} } }
  ]);
  signs[0] = { ...signs[0], warnings: ["original-source-warning"], score: signs[0].score + 3 };
  const source = join(native(signs[0]), native(signs[1]), context);
  unforced(source);
  const selected = parity(source, combineSigns(signs[0], signs[1], context, rule)!);
  expect(selected.synsem.head.dose).toMatchObject({ value: 1, unit: "scoop", vendorQuantity });
  expect(selected.warnings).toEqual(["original-source-warning"]);
  expect(source.conditionInput.warnings).toBe(source.traits.warnings);
});


it.each([
  { language: "English", text: "Take 1 tablet twice daily as needed at 08:00 for 1 days",
    starts: [0, 1, 3, 5, 7, 9], cadence: countFrequencyRule, prn: true, duration: 1 },
  { language: "Thai", text: "กิน 1 เม็ด วันละ 2 ครั้ง เวลา 08:00 นาน 7 วัน",
    starts: [0, 1, 3, 6, 8], cadence: cadenceFirstFrequencyRule, prn: false, duration: 7 }
])("continues the registered $language administration through its actual adjuncts", ({ text, starts, cadence, prn, duration }) => {
  const context = eventContext(tokenize(text));
  context.deps = nativeUnificationContext({
    ...context.deps, sourceTokens: context.tokens, normalizeSiteText: value => value,
    isCompatibleRouteRefinement: (current, next) => current === undefined || current === next
  });
  prepareInstructionCandidates(context);
  const rules = [methodLexicalRule(), doseLexicalRule(), cadence()];
  if (prn) rules.push(prnLexicalRule());
  rules.push(timeOfDayRule(), countAndDurationRule());
  const signs: HpsgSign[] = [];
  for (let index = 0; index < rules.length; index++) signs.push(rules[index].match(context, starts[index])[0]);
  for (const sign of signs) expect(sign).toBeDefined();
  const action = signs[0].synsem.valence.instructionActions![0];
  let source: NativeScalarSource = native(signs[0]), ordinary = signs[0];
  expect(source.producing.pendingEnd).toBe(action.span.end);
  const sources: NativeScalarUnificationSource[] = [];
  for (let index = 1; index < signs.length; index++) {
    ordinary = combineSigns(ordinary, signs[index], context.deps, rule)!;
    expect(ordinary).toBeDefined();
    source = join(source, native(signs[index]), context.deps);
    sources.push(source);
    expect(source.semantic).toEqual(ordinary.synsem);
    expect(source.producing).toEqual(scalarUnificationConstraint(ordinary));
    expect(source.producing.pendingStart).toBeUndefined();
    expect(source.producing.pendingEnd).toBeUndefined();
    unforced(source);
  }
  expect(source.semantic.head.method).toMatchObject({ verb: "take", headClass: "administration" });
  expect(source.semantic.head.dose).toMatchObject({ value: 1, unit: "tab" });
  expect(source.semantic.head.schedule).toMatchObject({
    frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day,
    timeOfDay: ["08:00:00"], duration, durationUnit: FhirPeriodUnit.Day
  });
  if (prn) expect(source.semantic.valence.prn).toMatchObject({
    enabled: true, instructionArguments: [{ role: "manner", text: "as needed" }]
  });
  else expect(source.semantic.valence.prn).toBeUndefined();
  expect(source.semantic.valence.instructionActions).toHaveLength(1);
  expect(selectedActionOrigin(source.semantic.valence.instructionActions![0])).toBe(selectedActionOrigin(action));
  parity(source as NativeScalarUnificationSource, ordinary);
  for (let index = 0; index + 1 < sources.length; index++) expect(sources[index].sign).toBeUndefined();
});


it("reuses the coupled equation while retaining a replacement witness's amount, rank and proof", () => {
  const { context, signs } = operands([
    { text: "1 tablet", type: "dose-sign", synsem: { head: { dose: { value: 1, unit: "tab" } }, valence: {}, cont: {} } },
    { text: "daily", type: "schedule-sign", synsem: { head: { schedule: {
      frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day
    } }, valence: {}, cont: {} } }
  ]);
  const original = signs[0], actualDose = { ...original.synsem.head.dose! };
  const replacement = lexicalSign({ type: original.type, rule: "test.scalar.selected-proof",
    tokens: original.tokens, synsem: { ...original.synsem, head: { dose: actualDose } } });
  replacement.score = original.score + 5;
  const ports = unificationDaughterPorts(context, false, () => undefined);
  // The complete daughter port includes rank. Its existing meaning
  // projection identifies the shared coupled equation separately.
  expect(ports.meaning!(ports.left(replacement))).toBe(ports.meaning!(ports.left(original)));
  const prior = join(native(original), native(signs[1]), context);
  const current = join(native(replacement), native(signs[1]), context);
  expect(current.semantic.head.dose).toBe(actualDose);
  expect(current.score).toBe(replacement.score + signs[1].score + 1);
  const selected = parity(current, combineSigns(replacement, signs[1], context, rule)!);
  expect(selected.fs.features.LEFT_DTR).toBe(replacement.fs);
  expect(selected.evidence[0].rule).toBe("test.scalar.selected-proof");
  expect(prior.sign).toBeUndefined();
});
