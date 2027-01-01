import { describe, expect, it } from "vitest";
import { formatSig, parseSig } from "../src/index";

const label = (source: string, locale: "en" | "th") => {
  const { fhir } = parseSig(source);
  return formatSig(JSON.parse(JSON.stringify(fhir)), "long", { locale, realizationMode: "normalized" });
};
const repeat = (source: string) => parseSig(source).fhir[0].timing?.repeat;

describe("Thai counts of daily doses", () => {
  it.each([
    ["รับประทานครั้งละ 1 เม็ด วันละ 3 เวลา หลังอาหาร", 3, ["PC"], "Take 1 tablet orally three times daily after meals."],
    ["รับประทานครั้งละ 1 เม็ด 3 เวลา หลังอาหาร", 3, ["PC"], "Take 1 tablet orally three times daily after meals."],
    ["กิน 1 เม็ด วันละ ๓ เวลา ก่อนอาหาร", 3, ["AC"], "Take 1 tablet orally three times daily before meals."],
    ["รับประทานหนึ่งเม็ด วันละสองเวลา", 2, undefined, "Take 1 tablet orally twice daily."],
    ["รับประทาน 1 เม็ด 4 เวลา หลังอาหารและก่อนนอน", 4, ["PC", "HS"], "Take 1 tablet orally four times daily after meals and at bedtime."],
    ["รับประทานครั้งละ 1 เม็ด หลังอาหาร 3 มื้อ", 3, ["PC"], "Take 1 tablet orally three times daily after meals."]
  ])("%s", (source, frequency, when, english) => {
    expect(repeat(source)).toMatchObject({ frequency, period: 1, periodUnit: "d" });
    expect(repeat(source)?.when).toEqual(when);
    expect(label(source, "en")).toBe(english);
  });

  it("keeps the dose when clocks follow the count", () => {
    const [dosage] = parseSig("รับประทาน 1 เม็ด 2 เวลา 08:00 และ 20:00").fhir;
    expect(dosage.doseAndRate?.[0].doseQuantity?.value).toBe(1);
    expect(dosage.timing?.repeat?.timeOfDay).toEqual(["08:00:00", "20:00:00"]);
  });

  it("keeps a single clock and a treatment length as they are", () => {
    expect(repeat("รับประทาน 1 เม็ด เวลา 08:00")?.timeOfDay).toEqual(["08:00:00"]);
    expect(repeat("รับประทาน 1 เม็ด เป็นเวลา 7 วัน")?.frequency).toBeUndefined();
  });
});

describe("Thai meal slots", () => {
  it.each([
    ["รับประทาน 1 เม็ด หลังอาหารมื้อเย็น", { when: ["PCV"] }],
    ["รับประทาน 1 เม็ด ก่อนอาหารมื้อเช้า", { when: ["ACM"] }],
    ["รับประทาน 1 เม็ด หลังอาหารมื้อกลางวัน", { when: ["PCD"] }],
    ["รับประทาน 1 เม็ด หลังมื้อเย็น", { when: ["PCV"] }],
    ["ฉีด 5 ยูนิต ก่อนมื้อเช้า 15 นาที", { when: ["ACM"], offset: 15 }],
    ["รับประทาน 1 เม็ด ก่อนอาหารมื้อเย็น 30 นาที", { when: ["ACV"], offset: 30 }],
    ["รับประทาน 1 เม็ด หลังอาหารค่ำ", { when: ["PCV"] }],
    ["รับประทาน 1 เม็ด หลังมื้ออาหาร", { when: ["PC"] }],
    ["รับประทาน 1 เม็ด หลังอาหารทุกมื้อ", { when: ["PC"] }],
    ["รับประทาน 1 เม็ด ทุกมื้อ", { when: ["C"] }],
    ["รับประทาน 1 เม็ด หลังอาหารมื้อเช้าและมื้อเย็น", { when: ["PCM", "PCV"] }],
    ["รับประทาน 1 เม็ด มื้อเช้าและมื้อเย็น", { when: ["MORN", "EVE"] }]
  ])("%s", (source, timing) => {
    expect(repeat(source)).toEqual(timing);
    expect(label(source, "en")).not.toMatch(/[ก-๙]/u);
  });

  it("does not read the time between meals as a meal", () => {
    expect(repeat("รับประทาน 1 เม็ด ระหว่างมื้ออาหาร")?.when).toBeUndefined();
    expect(label("รับประทาน 1 เม็ด ระหว่างมื้ออาหาร", "en")).toMatch(/between meals/iu);
  });

  it("still withholds a dose slot", () => {
    expect(label("งดยามื้อเย็น", "en")).toBe("Withhold the evening dose.");
    expect(label("งดอาหารมื้อเย็น", "en")).toBe("Avoid dinner.");
  });
});

describe("stopped and withheld medicine", () => {
  it.each([
    ["Stop aspirin 7 days before surgery", "Stop aspirin 7 days before surgery.", "หยุดใช้ aspirin 7 วันก่อนผ่าตัด."],
    ["Stop taking aspirin before the procedure", "Stop aspirin before the procedure.", "หยุดใช้ aspirin ก่อนทำหัตถการ."],
    ["Hold metformin 2 days before surgery", "Hold metformin 2 days before surgery.", "งด metformin 2 วันก่อนผ่าตัด."],
    ["Hold 2 days before surgery", "Hold 2 days before surgery.", "งดยา 2 วันก่อนผ่าตัด."],
    ["Hold 2 hours before breakfast", "Hold 2 hours before breakfast.", "งดยา 2 ชั่วโมงก่อนอาหารเช้า."],
    ["Stop drinking 2 hours before surgery", "Stop drinking 2 hours before surgery.", "หยุดการดื่ม 2 ชั่วโมงก่อนผ่าตัด."],
    ["Hold the medication if bleeding occurs", "Hold the medication if bleeding occurs.", "งดยาถ้ามีเลือดออก."],
    ["Hold on dialysis days", "Hold on dialysis days.", "งดยาในวันที่ฟอกไต."],
    ["Hold breath for 10 seconds", "Hold breath for 10 seconds.", "กลั้นหายใจ 10 วินาที."]
  ])("%s", (source, english, thai) => {
    expect(label(source, "en")).toBe(english);
    expect(label(source, "th")).toBe(thai);
  });
});

describe("meals that are avoided or named as a time", () => {
  it.each([
    ["Avoid dinner", "Avoid dinner.", "งดอาหารเย็น."],
    ["Do not take at dinner", "Do not take at dinner.", "ห้ามรับประทานพร้อมอาหารเย็น."],
    ["Do not take at bedtime", "Do not take at bedtime.", "ห้ามรับประทานก่อนนอน."]
  ])("%s", (source, english, thai) => {
    expect(label(source, "en")).toBe(english);
    expect(label(source, "th")).toBe(thai);
  });
});
