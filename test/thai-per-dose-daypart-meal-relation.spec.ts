import { describe, expect, it } from "vitest";
import { parseSig } from "../src";

const parsed = (text: string) => {
  const item = (parseSig(text) as any).items[0];
  return { when: item.fhir.timing.repeat.when, frequency: item.fhir.timing.repeat.frequency };
};

describe("Thai per-dose Amount before a daypart list and its meal relation", () => {
  it.each([
    ["กินครั้งละ 2 เม็ด เช้า เย็น ก่อนอาหาร", ["ACM", "ACV"], 2],
    ["ทานครั้งละ 1 เม็ด เช้า เย็น หลังอาหาร", ["PCM", "PCV"], 2],
    ["กินครั้งละ 1 เม็ด เช้า กลางวัน เย็น หลังอาหาร", ["PCM", "PCD", "PCV"], 3],
  ])("distributes the meal relation over %s", (text, when, frequency) => {
    expect(parsed(text)).toEqual({ when, frequency });
  });

  it("matches the unmarked Amount", () => {
    expect(parsed("กิน 2 เม็ด เช้า เย็น ก่อนอาหาร")).toEqual({ when: ["ACM", "ACV"], frequency: 2 });
  });
});
