import { describe, expect, it } from "vitest";
import { parseSig } from "../src";

describe("a sentence-final period after two coordinated event doses", () => {
  it.each([
    "Take 1 tablet before breakfast and 1 tablet after dinner",
    "Take 1 tablet before breakfast and 1 tablet after dinner."
  ])("keeps the shared dose on both events: %s", source => {
    const result = parseSig(source);
    expect(result.items).toHaveLength(1);
    expect(result.items[0].fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1 });
    expect(result.items[0].fhir.timing?.repeat?.when).toEqual(["ACM", "PCV"]);
    expect(result.meta.leftoverText ?? "").toBe("");
  });
});
