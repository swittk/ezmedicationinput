import { describe, expect, it } from "vitest";
import {
  formatSig, getAdviceLocaleAdapter, getInstructionActionLocaleAdapter, nextDueDoses,
  parseSig, registerAdviceLocaleAdapter, registerInstructionActionLocaleAdapter, toFhirR5Dosages
} from "../src";

function views(source: string, locale: "en" | "th") {
  const parsed = parseSig(source, { locale });
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir), toFhirR5Dosages(parsed.fhirNext)].map(view => JSON.parse(JSON.stringify(view)));
}

function labels(view: ReturnType<typeof views>[number]) {
  return ["en", "th"].map(locale => formatSig(view, "long", { locale, realizationMode: "normalized" }));
}

describe("Selected action wording with registered language capabilities", () => {
  it("keeps the rinse and its activity together when a continuation hook is registered", () => {
    const english = getInstructionActionLocaleAdapter("en");
    try {
      registerInstructionActionLocaleAdapter({ ...english,
        continuationText(text, understood) { return english.continuationText(text, understood); }
      });
      for (const view of views("Spray 2 puffs twice daily. After spraying, rinse mouth with water.", "en")) {
        expect(labels(view)).toEqual([
          "Spray 2 puffs via inhalation twice daily. Rinse mouth with water after spraying.",
          "พ่นครั้งละ 2 พัฟ วันละ 2 ครั้ง. บ้วนปากด้วยน้ำหลังพ่น."
        ]);
      }
    } finally { registerInstructionActionLocaleAdapter(english); }
  });

  it("translates the selected negative cadence in both directions under a site recognizer", () => {
    const thai = getAdviceLocaleAdapter("th");
    const start = "2027-01-04T08:00:00Z";
    try {
      registerAdviceLocaleAdapter({ ...thai, siteCoordination(text) { return thai.siteCoordination?.(text); } });
      for (const [source, locale] of [["Do not shake twice daily", "en"], ["ห้ามเขย่าวันละ 2 ครั้ง", "th"]] as const) {
        for (const view of views(source, locale)) {
          expect(labels(view)).toEqual(["Do not shake twice daily.", "ห้ามเขย่าวันละ 2 ครั้ง."]);
          expect(nextDueDoses(view, { from: start, orderedAt: start, timeZone: "UTC", limit: 2 })).toEqual([]);
        }
      }
    } finally { registerAdviceLocaleAdapter(thai); }
  });

  it("keeps a measured activity and a scheduled morning clock in their own positions", () => {
    const english = getInstructionActionLocaleAdapter("en");
    try {
      registerInstructionActionLocaleAdapter({ ...english,
        continuationText(text, understood) { return english.continuationText(text, understood); }
      });
      for (const view of views("Take 1 tablet 30 minutes before exercising", "en")) {
        expect(labels(view)).toEqual([
          "Take 1 tablet orally 30 minutes before exercise.",
          "รับประทานครั้งละ 1 เม็ด ก่อนออกกำลังกาย 30 นาที."
        ]);
      }
      for (const view of views("Take 1 tablet now, then have 2 tablets every morning at 08:00 for 3 days", "en")) {
        const [en, th] = labels(view);
        expect(en).toContain("2 tablets daily at 8:00 am for 3 days");
        expect(th).toContain("2 เม็ด ทุกวัน เวลา 08:00 เป็นเวลา 3 วัน");
      }
    } finally { registerInstructionActionLocaleAdapter(english); }
  });

  it("keeps the complete wording supplied for the selected rinse", () => {
    const english = getInstructionActionLocaleAdapter("en");
    try {
      registerInstructionActionLocaleAdapter({ ...english, render(key, input) {
        return english.render(key, input)?.replace("Rinse mouth", "Rinse the mouth");
      } });
      for (const view of views("Spray 2 puffs twice daily. After spraying, rinse mouth with water.", "en")) {
        expect(labels(view)).toEqual([
          "Spray 2 puffs via inhalation twice daily. Rinse the mouth with water after spraying.",
          "พ่นครั้งละ 2 พัฟ วันละ 2 ครั้ง. บ้วนปากด้วยน้ำหลังพ่น."
        ]);
      }
    } finally { registerInstructionActionLocaleAdapter(english); }
  });
});
