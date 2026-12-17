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

describe("a sentence-final period after two separately stated cadence doses", () => {
  it.each([
    ["Take 2 tablets every morning and 1 tablet every evening.", [[2, ["MORN"]], [1, ["EVE"]]]],
    ["Take 1 tablet every morning and 1 tablet every evening.", [[1, ["MORN", "EVE"]]]]
  ])("keeps each dose on its own time: %s", (source, expected) => {
    const result = parseSig(source as string);
    expect(result.items.map(item => [item.fhir.doseAndRate?.[0]?.doseQuantity?.value,
      item.fhir.timing?.repeat?.when])).toEqual(expected);
    expect(result.meta.leftoverText ?? "").toBe("");
  });
});
