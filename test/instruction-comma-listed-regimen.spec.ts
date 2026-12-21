import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

const actions = (input: string) => {
  const result = parseSig(input);
  const items = result.items ?? [result];
  return {
    advice: JSON.stringify(items.map(item => [].concat(item.fhir as never).map((f: any) => f.additionalInstruction?.map((a: any) => a.text)))),
    leftover: items.map(item => item.meta.leftoverText ?? "").join(" ")
  };
};

describe("a comma-listed measured cadence after an instruction", () => {
  it.each([
    "1 tab bid, do not chew, 2 tab daily",
    "1 tab bid, do not chew, and 2 tab daily",
    "1 tab bid, do not chew, 2 tab at bedtime",
    "1 tab bid, do not drive, 2 tab in the morning",
    "1 tab bid, do not chew, 2 tab hs",
    "1 tab bid, do not chew, 2 tab after meals",
    "1 tab bid, do not chew, 2 tab prn pain",
    "1 tab bid, do not chew and 2 tab at bedtime daily",
    "1 tab bid, do not drive, or 2 tab daily",
    "1 tab bid, do not drive and 2 tab daily",
    "1 tab bid, do not drive, 2 tab daily",
    "1 tab bid, avoid alcohol, 2 tab daily",
    "1 เม็ด วันละ 2 ครั้ง ห้ามขับรถ, 2 เม็ด วันละครั้ง"
  ])("is not hidden inside the advice: %s", input => {
    const { advice, leftover } = actions(input);
    expect(advice).not.toMatch(/2 tab|2 เม็ด/);
    expect(leftover).toMatch(/2 (tab|เม็ด)/);
  });

  it("keeps two quantities of one limit in its instruction", () => {
    const { advice, leftover } = actions("1 tab bid, do not take 4 tab daily and 2 tab daily");
    expect(advice + leftover).toContain("2 tab daily");
  });

  it("keeps an unlisted measured object in its instruction", () => {
    const { advice, leftover } = actions("1 tab bid, do not crush 2 tabs");
    expect(advice).toContain("Do not crush 2 tabs");
    expect(leftover).toBe("");
  });
});
