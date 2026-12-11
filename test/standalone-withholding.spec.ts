import { describe, expect, it } from "vitest";
import { formatSig, parseSig, toFhirR5Dosages } from "../src/index";

describe("Standalone withdrawal and prohibition instructions", () => {
  it.each([
    ["When dizzy do not take if pregnant", "When dizzy, do not take if pregnant.", "เมื่อเวียนศีรษะห้ามรับประทานถ้าตั้งครรภ์."],
    ["When dizzy do not take unless pregnant", "When dizzy, do not take unless pregnant.", "เมื่อเวียนศีรษะห้ามรับประทานเว้นแต่ตั้งครรภ์."],
    ["Do not take if pregnant", "Do not take if pregnant.", "ห้ามรับประทานถ้าตั้งครรภ์."],
    ["Hold dose if dizzy", "Hold medication dose if dizzy.", "งดการให้ยาถ้าเวียนศีรษะ."],
    ["Withhold the bedtime dose if dizzy", "Withhold the bedtime dose if dizzy.", "งดการให้ยามื้อก่อนนอนถ้าเวียนศีรษะ."],
    ["Hold the morning dose if dizzy", "Hold the morning dose if dizzy.", "งดการให้ยามื้อเช้าถ้าเวียนศีรษะ."],
    ["Hold breath if dizzy", "Hold breath if dizzy.", "กลั้นหายใจถ้าเวียนศีรษะ."],
    ["Hold if dizzy", "Hold if dizzy.", "งดการให้ยาถ้าเวียนศีรษะ."],
    ["ห้ามกินหากมีไข้", "Do not take by mouth if fever.", "ห้ามกินหากมีไข้."],
    ["เมื่อนอนไม่หลับ ไม่ควรรับประทานหากมีอาการป่วย",
      "When insomnia, you should not take by mouth if มีอาการป่วย.", "เมื่อนอนไม่หลับไม่ควรรับประทานหากมีอาการป่วย."]
  ])("retains the complete command without inventing a positive imperative for %s", (source, en, th) => {
    const parsed = parseSig(source);
    for (const projection of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
      const input = JSON.parse(JSON.stringify(projection));
      const before = JSON.stringify(input);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(en);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe(th);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("keeps a separately supplied predicate alongside the original warning", () => {
    const course = parseSig("When dizzy do not take if pregnant").meta.canonical.course!;
    course.stages[0].administrations[0].predicate = {
      kind: "not", condition: { kind: "state", name: "swelling", text: "swelling", expected: true }
    };
    const text = formatSig(course, "long", { locale: "en", realizationMode: "normalized" });
    expect(text).toContain("swelling");
    expect(text).toContain("When dizzy, do not take if pregnant.");
  });
});
