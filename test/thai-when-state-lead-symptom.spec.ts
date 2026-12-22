import { describe, expect, it } from "vitest";
import { parseSig } from "../src";

describe("Thai เวลา before a stated symptom", () => {
  for (const [text, reason, phrase] of [
    ["กิน 1 เม็ด เวลามีอาการปวด", "pain", "มีอาการปวด"],
    ["กิน 1 เม็ด เวลามีอาการคัน", "itching", "มีอาการคัน"],
    ["กิน 1 เม็ด เวลามีไข้", "fever", "มีไข้"]
  ] as const) {
    it(`${text} is an as-needed reason`, () => {
      const item: any = parseSig(text).items[0];
      expect(item.longText).toBe(`Take 1 tablet orally as needed for ${reason}.`);
      expect(item.fhir.asNeededFor[0].text).toBe(phrase);
    });
  }
});
