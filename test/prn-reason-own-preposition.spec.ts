import { describe, expect, it } from "vitest";
import { parseSig } from "../src";

describe("PRN reason that carries its own preposition", () => {
  it.each(["Take 1 tablet when in pain", "Take 1 tablet if in pain"])("%s realizes as a state, not 'for in'", input => {
    const out = parseSig(input);
    expect(out.longText).toBe("Take 1 tablet orally as needed when in pain.");
    expect(parseSig(out.longText).longText).toBe(out.longText);
  });
  it("keeps the nominal form for plain reasons", () => {
    expect(parseSig("Take 1 tablet for pain").longText).toBe("Take 1 tablet orally as needed for pain.");
  });
  it.each([
    ["Take 1 tablet if it itches", "Take 1 tablet orally as needed when it itches."],
    ["Take 2 puffs when short of breath", "Take 2 puffs orally as needed when short of breath."],
  ])("realizes a clausal or adjectival reason %s as a state", (input, expected) => {
    expect(parseSig(input).longText).toBe(expected);
  });
});
