import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

describe("measure words before a course length", () => {
  it.each([
    ["for a total of 7 days", "d"],
    ["for total of 7 days", "d"],
    ["for a full 7 days", "d"],
    ["for a period of 7 days", "d"],
    ["for a total of 7 weeks", "wk"]
  ])("reads \"%s\" as the duration, not a reason", (phrase, code) => {
    const [item] = parseSig("Take 1 tablet daily " + phrase + ".").items;
    expect(item.fhir.timing?.repeat?.boundsDuration).toMatchObject({ value: 7, code });
    expect(item.fhir.asNeededFor).toBeUndefined();
    expect(item.fhir.asNeededBoolean).toBeUndefined();
    expect(item.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(item.meta.leftoverText).toBeUndefined();
  });

  it("does not turn a total dose count into the dose", () => {
    const [item] = parseSig("Take 1 tablet daily for a total of 14 doses.").items;
    expect(item.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
  });

  it.each(["for pain", "for a full stomach"])("keeps the reason %s", phrase => {
    const [item] = parseSig("Take 1 tablet daily " + phrase + ".").items;
    expect(item.fhir.asNeededFor?.[0]?.text).toBe(phrase.slice(4));
  });
});
