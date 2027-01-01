import { describe, expect, it } from "vitest";
import { formatSig, nextDueDoses, parseSig } from "../src";

const from = "2026-03-02T08:00:00+07:00";
const query = { orderedAt: from, from, timeZone: "Asia/Bangkok", limit: 3 } as const;
const views = (source: string) => {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))];
};
const label = (input: Parameters<typeof formatSig>[0], locale: "en" | "th") =>
  formatSig(input, "long", { locale, realizationMode: "normalized" });
const daily = ["2026-03-02T09:00:00+07:00", "2026-03-03T09:00:00+07:00", "2026-03-04T09:00:00+07:00"];

describe("a separate sentence does not change the dosing", () => {
  it.each([
    ["Follow up in 2 weeks", "Follow up in 2 weeks", "มาตรวจติดตาม ในอีก 2 สัปดาห์"],
    ["Return to clinic in 4 weeks", "Return to clinic in 4 weeks", "กลับมาที่คลินิก ในอีก 4 สัปดาห์"],
    ["Recheck BP in 2 weeks", "Recheck BP in 2 weeks", "ตรวจซ้ำความดันโลหิต ในอีก 2 สัปดาห์"],
    ["Check blood sugar before breakfast", "Check blood sugar before breakfast", "ตรวจระดับน้ำตาลในเลือดก่อนอาหารเช้า"],
    ["Blood test every 3 months", "Blood test every 3 months", "ตรวจเลือดทุก 3 เดือน"],
    ["Consult your doctor in 2 weeks", "Consult your doctor in 2 weeks", "ปรึกษาแพทย์ของคุณ ในอีก 2 สัปดาห์"]
  ])("gives follow-up advice its own time: %s", (advice, en, th) => {
    for (const input of views(`Take 1 tablet daily. ${advice}`)) {
      expect(label(input, "en")).toBe(`Take 1 tablet orally once daily. ${en}.`);
      expect(label(input, "th")).toBe(`รับประทานครั้งละ 1 เม็ด วันละครั้ง. ${th}.`);
      expect(nextDueDoses(input, query)).toEqual(daily);
    }
  });

  it.each([
    "Return in 7 days", "See Dr. Smith in 2 weeks", "Bring 2 tubes to clinic in 4 weeks",
    "Ask Mary twice about the green folder", "Eye exam yearly", "Dismantle if pulse < 50", "Exercise 30 minutes daily"
  ])("keeps an unfamiliar sentence whole: %s", sentence => {
    for (const input of views(`Take 1 tablet daily. ${sentence}`)) {
      expect(label(input, "en")).toBe(`Take 1 tablet orally once daily. ${sentence}.`);
      expect(nextDueDoses(input, query)).toEqual(daily);
    }
  });

  it.each([
    ["รับประทาน 1 เม็ด วันละครั้ง. นัดติดตามอีก 2 สัปดาห์", "Follow up in 2 weeks"],
    ["รับประทาน 1 เม็ด วันละครั้ง. เจาะเลือดทุก 3 เดือน", "Blood test every 3 months"]
  ])("translates Thai follow-up advice: %s", (source, en) => {
    for (const input of views(source)) {
      expect(label(input, "en")).toBe(`Take 1 tablet orally once daily. ${en}.`);
      expect(nextDueDoses(input, query)).toEqual(daily);
    }
  });

  it.each(["suspend", "withhold", "hold"])("still withholds the dose for '%s if ...'", verb => {
    const [course] = views(`Take 1 tablet daily; ${verb} if pulse < 50`);
    expect(label(course, "en")).toBe("Take 1 tablet orally once daily unless pulse < 50.");
  });

  it.each([
    ["Take 1 tablet. Every 6 hours", "Take 1 tablet orally every 6 hours."],
    ["1 tab PO. BID. PRN pain", "Take 1 tablet orally twice daily as needed for pain."],
    ["Take 1 tablet twice daily. Morning and evening", "Take 1 tablet orally twice daily in the morning and in the evening."],
    ["Instill 1 drop BID. Right eye. For 7 days", "Instill 1 drop twice daily for 7 days in the right eye."]
  ])("still reads dosing split over sentences: %s", (source, expected) => {
    expect(label(parseSig(source).fhir, "en")).toBe(expected);
  });

  it("still applies a remark about when to take it", () => {
    for (const input of views("Take 1 tablet daily. Preferably at bedtime"))
      expect(label(input, "en")).toContain("once daily at bedtime");
  });

  it.each([
    ["Take 1 tablet every 6 hours, maximum 8 tablets in 24 hours", "8 tablets"],
    ["Take 1 tab. within 30 minutes after meals BID", "30 minutes after meals"]
  ])("does not mistake a limit or an abbreviation's point for advice: %s", (source, expected) => {
    for (const input of views(source)) expect(label(input, "en")).toContain(expected);
    expect(parseSig(source).meta.canonical.clauses[0].additionalInstructions ?? []).toEqual([]);
  });

  it("drops a leading English but, and keeps the hold", () => {
    for (const input of views("Take 1 tablet daily, but hold on fasting days."))
      expect(label(input, "en")).toBe("Take 1 tablet orally once daily. Hold on fasting days.");
  });

  it.each([
    ["Press 10 seconds", "Press for 10 seconds.", "กด 10 วินาที."],
    ["กด 10 วินาที", "Press for 10 seconds.", "กด 10 วินาที."]
  ])("reads a bare time after press: %s", (source, en, th) => {
    for (const input of views(source)) {
      expect(label(input, "en")).toBe(en);
      expect(label(input, "th")).toBe(th);
    }
  });

  it("keeps an unread remark and its time in one piece", () => {
    for (const input of views("Take 20 mg drug in 500 mL water over four hours"))
      expect(label(input, "en")).toBe("Take 20 mg orally. Drug in 500 mL water over four hours.");
  });
});
