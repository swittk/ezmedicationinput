import { describe, expect, it } from "vitest";
import { formatSig, parseSig, toFhirR5Dosages } from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const views = (source: string): any[] => {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext), fresh(toFhirR5Dosages(parsed.fhirNext))];
};
const label = (input: any, locale: "en" | "th") => formatSig(input, "long", { locale, realizationMode: "normalized" });
const expectLabels = (source: string, en: string, th: string) => {
  for (const input of views(source)) {
    expect(label(input, "en")).toBe(en);
    expect(label(input, "th")).toBe(th);
  }
};

describe("a finding that has not happened", () => {
  it.each([
    ["Take 1 tablet if no relief", "Take 1 tablet orally as needed if no relief.", "รับประทานครั้งละ 1 เม็ด ใช้เมื่ออาการไม่ทุเลา."],
    ["Take 1 tablet if no relief in 2 hours", "Take 1 tablet orally as needed if no relief in 2 hours.",
      "รับประทานครั้งละ 1 เม็ด ใช้เมื่ออาการไม่ทุเลาใน 2 ชั่วโมง."],
    ["Take 2 tablets at bedtime if no bowel movement in 2 days",
      "Take 2 tablets orally at bedtime as needed if no bowel movement in 2 days.", "รับประทานครั้งละ 2 เม็ด ก่อนนอน ใช้เมื่อไม่ถ่ายอุจจาระใน 2 วัน."],
    ["If no bowel movement in 2 days, take 2 tablets at bedtime",
      "Take 2 tablets orally at bedtime as needed if no bowel movement in 2 days.", "รับประทานครั้งละ 2 เม็ด ก่อนนอน ใช้เมื่อไม่ถ่ายอุจจาระใน 2 วัน."],
    ["รับประทาน 2 เม็ด ก่อนนอน ถ้าไม่ถ่ายอุจจาระ 2 วัน",
      "Take 2 tablets orally at bedtime as needed if no bowel movement for 2 days.", "รับประทานครั้งละ 2 เม็ด ก่อนนอน ใช้เมื่อไม่ถ่ายอุจจาระ 2 วัน."],
    ["Take 1 tablet twice daily if no improvement after 3 days for 7 days",
      "Take 1 tablet orally twice daily for 7 days as needed if no improvement after 3 days.",
      "รับประทานครั้งละ 1 เม็ด วันละ 2 ครั้ง เป็นเวลา 7 วัน ใช้เมื่ออาการไม่ดีขึ้นหลังผ่านไป 3 วัน."],
    ["Take 2 tablets if constipated", "Take 2 tablets orally as needed for constipation.", "รับประทานครั้งละ 2 เม็ด ใช้เมื่อท้องผูก."],
    ["Take 1 tablet if you cannot sleep", "Take 1 tablet orally as needed if you cannot sleep.", "รับประทานครั้งละ 1 เม็ด ใช้เมื่อนอนไม่หลับ."]
  ])("%s", expectLabels);

  it.each([
    ["Call your doctor if no improvement in 2 days", "Call your doctor if no improvement in 2 days.", "โทรติดต่อแพทย์ของคุณถ้าอาการไม่ดีขึ้นใน 2 วัน."],
    ["See your doctor if not better in 1 week", "Consult a doctor if not better in 1 week.", "ปรึกษาแพทย์ถ้าอาการไม่ดีขึ้นใน 1 สัปดาห์."]
  ])("advises: %s", expectLabels);

  it("keeps the awaited time out of the dosing schedule", () => {
    for (const source of ["Take 1 tablet if no relief in 2 hours", "Take 2 tablets at bedtime if no bowel movement in 2 days"]) {
      const dosage = parseSig(source).items[0].fhir, repeat = dosage.timing?.repeat;
      expect(dosage.asNeededBoolean ?? Boolean(dosage.asNeededFor?.length)).toBe(true);
      expect(repeat?.offset).toBeUndefined();
      expect(repeat?.boundsPeriod).toBeUndefined();
      expect(repeat?.count).toBeUndefined();
    }
  });
});

describe("everyday events that time a dose", () => {
  it.each([
    ["Apply 1 g after wound cleaning", "Apply 1 g topically after wound cleaning.", "ทา 1 g บริเวณผิวหนัง หลังทำความสะอาดแผล."],
    ["ทายา 1 g หลังทำความสะอาดแผล", "Apply 1 g topically after wound cleaning.", "ทา 1 g บริเวณผิวหนัง หลังทำความสะอาดแผล."],
    ["Take 1 tablet before dressing change", "Take 1 tablet orally before dressing change.", "รับประทาน 1 เม็ด ก่อนการเปลี่ยนผ้าปิดแผล."],
    ["Insert 1 suppository after a bowel movement", "Insert 1 suppository after bowel movement.", "สอดครั้งละ 1 ยาเหน็บ หลังถ่ายอุจจาระ."],
    ["Clean the wound before dressing change", "Clean the wound before dressing change.", "ทำความสะอาดแผลก่อนการเปลี่ยนผ้าปิดแผล."]
  ])("%s", expectLabels);

  it("distinguishes an added dose from the time of each dose", () => {
    expectLabels("Apply cream twice daily and after bathing",
      "Apply the medication topically twice daily and after bathing.", "ทาวันละ 2 ครั้ง และหลังการอาบน้ำ.");
    expectLabels("Apply cream twice daily after bathing",
      "Apply the medication topically twice daily after bathing.", "ทาวันละ 2 ครั้ง หลังการอาบน้ำ.");
  });
});
