
import "../src/index";
import { expect, it } from "vitest";
import { clauseProjectionDependencies, tokenize } from "../src/parser";
import { eventChart, eventContext } from "./helpers/event-chart";
import { prepareInstructionCandidates } from "../src/hpsg/procedural-context";
import { connectorLexicalRule } from "../src/hpsg/rules/core-rules";
import { timeOfDayRule } from "../src/hpsg/rules/timing-rules";
import { UNIFY_ADJACENT, UTTERANCE_RULE } from "../src/hpsg/clause-parser";
import type { HpsgSign } from "../src/hpsg/signature";

function actual<T>(value: T | undefined | null, label: string): T {
  if (value == null) throw new Error("Missing " + label);
  return value;
}

it.each(["and", "or"])("retains both registered Time sources around %s", word => {
  const text = "at 08:00 " + word + " 30 minutes before or 1 hour after dinner";
  const tokens = tokenize(text);
  const context = eventContext(tokens, undefined, { locale: "en" }, text);
  context.deps = clauseProjectionDependencies(context.state, context.options);
  prepareInstructionCandidates(context);
  const contextEvents = eventChart(tokens, new Set([0, 1, 2]), { locale: "en" }, text);
  const events = actual(contextEvents.best?.span.start === 3 && contextEvents.best?.span.end === tokens.length
    ? contextEvents.best : undefined, "registered complete Event selection");
  expect(events.synsem.head.schedule?.eventAlternatives).toHaveLength(2);
  const clock = actual(timeOfDayRule().match(context, 0).find(s =>
    s.span.end === 2 && s.synsem.head.schedule?.timeOfDay?.[0] === "08:00:00"), "Clock");
  const marker = actual(connectorLexicalRule().match(context, 2).find(s =>
    s.span.end === 3 && !s.synsem.cont.coordinationMarker?.implicit &&
    s.synsem.cont.coordinationMarker?.coordination === (word === "and" ? "conjunction" : "disjunction")), "explicit connector");
  expect(clock.span.end).toBe(marker.span.start);
  expect(marker.span.end).toBe(events.span.start);

  const current = actual(UTTERANCE_RULE.currentQuery!(context), "receiving query");
  const production = UNIFY_ADJACENT.restricted!;
  function observe(sign: HpsgSign) {
    return { state: actual(production.classify(context, sign, 0), "active state"),
      value: actual(current.native(sign), "receiver input") };
  }
  function join(left: ReturnType<typeof observe>, right: ReturnType<typeof observe>, start: number, split: number, end: number) {
    const state = actual(production.compose(context, left.state, right.state, start, split, end), "registered mother");
    const query = actual(current.compose(production, state, current.classify(left.value),
      current.classify(right.value), start, split, end), "native mother observation");
    const value = actual(current.transfer(production, state, left.value, right.value, start, split, end), "actual daughter transfer");
    expect(current.classify(value)?.key).toBe(query.key);
    return { state, value };
  }
  const a = observe(clock), b = observe(marker), c = observe(events);
  const marked = join(a, b, 0, 2, 3);
  const combined = join(marked, c, 0, 3, tokens.length);
  expect(combined.value.stage).toBe("scalar-source");
  if (combined.value.stage !== "scalar-source" || combined.value.receiving?.kind !== "scalar-modifier")
    throw new Error("Missing native Time modifier");
  const read = combined.value.receiving;
  expect(read.timeFrontier?.clock).toMatchObject({ start: 0, end: 8 });
  expect(read.timeFrontier?.eventChoice).toMatchObject({ start: tokens[3].sourceStart, end: tokens[tokens.length - 1].sourceEnd });
  expect(read.coordinationMarker?.coordination).toBe(word === "or" ? "disjunction" : undefined);
});
