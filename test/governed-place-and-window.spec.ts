import { describe, expect, it } from "vitest";
import { formatSig, parseSig } from "../src/index";

const ORAL = "26643006";
const label = (source: string, locale: string): string => {
  const { fhir } = parseSig(source);
  const text = formatSig(fhir, "long", { locale, realizationMode: "normalized" });
  expect(formatSig(JSON.parse(JSON.stringify(fhir)), "long", { locale, realizationMode: "normalized" })).toBe(text);
  return text;
};
const row = (source: string) => {
  const rows = parseSig(source).fhir;
  expect(rows).toHaveLength(1);
  return rows[0];
};

describe("medicine held in the mouth", () => {
  it.each([
    ["Take 1 tablet under the tongue prn chest pain", "Take 1 tablet under the tongue as needed for chest pain.", "ใต้ลิ้น"],
    ["Take 1 tablet between cheek and gum BID", "Take 1 tablet twice daily between the cheek and gum.", "ระหว่างแก้มกับเหงือก"],
    ["Place 1 tablet between the cheek and gum BID", "Place 1 tablet twice daily between the cheek and gum.", "ระหว่างแก้มกับเหงือก"]
  ])("does not record a swallowed dose for %s", (source, english, thai) => {
    expect(row(source).route?.coding?.[0]?.code).toBeUndefined();
    expect(label(source, "en")).toBe(english);
    expect(label(source, "th")).toContain(thai);
  });

  it("keeps an oral route that the order states", () => {
    expect(row("Take 1 tab PO under the tongue daily").route?.coding?.[0]?.code).toBe(ORAL);
    expect(row("Take 1 tablet on the tongue daily").route?.coding?.[0]?.code).toBe(ORAL);
  });

  it.each([
    ["Dissolve 1 tablet on the tongue daily", "Dissolve 1 tablet on the tongue once daily.", "ละลาย 1 เม็ด บนลิ้น วันละครั้ง."],
    ["Dissolve 1 tablet in the mouth daily", "Dissolve 1 tablet in the mouth once daily.", "ละลาย 1 เม็ด ในปาก วันละครั้ง."],
    ["Dissolve 1 tablet between cheek and gum BID", "Dissolve 1 tablet between cheek and gum twice daily.",
      "ละลาย 1 เม็ดระหว่างแก้มกับเหงือก วันละ 2 ครั้ง."]
  ])("keeps where to dissolve it: %s", (source, english, thai) => {
    expect(label(source, "en")).toBe(english);
    expect(label(source, "th")).toBe(thai);
  });

  it("ends the site before a following instruction to let it dissolve", () => {
    expect(label("Place 1 tablet under the tongue and let it dissolve", "en")).toBe("Place 1 tablet under the tongue. Let it dissolve.");
  });
});

describe("a place bounded by two parts", () => {
  it("is one application site", () => {
    const source = "Apply cream between the toes and heel BID";
    expect(row(source).timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(label(source, "th")).toBe("ทาบริเวณระหว่างนิ้วเท้ากับส้นเท้า วันละ 2 ครั้ง.");
  });
});

describe("doses between meals", () => {
  it.each(["Take 1 tablet between meals daily", "Take 1 tablet daily between meals"])("keeps the frequency and never means with food: %s", source => {
    const { repeat } = row(source).timing!;
    expect(repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(repeat?.when).toBeUndefined();
    expect(label(source, "en")).toBe("Take 1 tablet orally once daily. Between meals.");
    expect(label(source, "th")).toBe("รับประทานครั้งละ 1 เม็ด วันละครั้ง. ระหว่างมื้ออาหาร.");
  });

  it.each([
    ["Take 1 tablet between lunch and dinner", "Take 1 tablet orally between lunch and dinner.",
      "รับประทานครั้งละ 1 เม็ด ระหว่างอาหารกลางวันถึงอาหารเย็น."],
    ["Take 1 tablet daily between dinner and bedtime", "Take 1 tablet orally once daily between dinner and bedtime.",
      "รับประทานครั้งละ 1 เม็ด วันละครั้ง ระหว่างอาหารเย็นถึงก่อนนอน."],
    ["Take 1 tablet between waking and bedtime daily", "Take 1 tablet orally once daily between waking and bedtime.",
      "รับประทานครั้งละ 1 เม็ด วันละครั้ง ระหว่างตื่นนอนถึงก่อนนอน."]
  ])("reads two events as one window: %s", (source, english, thai) => {
    expect(row(source).timing?.repeat?.when).toBeUndefined();
    expect(label(source, "en")).toBe(english);
    expect(label(source, "th")).toBe(thai);
  });

  it.each([
    ["Do not take between meals", "ห้ามรับประทานระหว่างมื้ออาหาร."],
    ["Do not eat between meals", "ห้ามรับประทานอาหารระหว่างมื้ออาหาร."],
    ["Do not drink during meals", "ห้ามดื่มระหว่างมื้ออาหาร."]
  ])("does not turn the occasion into the prohibited thing: %s", (source, thai) => {
    expect(label(source, "en")).toBe(source + ".");
    expect(label(source, "th")).toBe(thai);
  });
});

describe("everyday label wording", () => {
  it.each([
    ["Give 5 mL orally TID", "Give 5 mL orally three times daily.", "ให้ครั้งละ 5 มิลลิลิตร ทางปาก วันละ 3 ครั้ง."],
    ["Shake well before use", "Shake well before use.", "เขย่าให้เข้ากันก่อนใช้."],
    ["Apply 1 drop to left eye BID", undefined, "หยอดตาซ้าย ครั้งละ 1 หยด วันละ 2 ครั้ง."],
    ["Do not take without eating or drinking", "Do not take without eating or drinking.", "ห้ามรับประทานโดยไม่รับประทานอาหารหรือดื่ม."],
    ["Take 1 tablet daily without chewing or crushing", "Take 1 tablet orally once daily. Do not chew or crush.", undefined]
  ])("%s", (source, english, thai) => {
    if (english) expect(label(source, "en")).toBe(english);
    if (thai) expect(label(source, "th")).toBe(thai);
  });

  it("keeps the limit on a shaking warning", () => {
    expect(label("Do not shake before use", "en")).toBe("Do not shake before use.");
  });

  it("limits doses to dialysis days", () => {
    const source = "Take 1 tablet daily only on dialysis days";
    expect(label(source, "en")).toContain("only on dialysis days");
    expect(label(source, "th")).toContain("เฉพาะในวันที่ฟอกไต");
  });
});
