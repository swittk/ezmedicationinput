import { describe, expect, it } from "vitest";
import { formatSig, nextDueDoses, parseSig } from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const views = (source: string): any[] => {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)];
};
const label = (input: any, locale: "en" | "th") => formatSig(input, "long", { locale, realizationMode: "normalized" });
const expectLabels = (source: string, en: string, th: string) => {
  for (const input of views(source)) {
    expect(label(input, "en")).toBe(en);
    expect(label(input, "th")).toBe(th);
  }
};

describe("a dose's reason is not its object", () => {
  it.each([
    ["Take 1 tablet for pain", "Take 1 tablet orally as needed for pain.", "รับประทานครั้งละ 1 เม็ด ใช้เมื่อปวด."],
    ["Take 1 tablet only for pain", "Take 1 tablet orally as needed for pain.", "รับประทานครั้งละ 1 เม็ด ใช้เมื่อปวด."],
    ["Take 1 tablet for fever", "Take 1 tablet orally as needed for fever.", "รับประทานครั้งละ 1 เม็ด ใช้เมื่อมีไข้."],
    ["Inject 5 mg for nausea", "Inject 5 mg as needed for nausea.", "ฉีดครั้งละ 5 มิลลิกรัม ใช้เมื่อคลื่นไส้."],
    ["กิน 1 เม็ด เวลาปวด", "Take 1 tablet orally as needed for pain.", "รับประทานครั้งละ 1 เม็ด ใช้เมื่อปวด."],
    ["กิน 1 เม็ด เฉพาะเวลาปวดเท่านั้น", "Take 1 tablet orally as needed for pain.", "รับประทานครั้งละ 1 เม็ด ใช้เมื่อปวด."],
    ["กิน 1 เม็ด ตอนปวดหัว", "Take 1 tablet orally as needed for headache.", "รับประทานครั้งละ 1 เม็ด ใช้เมื่อปวดหัว."],
    ["กิน 1 เม็ด เมื่อมีอาการ", "Take 1 tablet orally as needed for symptoms.", "รับประทานครั้งละ 1 เม็ด ใช้เมื่อมีอาการ."]
  ])("%s", expectLabels);

  it.each(["กิน 1 เม็ด เวลาเช้า", "กิน 1 เม็ด ตอนเช้า"])("keeps the time in %s", source => {
    for (const input of views(source)) expect(label(input, "en")).toBe("Take 1 tablet orally in the morning.");
  });
});

describe("only", () => {
  it.each([
    ["Take 1 tablet only when needed", "Take 1 tablet orally as needed.", "รับประทานครั้งละ 1 เม็ด ใช้เมื่อจำเป็น."],
    ["Take 1 tablet only as needed for pain", "Take 1 tablet orally as needed for pain.", "รับประทานครั้งละ 1 เม็ด ใช้เมื่อปวด."],
    ["Take 1 tablet PRN only", "Take 1 tablet orally as needed.", "รับประทานครั้งละ 1 เม็ด ใช้เมื่อจำเป็น."],
    ["กิน 1 เม็ด เฉพาะเมื่อจำเป็น", "Take 1 tablet orally as needed.", "รับประทานครั้งละ 1 เม็ด ใช้เมื่อจำเป็น."],
    ["Use at night only", "Use the medication at night.", "ใช้ยา ตอนกลางคืน."],
    ["Take 1 tablet twice daily for 5 days only", "Take 1 tablet orally twice daily for 5 days.",
      "รับประทานครั้งละ 1 เม็ด วันละ 2 ครั้ง เป็นเวลา 5 วัน."],
    ["ทาเฉพาะบริเวณที่เป็นเท่านั้น", "Apply the medication to the affected area only.", "ทาบริเวณที่มีอาการเท่านั้น."]
  ])("adds no separate fact to %s", expectLabels);

  it.each([
    ["Take 1 tablet daily. Stop only if rash", "Take 1 tablet orally once daily. Stop only if rash occurs.",
      "รับประทานครั้งละ 1 เม็ด วันละครั้ง. หยุดใช้เฉพาะเมื่อมีผื่น."],
    ["Take 1 tablet daily. Call doctor only if fever", "Take 1 tablet orally once daily. Call doctor only if fever occurs.",
      "รับประทานครั้งละ 1 เม็ด วันละครั้ง. โทรติดต่อแพทย์เฉพาะเมื่อมีไข้."],
    ["Take 1 tablet daily. Hold only if SBP < 90", "Take 1 tablet orally once daily unless SBP < 90.",
      "รับประทานครั้งละ 1 เม็ด วันละครั้ง เว้นแต่ SBP < 90."],
    ["Take 1 tablet daily; hold only if dizzy", "Take 1 tablet orally once daily unless you feel dizzy.",
      "รับประทานครั้งละ 1 เม็ด วันละครั้ง เว้นแต่เวียนศีรษะ."],
    ["กิน 1 เม็ด วันละครั้ง พักยาเฉพาะถ้าเวียนศีรษะ", "Take 1 tablet orally once daily unless you feel dizzy.",
      "รับประทานครั้งละ 1 เม็ด วันละครั้ง เว้นแต่เวียนศีรษะ."]
  ])("belongs to the condition after it: %s", expectLabels);
});

describe("a time the medicine is not taken", () => {
  it.each([
    ["Take 1 tablet in the morning, not at bedtime", "Take 1 tablet orally in the morning. Do not take at bedtime.",
      "รับประทานครั้งละ 1 เม็ด ตอนเช้า. ห้ามรับประทานก่อนนอน."],
    ["Take 1 tablet daily not with food", "Take 1 tablet orally once daily. Do not take with food.",
      "รับประทานครั้งละ 1 เม็ด วันละครั้ง. ห้ามรับประทานพร้อมอาหาร."],
    ["Take 1 tablet twice daily. Not at night", "Take 1 tablet orally twice daily. Do not take at night.",
      "รับประทานครั้งละ 1 เม็ด วันละ 2 ครั้ง. ห้ามรับประทานตอนกลางคืน."],
    ["Take 1 tablet daily, not on Monday", "Take 1 tablet orally daily except Monday.",
      "รับประทานครั้งละ 1 เม็ด วันละครั้ง ยกเว้นวันจันทร์."]
  ])("%s", expectLabels);

  it("adds no dose at that time", () => {
    const query = { from: "2026-03-02T00:00:00Z", limit: 2, timeZone: "UTC",
      eventClock: { MORN: "08:00", HS: "22:00" } } as any;
    for (const input of views("Take 1 tablet in the morning, not at bedtime"))
      expect(nextDueDoses(input, query).map(time => time.slice(0, 16))).toEqual(["2026-03-02T08:00", "2026-03-03T08:00"]);
  });

  it("translates the same advice from an imported order", () => {
    const row = (text: string) => ({ route: { text: "Oral" },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tablet" } }], additionalInstruction: [{ text }] }) as any;
    expect(formatSig(row("Do not take at bedtime"), "long", { locale: "th" })).toContain("ห้ามรับประทานก่อนนอน");
    expect(formatSig(row("Do not take before breakfast"), "long", { locale: "th" })).toContain("ห้ามรับประทานก่อนอาหารเช้า");
  });
});
