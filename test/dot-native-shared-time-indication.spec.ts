
import "../src/index";
import { expect, it } from "vitest";
import { clauseProjectionDependencies, tokenize } from "../src/parser";
import { eventChart, eventContext } from "./helpers/event-chart";
import { connectorLexicalRule } from "../src/hpsg/rules/core-rules";
import { parseHpsgClause, UTTERANCE_RULE } from "../src/hpsg/clause-parser";

function actual<T>(value: T | null | undefined, name: string): T {
  if (value == null) throw new Error("Missing " + name);
  return value;
}

it.each([
  { prefix: "Take 1 tablet once daily as needed at 08:00", shared: true },
  { prefix: "Take 1 tablet once daily at 08:00 as needed", shared: false }
])("uses the position of the authored indication, not cadence, to share PRN ($shared)", ({prefix, shared}) => {
  function contextFor(text: string) {
    const ctx = eventContext(tokenize(text), undefined, { locale: "en" }, text);
    ctx.deps = clauseProjectionDependencies(ctx.state, ctx.options);
    return ctx;
  }
  const left = actual(parseHpsgClause(contextFor(prefix)), "actual bound clock");
  expect(left.synsem.head.dose?.value).toBe(1);
  expect(left.synsem.valence.prn?.enabled).toBe(true);
  const text = prefix + " or 30 minutes before or 1 hour after dinner";
  const context = contextFor(text), at = left.span.end;
  const marker = actual(connectorLexicalRule().match(context, at).find(s =>
    s.span.end === at + 1 && s.synsem.cont.coordinationMarker?.coordination === "disjunction"), "explicit alternative");
  const consumed = new Set<number>();
  for (let i = 0; i <= at; i++) consumed.add(i);
  const events = actual(eventChart(tokenize(text), consumed, { locale: "en" }, text).best, "actual Event alternatives");
  expect(events.span.start).toBe(at + 1);
  expect(events.synsem.head.schedule?.eventAlternatives).toHaveLength(2);
  const pending = actual(UTTERANCE_RULE.combine(context, marker, events), "pending registered alternative");
  const choice = actual(UTTERANCE_RULE.combine(context, left, pending)?.synsem.cont.utterance, "shared selected head");
  expect(choice.pending).toBeUndefined();
  expect(choice.members).toHaveLength(2);
  const [clock, meal] = choice.members;
  expect(clock.choice?.groupId).toBe(meal.choice?.groupId);
  expect(clock.synsem.valence.prn?.enabled).toBe(true);
  expect(Boolean(meal.synsem.valence.prn?.enabled)).toBe(shared);
  expect(meal.synsem.head.dose?.actionBinding?.argument).toBe(clock.synsem.head.dose?.actionBinding?.argument);
  expect(meal.synsem.head.schedule?.frequency).toBe(1);
  expect(meal.synsem.head.schedule?.eventAlternatives).toHaveLength(2);
});
