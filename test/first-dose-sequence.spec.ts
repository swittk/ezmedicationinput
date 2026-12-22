import { describe, expect, it } from "vitest";
import { parseSig } from "./helpers/r5-parser";

describe("an initial dose before a maintenance regimen", () => {
  it.each([
    "Take 2 tablets first dose then 1 tablet every 6 hours",
    "Take 2 tablets initially then 1 tablet every 6 hours",
    "Take 2 tablets as a loading dose then 1 tablet every 6 hours",
    "Take 2 tablets as an initial dose then 1 tablet every 6 hours"
  ])("sequences %s as one dose then the maintenance cadence", sig => {
    const result = parseSig(sig);
    expect(result.meta.leftoverText).toBeUndefined();
    expect(result.longText).toBe("Take 2 tablets orally once. Then take 1 tablet orally every 6 hours.");
  });
});
