import { describe, expect, it } from "vitest";
import { formatSig, parseSig } from "../src/index";

function both(source: string) {
  const fhir = parseSig(source).fhir;
  return { en: formatSig(fhir, "long", { locale: "en" }), th: formatSig(fhir, "long", { locale: "th" }) };
}

describe("medicine names inside the dosing sentence", () => {
  it.each([
    ["Take metformin once daily", "Take metformin orally once daily.", "รับประทาน metformin วันละครั้ง."],
    ["Take 1 tablet of metformin daily", "Take metformin 1 tablet orally once daily.", undefined],
    ["Take metformin 500 mg twice daily", "Take metformin 500 mg orally twice daily.", "รับประทาน metformin 500 มิลลิกรัม วันละ 2 ครั้ง."],
    ["Inject insulin 10 units daily", "Inject insulin 10 units once daily.", "ฉีดอินซูลิน 10 ยูนิต วันละครั้ง."],
    ["Use insulin 10 units daily. Rotate sites", "Use insulin 10 units once daily. Rotate sites.", undefined],
    ["Take your medication daily", "Take the medication orally once daily.", undefined]
  ])("keeps the medicine with its dose: %s", (source, en, th) => {
    const text = both(source);
    expect(text.en).toBe(en);
    if (th) expect(text.th).toBe(th);
  });

  it("keeps a bedtime medicine as one dose", () => {
    const { en } = both("Use insulin glargine at bedtime");
    expect(en).toMatch(/insulin glargine/iu);
    expect(en.match(/bedtime/giu)).toHaveLength(1);
    expect(en.replace(/\.$/u, "")).not.toContain(".");
  });

  it("reads the British spelling instil", () => {
    expect(both("Instil 1 drop into both eyes BID")).toEqual(both("Instill 1 drop into both eyes BID"));
  });
});

describe("a drink joined to the meal", () => {
  it.each([
    ["Take 1 tablet with breakfast and orange juice", "Take 1 tablet orally with breakfast. Take with orange juice.", "รับประทานพร้อมน้ำส้ม"],
    ["Take 1 tablet with food and drink", "Take 1 tablet orally with meals. Take with a drink.", "รับประทานพร้อมเครื่องดื่ม"],
    ["Take 1 tablet with food and water", "Take 1 tablet orally with meals. Take with water.", "รับประทานพร้อมน้ำ"],
    ["Take 1 tablet with food and water twice daily", "Take 1 tablet orally twice daily with meals. Take with water.", "รับประทานพร้อมน้ำ"],
    ["Take 1 tablet with food and a full glass of water daily", "Take 1 tablet orally once daily with meals. Take with a full glass of water.", "รับประทานพร้อมน้ำเต็มแก้ว"],
    ["Take 1 capsule with meals and plenty of water", "Take 1 capsule orally with meals. Take with plenty of water.", "น้ำดื่มจำนวนมาก"],
    ["รับประทาน 1 เม็ด พร้อมอาหารและน้ำ", "Take 1 tablet orally with meals. Take with water.", "รับประทานพร้อมน้ำ"]
  ])("shares the accompaniment: %s", (source, en, th) => {
    const text = both(source);
    expect(text.en).toBe(en);
    expect(text.th).toContain(th);
  });

  it("does not take in separate advice", () => {
    expect(both("Take 1 tablet with food and avoid alcohol").en)
      .toBe("Take 1 tablet orally with meals. Avoid alcoholic drinks.");
  });
});
