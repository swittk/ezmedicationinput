import { describe, expect, it } from "vitest";
import { parseSig } from "./helpers/r5-parser";

describe("an ordinal after 'every' counts the interval", () => {
  it.each([
    ["Take 1 tablet every 3rd day", "Take 1 tablet orally every 3 days.", 3, "d"],
    ["Take 1 tablet every third day", "Take 1 tablet orally every 3 days.", 3, "d"],
    ["Take 1 tablet every second day", "Take 1 tablet orally every other day.", 2, "d"],
    ["Take 1 tablet every 2nd week", "Take 1 tablet orally every 2 weeks.", 2, "wk"],
  ])("%s", (input, expected, period, unit) => {
    const out = parseSig(input) as any;
    expect(out.longText).toBe(expected);
    expect(out.fhir.timing.repeat).toMatchObject({ period, periodUnit: unit });
  });
});
