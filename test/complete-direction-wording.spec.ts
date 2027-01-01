import { describe, expect, it } from "vitest";
import { formatSig, formatSigBatch, hasUntranslatedText, parseSig } from "../src/index";

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));
/** The same label has to come out of the native course, saved R5 rows and saved R6. */
function label(source: string, locale: string, style: "long" | "short" = "long"): string {
  const parsed = parseSig(source), options = { locale, realizationMode: "normalized" } as const;
  const texts = [parsed.meta.canonical.course!, copy(parsed.fhir), copy(parsed.fhirNext)].map(input => formatSig(input, style, options));
  expect(new Set(texts).size).toBe(1);
  return texts[0];
}

describe("a direction keeps how it is done", () => {
  it.each([
    ["Swish vigorously for 1 minute then spit out", /^Swish vigorously for 1 minute/u, /กลั้วปากแรงๆ นาน 1 นาที/u],
    ["Shake the bottle vigorously for 10 seconds", /^Shake bottle vigorously for 10 seconds/u, /^เขย่าขวดแรงๆ เป็นเวลา 10 วินาที/u],
    ["Shake the bottle for 10 seconds before use", /^Shake bottle for 10 seconds before use/u, /10 วินาที ?ก่อนใช้/u],
    ["Place 1 tablet under the tongue and let it dissolve", /Let it dissolve/u, /ปล่อยให้ละลาย/u]
  ])("%s", (source, en, th) => {
    const saved = (locale: string) => formatSig(parseSig(source).meta.canonical.course!, "long", { locale });
    expect(saved("en")).toMatch(en);
    expect(saved("th")).toMatch(th);
    expect(saved("th")).not.toMatch(/[A-Za-z]/u);
  });
});

describe("a later stated dose", () => {
  it.each([
    "Take 2 tablets, then take 1 tablet 7 days after the first dose",
    "ทาน 2 เม็ด แล้วทานอีก 1 เม็ดหลังครั้งแรก 7 วัน"
  ])("reaches the compact label: %s", source => {
    expect(label(source, "en", "short")).toMatch(/^2 tab PO; take 1 tablet 7 days after the first/u);
    expect(label(source, "th", "short")).toMatch(/^2 เม็ด PO; รับประทาน 1 เม็ดหลังครั้งแรก 7 วัน/u);
  });

  it("does not add a conditional dose without its condition", () => {
    expect(label("Take 1 tablet daily; do not take 2 tablets", "en", "short")).toBe("1 tab PO 1x/d");
  });
});

describe("one statement is said once", () => {
  it("does not repeat excluded days as a direction", () => {
    const source = "Take 1 tablet daily except dialysis days";
    expect(label(source, "en")).toBe("Take 1 tablet orally once daily except on dialysis days.");
    expect(label(source, "th")).toBe("รับประทานครั้งละ 1 เม็ด วันละครั้ง ยกเว้นในวันที่ฟอกไต.");
  });

  it("does not repeat the dose before a skipped one", () => {
    const source = "Take 1 tablet twice daily but skip morning dose on dialysis days.";
    expect(label(source, "en").match(/Take 1 tablet/gu)).toHaveLength(1);
    expect(label(source, "th")).toBe("รับประทานครั้งละ 1 เม็ด วันละ 2 ครั้ง. แต่งดยามื้อเช้าในวันที่ฟอกไต.");
  });
});

describe("Thai wording of limits on a prohibited or withheld dose", () => {
  it.each([
    ["Do not take 1 tablet twice daily", "ห้ามรับประทาน 1 เม็ดวันละ 2 ครั้ง."],
    ["Do not take 1 tablet every day", "ห้ามรับประทาน 1 เม็ดทุกวัน."],
    ["If you experience blurred or double vision, stop", "ถ้าตามัว หรือ เห็นภาพซ้อนให้หยุดใช้."]
  ])("%s", (source, thai) => {
    expect(label(source, "th")).toBe(thai);
    expect(hasUntranslatedText(parseSig(source).meta.canonical.course!, "th")).toBe(false);
  });

  it("words a condition written in another language than its direction", () => {
    const rows = parseSig("Inject 5 units before breakfast and 8 units before dinner; งดน้ำ if glucose below 70").items.map(item => item.fhir);
    expect(formatSigBatch(rows, "long", { locale: "th" })).toContain("งดน้ำถ้าระดับน้ำตาล < 70");
    expect(formatSigBatch(rows, "long", { locale: "en" })).toContain("Avoid water if glucose below 70");
  });

  it.each(["SBP below 90", "SBP falls below 90", "SBP < 90"])("reads %s as one threshold", threshold => {
    expect(label("Hold if " + threshold, "th")).toBe("งดยาถ้า SBP < 90.");
    expect(hasUntranslatedText(parseSig("Take 1 tablet daily; hold if " + threshold).meta.canonical.course!, "th")).toBe(false);
  });

  it("keeps an unknown reason as written", () => {
    expect(label("Do not take 1 tablet daily as needed for wibble. Take 1 capsule daily.", "th")).toContain("wibble");
  });

  it.each(["5 mg/kg/week IV", "5 units/kg/hour IV", "2 g per hour intravenously"])(
    "states an unedited bare rate once, fresh or saved: %s", source => {
      const row = JSON.parse(JSON.stringify(parseSig(source).items[0].fhir));
      for (const locale of ["en", "th"]) {
        const text = formatSig(row, "long", { locale });
        expect(text).toMatch(/^(?:Infuse the medication intravenously; Rate: |ให้ยาทางหลอดเลือดดำแบบหยด; อัตราการให้ยา: )[25] /u);
        expect(text).not.toMatch(/original directions|ข้อความเดิม/u);
      }
      row.doseAndRate[0].rateQuantity.value = 7;
      expect(formatSig(row, "long", { locale: "en" })).toContain("original directions: " + source);
    });
});
