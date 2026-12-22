import { describe, expect, it } from "vitest";
import { parseSig } from "./helpers/r5-parser";

describe("alternate days is the every-other-day cadence", () => {
  it.each([
    ["Take 1 tablet alternate days", "Take 1 tablet orally every other day."],
    ["Take 1 tablet on alternate days", "Take 1 tablet orally every other day."],
    ["Take 1 tablet on alternate days for 2 weeks", "Take 1 tablet orally every other day for 2 weeks."],
    ["Take 1 tablet in the morning on alternate days", "Take 1 tablet orally every other morning."],
    ["Apply cream on alternate days to the face", "Apply cream on face every other day."],
  ])("%s", (input, expected) => {
    const out = parseSig(input) as any;
    expect(out.longText).toBe(expected);
    expect(out.fhir.timing.repeat).toMatchObject({ period: 2, periodUnit: "d" });
  });
});
