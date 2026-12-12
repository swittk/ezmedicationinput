import { expect, it } from "vitest";
import { eventTimingExpressionAt, resolveEventTimingExpression } from "../src/event-timing-expression";
import { tokenize } from "../src/parser";
import { EventTiming } from "../src/types";

it("stops fixed meal expressions at consumed daughters and the requested interval", () => {
  const tokens = tokenize("the morning meal");
  expect(eventTimingExpressionAt(tokens, 0)).toEqual({ timing: EventTiming.Breakfast, length: 3 });
  expect(eventTimingExpressionAt(tokens, 0, undefined, 2)).toEqual({ timing: EventTiming.Morning, length: 2 });
  expect(eventTimingExpressionAt(tokens, 0, new Set([tokens[2].index]))).toEqual({ timing: EventTiming.Morning, length: 2 });
  expect(eventTimingExpressionAt(tokens, 0, new Set([tokens[1].index]))).toBeUndefined();
  expect(eventTimingExpressionAt(tokens, 0, undefined, 1)).toBeUndefined();
});

it("preserves the registered nominal ellipsis on the actual shared head only", () => {
  const event = resolveEventTimingExpression(["before", "the", "meal", "evening"], 1);
  expect(event).toMatchObject({ timing: EventTiming.Dinner, length: 3,
    nominalEllipsis: { [EventTiming.Morning]: EventTiming.Breakfast, [EventTiming.Evening]: EventTiming.Dinner } });
  expect(resolveEventTimingExpression(["evening", "meal"])?.nominalEllipsis).toBeUndefined();
  expect(resolveEventTimingExpression(["early", "morning"])).toEqual({ timing: EventTiming["Early Morning"], length: 2 });
});
