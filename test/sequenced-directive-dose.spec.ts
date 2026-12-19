import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

describe("a written sequence word before a prohibition keeps the dose", () => {
  it.each([
    "Take 1 tablet then do not eat for 30 minutes",
    "Take 1 tablet then do not eat food",
    "Take 1 tablet then do not drive for 8 hours",
    "Take 1 tablet then do not eat",
    "Take 1 tablet, then do not eat for 30 minutes",
    "Take 1 tablet. Then do not eat for 30 minutes",
    "Take 1 tablet after that do not eat for 30 minutes",
    "กินยา 1 เม็ด แล้วห้ามกินอาหาร 30 นาที"
  ])("%s", (input) => {
    const result = parseSig(input);
    expect(result.items.map((item) => item.fhir.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([1]);
    expect(result.meta.leftoverText).toBeUndefined();
  });

  it("leaves the prohibition's clock off the dose", () => {
    const [item, ...rest] = parseSig("Take 1 tablet then do not eat at 8 pm").items;
    expect(rest).toEqual([]);
    expect(item.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(item.fhir.timing?.repeat?.timeOfDay).toBeUndefined();
  });
});
