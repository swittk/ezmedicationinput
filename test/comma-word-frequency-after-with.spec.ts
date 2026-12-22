import { describe, expect, it } from "vitest";
import { parseSig } from "../src";

describe("word-number frequency after a free With accompaniment and a comma", () => {
  const cases: Array<[string, number]> = [
    ["Take 1 tablet with food, three times daily", 3],
    ["Take 1 tablet with meals, three times daily", 3],
    ["Take 1 tablet with food, four times daily", 4],
    ["Take 1 tablet with food, three times a day", 3],
    ["Take 1 tablet with a full glass of water, three times daily", 3],
    ["Take 1 tablet with food, 3 times daily", 3],
  ];
  for (const [text, frequency] of cases) it(text, () => {
    const item: any = parseSig(text).items[0];
    expect(item.fhir.timing.repeat.frequency).toBe(frequency);
    expect(item.longText).not.toMatch(/three times\.|four times\./);
  });
});
