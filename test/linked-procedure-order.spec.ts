import { describe, expect, it } from "vitest";
import { formatSig, parseSig } from "../src";

describe("procedure order across concurrent administrations", () => {
  it.each([
    ["Wash hands; rinse with clean water; use in the morning.",
      "Wash the hands. Rinse with clean water; Use the medication in the morning.",
      "ล้างบริเวณมือ. ล้างด้วยน้ำสะอาด; ใช้ยา ตอนเช้า."],
    ["ล้างมือ; ล้างด้วยน้ำสะอาด; รับประทาน 1 เม็ดตอนเช้า",
      "Wash the hand. Rinse with clean water; Take 1 tablet orally in the morning.",
      "ล้างบริเวณมือ. ล้างด้วยน้ำสะอาด; รับประทานครั้งละ 1 เม็ด ตอนเช้า."],
    ["Wash hands; rinse with warm water; instill 1 drop in each eye twice daily",
      "Wash the hands. Rinse with warm water; Instill 1 drop twice daily in each eye.",
      "ล้างบริเวณมือ. ล้างด้วยน้ำอุ่น; หยอดตาข้างละ 1 หยด วันละ 2 ครั้ง."],
    ["Wash hands; rinse with clean water; use at bedtime. May cause drowsiness.",
      "Wash the hands. Rinse with clean water; Use the medication at bedtime. May cause drowsiness.",
      "ล้างบริเวณมือ. ล้างด้วยน้ำสะอาด; ใช้ยา ก่อนนอน. อาจทำให้ง่วงซึม."],
    ["Take 1 tablet in the morning. Do not drive. Take 2 tablets in the evening.",
      "Take 1 tablet orally in the morning; Take 2 tablets orally in the evening. Do not drive.",
      "รับประทานครั้งละ 1 เม็ด ตอนเช้า; รับประทานครั้งละ 2 เม็ด ตอนเย็น. ห้ามขับรถ."]
  ])("keeps linked actions together and independent warnings separate in %s", (source, en, th) => {
    const locale = source.startsWith("ล้าง") ? "th" : "en";
    const parsed = parseSig(source, { locale });
    expect(parsed.longText).toBe(locale === "th" ? th : en);
    for (const value of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
      const input = JSON.parse(JSON.stringify(value));
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(en);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe(th);
    }
  });
});
