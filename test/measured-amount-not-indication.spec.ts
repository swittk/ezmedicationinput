import { describe, expect, it } from "vitest";
import { parseSig } from "../src";

describe("an amount after measure words", () => {
  it.each([
    "take 1 tablet daily for a total of 14 tablets",
    "take 1 tablet daily for a total of fourteen tablets",
    "take 1 tablet daily for a total of 14 capsules",
    "take 1 tablet daily for total 14 tablets",
    "1 tab po bid for a total of 20 mL"
  ])("is not an indication: %s", (sig) => {
    const [item, ...rest] = parseSig(sig).items;
    expect(rest).toHaveLength(0);
    expect(item.fhir.asNeeded).toBeUndefined();
    expect(item.fhir.asNeededFor).toBeUndefined();
    expect(item.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(item.meta.leftoverText).toMatch(/(?:\d+|fourteen) (tablets|capsules|mL)$/);
  });

  it("still reads a measured course length", () => {
    const repeat = parseSig("take 1 tablet daily for total 7 days").items[0].fhir.timing?.repeat;
    expect(repeat?.boundsDuration?.value).toBe(7);
  });

  it("keeps an indication that only starts with a measure word", () => {
    const item = parseSig("take 1 tablet for total body pain").items[0];
    expect(item.fhir.asNeededFor?.[0]?.text).toBe("total body pain");
  });
});
