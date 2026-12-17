import { describe, expect, it } from "vitest";
import { parseSig } from "../src";

const rows = (input: string) => {
  const result = parseSig(input);
  expect(result.meta?.leftoverText).toBeUndefined();
  return result.items.map(item => [
    item.fhir.doseAndRate?.[0]?.doseQuantity?.value,
    item.fhir.timing?.repeat?.timeOfDay ?? item.fhir.timing?.repeat?.when
  ]);
};

describe("comma-separated timed dose lists closed by a period", () => {
  it.each([
    "take 1 tablet at 06:00, take 2 tablets at 07:00, take 1 tablet at 08:00.",
    "take 1 tablet at 06:00, take 2 tablets at 07:00, take 1 tablet at 08:00"
  ])("keeps three doses at their own clocks: %s", input => {
    expect(rows(input)).toEqual([[1, ["06:00:00"]], [2, ["07:00:00"]], [1, ["08:00:00"]]]);
  });

  it("keeps four doses at their own clocks", () => {
    expect(rows("take 1 tablet at 06:00, take 2 tablets at 07:00, take 1 tablet at 08:00, take 2 tablets at 09:00."))
      .toEqual([[1, ["06:00:00"]], [2, ["07:00:00"]], [1, ["08:00:00"]], [2, ["09:00:00"]]]);
  });

  it("keeps one shared amount over four listed dayparts", () => {
    expect(rows("Take 1 tablet in the morning, 1 tablet at noon, 1 tablet in the evening, 1 tablet at bedtime."))
      .toEqual([[1, ["MORN", "NOON", "EVE", "HS"]]]);
  });

  it.each([
    "take 1 tablet at 06:00, take 2 tablets at 07:00, and take 1 tablet at 08:00.",
    "กิน 1 เม็ด เวลา 06:00, กิน 2 เม็ด เวลา 07:00, และกิน 1 เม็ด เวลา 08:00."
  ])("keeps a final conjoined dose separate from the one before it: %s", input => {
    expect(rows(input)).toEqual([[1, ["06:00:00"]], [2, ["07:00:00"]], [1, ["08:00:00"]]]);
  });
});

describe("per-eye timed dose lists closed by a period", () => {
  it.each(["", "."])("keeps each eye with its own amount and clock %s", close => {
    const result = parseSig("Instill 1 drop in the left eye at 08:00, 2 drops in the right eye at 12:00, 1 drop in both eyes at 20:00" + close);
    expect(result.meta?.leftoverText).toBeUndefined();
    expect(result.items.map(item => [
      item.fhir.doseAndRate?.[0]?.doseQuantity?.value, item.fhir.timing?.repeat?.timeOfDay, item.fhir.site?.text
    ])).toEqual([[1, ["08:00:00"], "left eye"], [2, ["12:00:00"], "right eye"], [1, ["20:00:00"], "both eyes"]]);
  });
});
