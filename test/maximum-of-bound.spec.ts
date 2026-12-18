import { describe, expect, it } from "vitest";
import { parseSig } from "../src";

const first = (input: string) => parseSig(input).items[0];

describe("a stated maximum or minimum", () => {
  it.each([
    ["Take 1 tablet daily for a maximum of 7 days", "<="],
    ["Take 1 tablet daily for maximum of 7 days", "<="],
    ["Take 1 tablet daily for a minimum of 7 days", ">="]
  ])("bounds the course: %s", (input, comparator) => {
    const { fhir, meta } = first(input);
    expect(fhir.timing?.repeat?.boundsDuration).toMatchObject({ value: 7, code: "d", comparator });
    expect(fhir.asNeeded).toBeUndefined();
    expect(meta.leftoverText).toBeUndefined();
  });

  it("limits the number of doses without replacing the dose", () => {
    const { fhir, meta } = first("Take 1 tablet daily for a maximum of 14 doses");
    expect(fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(fhir.timing?.repeat?.countMax).toBe(14);
    expect(fhir.asNeededFor).toBeUndefined();
    expect(meta.leftoverText).toBeUndefined();
  });

  it("keeps a tablet total as unread source rather than a dose or a reason", () => {
    const { fhir, meta } = first("Take 1 tablet daily for a maximum of 14 tablets");
    expect(fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(fhir.asNeededFor).toBeUndefined();
    expect(meta.leftoverText).toContain("14 tablets");
  });
});
