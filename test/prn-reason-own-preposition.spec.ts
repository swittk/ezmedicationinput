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
});
