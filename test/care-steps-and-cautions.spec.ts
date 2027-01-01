import { describe, expect, it } from "vitest";
import { formatSig, parseSig } from "../src";

function views(source: string): any[] {
  const parsed = parseSig(source), copy = (value: unknown) => JSON.parse(JSON.stringify(value));
  return [parsed.meta.canonical.course!, copy(parsed.fhir), copy(parsed.fhirNext)];
}
const label = (input: any, locale: "en" | "th") => formatSig(input, "long", { locale, realizationMode: "normalized" });

describe("care steps keep their own recurrence", () => {
  it.each([
    ["Change dressing every 3 days", "Change dressing every 3 days.", "เปลี่ยนผ้าปิดแผลทุก 3 วัน."],
    ["Clean wound daily", "Clean the wound daily.", "ทำความสะอาดแผลทุกวัน."],
    ["Rotate sites weekly", "Rotate sites weekly.", "สลับตำแหน่งสัปดาห์ละครั้ง."],
    ["เปลี่ยนผ้าปิดแผลทุก 3 วัน", "Replace dressing every 3 days.", "เปลี่ยนผ้าปิดแผลทุก 3 วัน."],
    ["ทำความสะอาดแผลวันละ 2 ครั้ง", "Clean the wound twice daily.", "ทำความสะอาดแผลวันละ 2 ครั้ง."]
  ])("is not a dose of medicine: %s", (source, en, th) => {
    expect(parseSig(source).fhir[0]?.timing).toBeUndefined();
    for (const view of views(source)) {
      expect(label(view, "en")).toBe(en);
      expect(label(view, "th")).toBe(th);
    }
  });

  it("leaves the dose its own timing", () => {
    for (const view of views("Apply 1 patch daily. Change dressing every 3 days"))
      expect(label(view, "en")).toBe("Apply 1 patch topically once daily. Change dressing every 3 days.");
    for (const view of views("Clean the wound twice daily and apply ointment"))
      expect(label(view, "en")).toMatch(/apply the medication twice daily/u);
  });
});

describe("a caution never changes the dose", () => {
  it.each([
    ["Take 1 tablet daily. Use caution when driving", "Use caution when driving", "ใช้ความระมัดระวังเมื่อขับรถ"],
    ["Take 1 tablet daily (use caution when driving)", "Use caution when driving", "ใช้ความระมัดระวังเมื่อขับรถ"],
    ["Take 1 tablet daily. Be careful when driving", "Be careful when driving", "ใช้ความระมัดระวังเมื่อขับรถ"],
    ["กิน 1 เม็ด วันละครั้ง ระวังเมื่อขับรถ", "Use caution when driving", "ระวังเมื่อขับรถ"],
    ["Take 1 tablet daily. Use caution with alcohol", "Use caution with alcohol", undefined]
  ])("keeps %s", (source, en, th) => {
    expect(parseSig(source).fhir[0]?.asNeeded).toBeFalsy();
    for (const view of views(source)) {
      expect(label(view, "en")).toBe(`Take 1 tablet orally once daily. ${en}.`);
      if (th) expect(label(view, "th")).toBe(`รับประทานครั้งละ 1 เม็ด วันละครั้ง. ${th}.`);
    }
  });
});

describe("storage advice is never a place to use the medicine", () => {
  it.each(["Store in the refrigerator", "Keep refrigerated", "Store at room temperature"])("keeps %s", source => {
    for (const view of views(source)) expect(label(view, "en")).toBe(source + ".");
  });

  it("keeps the dose that follows it", () => {
    for (const view of views("Store in the refrigerator. Take 1 tablet daily"))
      expect(label(view, "en")).toBe("Store in the refrigerator. Take 1 tablet orally once daily.");
  });
});
