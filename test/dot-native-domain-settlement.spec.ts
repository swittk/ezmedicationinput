
import "../src/index";
import { expect, it } from "vitest";
import { clauseProjectionDependencies, tokenize } from "../src/parser";
import { parseHpsgClause } from "../src/hpsg/clause-parser";
import { eventContext } from "./helpers/event-chart";

it("does not invalidate native Work while reopening the same local scope", () => {
  const text = "Take 1 tablet once daily as needed at 08:00 OR 30 minutes before or 1 hour after dinner for 1 day";
  const context = eventContext(tokenize(text), undefined, { locale: "en" }, text);
  context.deps = clauseProjectionDependencies(context.state, context.options);
  let scopeChanges = 0, restorationPulses = 0;
  let cleared: unknown;
  context.writeLiveProperty = (_target, key, before, after) => {
    if (key !== "domains" || before === after) return;
    scopeChanges++;
    if (after === undefined) cleared = before;
    else {
      if (before === undefined && cleared === after) restorationPulses++;
      cleared = undefined;
    }
  };
  const selected = parseHpsgClause(context);
  expect(selected?.span).toEqual({ start: 0, end: context.limit });
  expect(selected?.synsem.cont.utterance?.members).toHaveLength(2);
  expect(scopeChanges).toBeGreaterThan(0);
  expect(restorationPulses).toBe(0);
});
