import { describe, expect, it } from "vitest";
import { parseSig } from "../src";

describe("a coordinated consumption predicate without its own Amount", () => {
  it.each([
    "Dissolve 1 sachet in water and drink twice daily",
    "Dissolve 1 sachet in water, then drink twice daily",
    "Dissolve 1 sachet in water and drink BID"
  ])("keeps one prepared dose and its cadence: %s", source => {
    const result = parseSig(source);
    expect(result.items).toHaveLength(1);
    expect(result.items[0].fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1 });
    expect(result.items[0].fhir.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(result.meta.leftoverText ?? "").toBe("");
  });

  it("does not turn a coordinated prohibition into consumption", () => {
    const result = parseSig("Dissolve 1 sachet in water and do not drink twice daily");
    expect(result.items[0].fhir.timing?.repeat?.frequency).toBeUndefined();
    expect(result.meta.leftoverText).toBe("and do not drink twice daily");
  });
});
