import { describe, expect, it } from "vitest";
import { parseSig } from "../src";

describe("a measured total of occurrences", () => {
  it.each([
    "Take 1 tablet daily for a total of 14 doses",
    "Take 1 tablet daily for total of 14 doses",
    "Take 1 tablet twice daily total of 14 doses"
  ])("is a course count, not an indication: %s", input => {
    const { fhir, meta } = parseSig(input).items[0];
    expect(fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(fhir.timing?.repeat?.count).toBe(14);
    expect(fhir.asNeededFor).toBeUndefined();
    expect(meta.leftoverText).toBeUndefined();
  });

  it("keeps the authored PRN reason beside the count", () => {
    const { fhir, meta } = parseSig("Take 1 tablet every 6 hours as needed for pain for a total of 14 doses").items[0];
    expect(fhir.timing?.repeat?.count).toBe(14);
    expect(fhir.asNeededFor?.map(reason => reason.text)).toEqual(["pain"]);
    expect(meta.leftoverText).toBeUndefined();
  });
});
