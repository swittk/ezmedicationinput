import { describe, expect, it } from "vitest";
import { formatSig, parseSig } from "../src";

const saved = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

/** The label from the parsed order and from both saved FHIR versions. */
function labels(source: string, locale: "en" | "th"): string[] {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!, saved(parsed.fhir), saved(parsed.fhirNext)]
    .map(view => formatSig(view, "long", { locale }));
}
const amounts = (source: string) => parseSig(source).fhir.map(row => row.doseAndRate?.[0].doseQuantity?.value);

describe("a dose for every occurrence of an event", () => {
  it.each([
    ["Take 1 capsule after each loose stool", "after each loose stool", "หลังถ่ายเหลวทุกครั้ง"],
    ["Take 1 capsule after every loose stool", "after each loose stool", "หลังถ่ายเหลวทุกครั้ง"],
    ["Apply after each bowel movement", "after each bowel movement", "หลังถ่ายอุจจาระทุกครั้ง"],
    ["Apply cream after every dressing change", "Apply cream topically after each dressing change", "หลังการเปลี่ยนผ้าปิดแผลทุกครั้ง"],
    ["Take 1 capsule 30 minutes after each bowel movement", "30 minutes after each bowel movement", "หลังถ่ายอุจจาระทุกครั้ง 30 นาที"],
    ["ทาครีมหลังถ่ายอุจจาระทุกครั้ง", "after each bowel movement", "หลังถ่ายอุจจาระทุกครั้ง"],
    ["Give 5 mL after each feed", "every time after feeding", "หลังให้นมทุกครั้ง"],
    ["Apply after every diaper change", "Apply topically after each diaper change", "หลังเปลี่ยนผ้าอ้อมทุกครั้ง"],
    ["Take 1 tablet before each dental visit", "before each dental visit", "ก่อนพบทันตแพทย์ทุกครั้ง"],
    ["Wash hands after each bowel movement", "after each bowel movement", "ล้างมือหลังถ่ายอุจจาระทุกครั้ง"]
  ])("%s", (source, english, thai) => {
    for (const label of labels(source, "en")) expect(label.split(english)).toHaveLength(2);
    for (const label of labels(source, "th")) {
      expect(label.split(thai)).toHaveLength(2);
      expect(label).not.toMatch(/[a-z]/iu);
    }
  });

  it.each([
    "Take 2 capsules, then 1 capsule after each loose stool, max 8 capsules per day",
    "Take 2 capsules at once then 1 capsule after each loose stool, max 8 per day",
    "Take 2 capsules initially, then 1 capsule after each subsequent loose stool, max 8 capsules per day"
  ])("keeps both doses and the daily maximum: %s", source => {
    expect(amounts(source)).toEqual([2, 1]);
    for (const label of labels(source, "en")) {
      expect(label).toMatch(/^Take 2 capsules orally.*Then take 1 capsule orally after each loose stool/u);
      expect(label).toContain("maximum: 8 capsules per 1 day");
      expect(label).not.toContain("8 times");
    }
  });
});

describe("words for the starting dose stay with that dose", () => {
  it.each([
    ["Take 2 tablets initially, then 1 tablet every 6 hours", "Take 2 tablets orally initially. Then take 1 tablet", "ในช่วงแรก"],
    ["Initially, take 2 tablets, then 1 tablet daily", "Take 2 tablets orally initially. Then take 1 tablet", "ในช่วงแรก"],
    ["Take 2 capsules to start, then 1 capsule daily", "Take 2 capsules orally initially. Then take 1 capsule", "ในช่วงแรก"],
    ["Take 500 mg as a loading dose, then 250 mg daily", "Take 500 mg orally as a loading dose. Then take 250 mg", "เป็นขนาดยาเริ่มต้น"],
    ["Take 2 tablets for the first dose, then 1 tablet daily", "Take 2 tablets orally as the first dose. Then take 1 tablet", "สำหรับครั้งแรก"]
  ])("%s", (source, english, thai) => {
    for (const label of labels(source, "en")) expect(label).toContain(english);
    for (const label of labels(source, "th")) {
      expect(label).toContain(thai);
      expect(label).not.toMatch(/[a-z]/iu);
    }
    expect(parseSig(source).fhir.some(row => row.asNeeded || row.asNeededBoolean || row.asNeededFor || row.site)).toBe(false);
  });

  it("does not join them to another time with and", () => {
    for (const label of labels("Take 2 tablets at bedtime initially", "en")) expect(label).toContain("at bedtime initially");
    for (const label of labels("Take 2 tablets at 08:00 initially", "en")) expect(label).toContain("at 8:00 am initially");
  });
});

it.each([
  "Take 1 tablet daily. Do not use if pregnant",
  "Take 1 tablet daily unless pregnant"
])("says once who should not take it: %s", source => {
  for (const label of labels(source, "en")) expect(label).toBe("Take 1 tablet orally once daily unless pregnant.");
  for (const label of labels(source, "th")) expect(label.split("ตั้งครรภ์")).toHaveLength(2);
});

it.each([
  ["Apply rectal cream around anus after each bowel movement", "Apply the medication around the anus after each bowel movement."],
  ["Take 1 tablet daily until gone", "Take 1 tablet orally once daily. Until gone."],
  ["Apply ointment with a cotton swab", "Apply the medication topically. Use with a cotton swab."],
  ["Take 1 tablet 1 hour before dental procedure", "Take 1 tablet orally 1 hour before dental procedure."]
])("keeps the phrase whole: %s", (source, english) => {
  for (const label of labels(source, "en")) expect(label).toBe(english);
  for (const label of labels(source, "th")) expect(label).not.toMatch(/[a-z]/iu);
});
