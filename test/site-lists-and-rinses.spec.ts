import { describe, expect, it } from "vitest";
import { formatSig, parseSig } from "../src";

const saved = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

/** The label from the parsed order and from both saved FHIR versions. */
function labels(source: string, locale: "en" | "th", style: "long" | "short" = "long"): string[] {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!, saved(parsed.fhir), saved(parsed.fhirNext)]
    .map(view => formatSig(view, style, { locale }));
}

describe("a list of places keeps every member", () => {
  it.each([
    ["Apply to face, neck, and arms daily", ["face", "neck", "arms"], ["ใบหน้า", "คอ", "แขน"]],
    ["Apply to face, scalp, neck and arms daily", ["face", "scalp", "neck", "arms"], ["ใบหน้า", "หนังศีรษะ", "คอ", "แขน"]],
    ["Apply cream to arms, legs and trunk twice daily", ["arms", "both legs", "trunk"], ["แขน", "ขาทั้งสองข้าง", "ลำตัว"]],
    ["Apply to elbows and knees twice daily", ["elbows", "knees"], ["ข้อศอก", "เข่า"]]
  ] as const)("%s", (source, english, thai) => {
    const parsed = parseSig(source);
    expect(parsed.fhir.map(row => row.site?.text)).toEqual(english);
    for (const label of labels(source, "en")) for (const site of english) expect(label).toContain(site);
    for (const label of labels(source, "th")) {
      for (const site of thai) expect(label).toContain("ทาบริเวณ" + site);
      expect(label).not.toMatch(/[a-z]/iu);
    }
  });

  it("keeps separate amounts and following directions with their own place", () => {
    expect(parseSig("Apply 1 g to face, 2 g to neck, and 3 g to arms daily").fhir
      .map(row => [row.site?.text, row.doseAndRate?.[0].doseQuantity?.value])).toEqual([["face", 1], ["neck", 2], ["arms", 3]]);
    for (const label of labels("Apply to face, neck, and arms daily, avoid eyes", "en")) expect(label).toContain("Avoid the eyes");
  });

  it.each([
    ["Apply 1 patch to lower back daily", "to the lower back", "หลังส่วนล่าง"],
    ["Apply to whole body at bedtime", "to the whole body", "ทั่วร่างกาย"],
    ["Apply to affected areas of face daily", "to the affected areas of face", "บริเวณที่มีอาการบนใบหน้า"]
  ])("%s", (source, english, thai) => {
    for (const label of labels(source, "en")) expect(label).toContain(english);
    for (const label of labels(source, "th")) expect(label).toContain(thai);
  });
});

describe("a mouthwash keeps its amount and prints its technique once", () => {
  it.each([
    ["Swish and spit 10 mL BID", "Swish and spit out 10 mL twice daily.", 10],
    ["Rinse and spit 15 mL twice daily", "Rinse and spit out 15 mL twice daily.", 15],
    ["Swish and spit 15 mL for 30 seconds twice daily", "Swish and spit out 15 mL for 30 seconds twice daily.", 15],
    ["Swish 10 mL for 1 minute then spit out", "Swish 10 mL for 1 minute; then spit out.", 10]
  ])("%s", (source, english, amount) => {
    expect(parseSig(source).fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: amount, unit: "mL" });
    expect(new Set(labels(source, "en"))).toEqual(new Set([english]));
    for (const style of ["long", "short"] as const) for (const label of labels(source, "th", style))
      expect(label).not.toMatch(/swish|spit|oromucosal/iu);
  });

  it.each([
    ["Brush teeth with a pea-sized amount, then spit out, do not rinse", "Brush teeth with a pea-sized amount; then spit out. Do not rinse."],
    ["Brush teeth for 2 minutes at bedtime", "Brush teeth for 2 minutes at bedtime."]
  ])("%s", (source, english) => {
    for (const label of labels(source, "en")) expect(label).toBe(english);
    for (const label of labels(source, "th")) expect(label).toContain("แปรงฟัน");
  });
});

describe("words that fit what the order says", () => {
  it.each([
    ["Apply cream with gloves twice daily", "Use with gloves.", "ใช้พร้อมถุงมือ"],
    ["Inject 10 units with a new needle daily", "Use with a new needle.", "ใช้พร้อมเข็มใหม่"],
    ["Inhale 2 puffs with a spacer twice daily", "Use with a spacer.", "ใช้พร้อมกระบอกช่วยพ่นยา"],
    ["Take 1 tablet with applesauce daily", "Take with applesauce.", "รับประทานพร้อม applesauce"]
  ])("%s", (source, english, thai) => {
    for (const label of labels(source, "en")) expect(label).toContain(english);
    for (const label of labels(source, "th")) expect(label).toContain(thai);
  });

  it.each([
    ["Take 1 tablet if awake", "as needed if awake", "ใช้เมื่อตื่นอยู่"],
    ["Take 1 tablet at night if still awake", "as needed if still awake", "ใช้เมื่อยังตื่นอยู่"],
    ["Take 1 tablet if unable to sleep", "as needed if unable to sleep", "ใช้เมื่อนอนไม่หลับ"],
    ["Take 1 tablet PRN exercise", "as needed for exercise", "ใช้เมื่อออกกำลังกาย"]
  ])("%s", (source, english, thai) => {
    for (const label of labels(source, "en")) expect(label).toContain(english);
    for (const label of labels(source, "th")) expect(label).toContain(thai);
  });

  it.each([
    ["Take 1 tablet as directed", "รับประทานครั้งละ 1 เม็ด. ตามแพทย์สั่ง."],
    ["Use as directed", "ใช้ตามแพทย์สั่ง."],
    ["Inject 10 units daily as directed by your doctor", "ฉีดครั้งละ 10 ยูนิต วันละครั้ง. ตามแพทย์สั่ง."],
    ["Take 1 tablet twice daily until finished", "รับประทานครั้งละ 1 เม็ด วันละ 2 ครั้ง. จนกว่ายาจะหมด."],
    ["Take 1 tablet after each bowel movement", "รับประทานครั้งละ 1 เม็ด. หลังถ่ายอุจจาระทุกครั้ง."]
  ])("%s", (source, thai) => {
    for (const label of labels(source, "th")) expect(label).toBe(thai);
  });

  it("names a spacer once", () => {
    for (const label of labels("Inhale 2 puffs with spacer twice daily", "en")) expect(label).toBe("Inhale 2 puffs with spacer twice daily.");
    for (const label of labels("Inhale 2 puffs with spacer twice daily", "th")) expect(label.match(/กระบอกช่วยพ่นยา/gu)).toHaveLength(1);
  });
});
