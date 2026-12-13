import { expect, it } from "vitest";
import { parseClauseSign } from "../src/parser";
import { selectedActionOrigin } from "../src/hpsg/action-binding";

it.each([
  ["Take 1 tablet now then ", "repeat after 6 hours", "if needed", ", ", 3],
  ["Take 1 tablet now then ", "repeat 1 tablet after 2 hours", "if headache persists", ", ", 2],
  ["1 tablet now then ", "repeat in 4 hours", "if needed", " ", 2]
] as const)("binds %s%s to %s independently of the final medication ceiling", (prefix, action, predicate, link, max) => {
  const limit = "up to " + max + " doses";
  const source = prefix + action + " " + predicate + link + limit;
  const { head, valence, cont } = parseClauseSign(source)!.synsem;
  const range = { start: source.indexOf(limit), end: source.length };
  expect(head.schedule?.countMax).toBe(max);
  expect(head.schedule?.sourceRanges).toContainEqual(range);
  expect(valence.temporal?.constraints).toMatchObject([
    { occurrenceScope: "medication", value: { countMax: max }, sourceRange: range }
  ]);
  const start = prefix.length, end = start + action.length;
  const frame = valence.instructionActions!.find(a => a.predicate.semanticClass === "repeat")!;
  expect(frame.span).toEqual({ start, end });
  expect(cont.scopedAdministrations).toHaveLength(1);
  const condition = cont.scopedAdministrations![0].condition;
  expect(condition).toMatchObject({ sourceStart: end + 1, sourceEnd: end + 1 + predicate.length,
    targetStart: start, targetEnd: end });
  expect(condition.frames.map(selectedActionOrigin)).toContain(selectedActionOrigin(frame));
});
