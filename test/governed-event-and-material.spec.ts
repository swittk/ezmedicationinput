import { describe, expect, it } from "vitest";
import { formatSig, hasUntranslatedText, parseSig } from "../src/index";

const label = (input: Parameters<typeof formatSig>[0], locale: string) =>
  formatSig(input, "long", { locale, realizationMode: "normalized" });

describe("meal events named with a determiner", () => {
  it.each([
    ["with each meal", "C", "with meals", "พร้อมอาหาร"],
    ["with every meal", "C", "with meals", "พร้อมอาหาร"],
    ["with your meal", "C", "with meals", "พร้อมอาหาร"],
    ["before each meal", "AC", "before meals", "ก่อนอาหาร"],
    ["before every meal", "AC", "before meals", "ก่อนอาหาร"],
    ["after each meal", "PC", "after meals", "หลังอาหาร"],
    ["after all meals", "PC", "after meals", "หลังอาหาร"]
  ])("schedules the dose %s", (phrase, when, en, th) => {
    const parsed = parseSig("Take 1 tablet " + phrase);
    expect(parsed.fhir[0].timing?.repeat).toEqual({ when: [when] });
    for (const input of [parsed.fhir, parsed.fhirNext]) {
      expect(label(input, "en")).toBe(`Take 1 tablet orally ${en}.`);
      expect(label(input, "th")).toBe(`รับประทานครั้งละ 1 เม็ด ${th}.`);
      expect(hasUntranslatedText(input, "th")).toBe(false);
    }
  });

  it("keeps a measured offset and a daily count beside the meal", () => {
    expect(parseSig("Take 1 tablet 30 minutes before each meal").fhir[0].timing?.repeat)
      .toEqual({ when: ["AC"], offset: 30 });
    expect(parseSig("Take 1 tablet TID with each meal").fhir[0].timing?.repeat)
      .toMatchObject({ frequency: 3, period: 1, periodUnit: "d", when: ["C"] });
  });
});

describe("a material ends before the dosing schedule", () => {
  it.each([
    ["Rinse mouth with 15 mL warm water BID", { frequency: 2, period: 1, periodUnit: "d" },
      "Rinse mouth with 15 mL warm water twice daily.", "บ้วนปากด้วยน้ำอุ่น 15 มิลลิลิตร วันละ 2 ครั้ง."],
    ["Rinse mouth with 15 mL mouthwash twice daily", { frequency: 2, period: 1, periodUnit: "d" },
      "Rinse mouth with 15 mL mouthwash twice daily.", "บ้วนปากด้วยน้ำยาบ้วนปาก 15 มิลลิลิตร วันละ 2 ครั้ง."],
    ["Gargle with 15 mL water q6h", { period: 6, periodUnit: "h" },
      "Gargle with 15 mL water every 6 hours.", "กลั้วคอด้วยน้ำ 15 มิลลิลิตร ทุก 6 ชั่วโมง."],
    ["Gargle with warm water hs", { when: ["HS"] },
      "Gargle with warm water at bedtime.", "กลั้วคอด้วยน้ำอุ่น ก่อนนอน."],
    ["Gargle with 15 mL warm water pc", { when: ["PC"] },
      "Gargle with 15 mL warm water after meals.", "กลั้วคอด้วยน้ำอุ่น 15 มิลลิลิตร หลังอาหาร."]
  ])("%s", (source, repeat, en, th) => {
    const parsed = parseSig(source);
    expect(parsed.fhir[0].timing?.repeat).toEqual(repeat);
    for (const input of [parsed.fhir, parsed.fhirNext]) {
      expect(label(input, "en")).toBe(en);
      expect(label(input, "th")).toBe(th);
    }
  });
});

describe("liquid taken with the dose", () => {
  it("words the amount and the liquid in Thai and keeps an unknown liquid as written", () => {
    const warm = parseSig("Take 1 tablet with 120 mL of warm water BID").fhir;
    expect(label(warm, "en")).toBe("Take 1 tablet orally twice daily. Take with 120 mL of warm water.");
    expect(label(warm, "th")).toBe("รับประทานครั้งละ 1 เม็ด วันละ 2 ครั้ง. รับประทานพร้อมน้ำอุ่น 120 มิลลิลิตร.");
    expect(hasUntranslatedText(warm, "th")).toBe(false);
    const unknown = parseSig("Take 1 tablet with cool tamarind tea").fhir;
    expect(label(unknown, "th")).toContain("รับประทานพร้อม cool tamarind tea");
    expect(hasUntranslatedText(unknown, "th")).toBe(true);
  });
});
