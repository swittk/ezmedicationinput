import { describe, expect, it } from "vitest";
import { formatSig, formatSigBatch, parseSig } from "../src";

const thai = (source: string): string => parseSig(source, { locale: "th" }).longText;
const sites = (source: string): Array<string | undefined> =>
  parseSig(source).fhir.map(dosage => dosage.site?.text);

describe("English source with a Thai label", () => {
  it.each([
    "Apply 1 g cream twice daily. Avoid the eyes, nose and mouth",
    "Apply 1 g cream twice daily until the rash clears",
    "Take 1 tablet at 8am or at 8pm daily",
    "Do not crush or chew the tablet",
    "Take 1 tablet twice daily. Stop if rash",
    "Take 1 tablet twice daily. Do not take if you have a fever"
  ])("gives the same Thai from the parser and from the formatter: %s", source => {
    expect(thai(source)).toBe(formatSig(parseSig(source).meta.canonical.course!, "long", { locale: "th" }));
  });

  it.each([
    "Take 1 tablet every 6 hours. Do not exceed 8 tablets in 24 hours",
    "Take 1 tablet every 6 hours, max 8 tablets in 24 hours"
  ])("keeps the daily limit when the label is worded in Thai: %s", source => {
    const parsed = parseSig(source, { locale: "th" });
    expect(parsed.longText).toMatch(/8 เม็ด\s*(?:ต่อ|ใน)\s*24 ชั่วโมง/u);
    expect(parsed.longText).not.toMatch(/[a-z]{2,}/iu);
    expect(parsed.fhir[0].maxDosePerPeriod).toEqual(parseSig(source).fhir[0].maxDosePerPeriod);
  });

  it("words a held clock and weekday in Thai", () => {
    const text = thai("Take 1 tablet BID; hold at 20:00 on Monday");
    expect(text).toMatch(/งดยา.*20:00.*วันจันทร์/u);
    expect(text).not.toMatch(/[a-z]{2,}/iu);
  });

  it("keeps a guard it cannot word completely", () => {
    expect(thai("Take 1 tablet twice daily. Hold if SBP < 100")).toMatch(/SBP < 100/u);
  });

  it("keeps the authored language of Thai source when English is requested", () => {
    expect(parseSig("รับประทาน 1 เม็ด วันละ 2 ครั้ง หลังอาหาร", { locale: "en" }).longText)
      .toMatch(/^Take 1 tablet .*twice daily.*after meals/u);
  });
});

describe("places to keep the medicine away from", () => {
  it.each([
    ["Avoid the eyes, nose and mouth", /eyes, nose and mouth/u, /ตา, จมูก\s*และ\s*ปาก/u],
    ["Avoid the eyes and mouth", /eyes and mouth/u, /ตา\s*และ\s*ปาก/u]
  ])("never uses them as the place of administration: %s", (warning, en, th) => {
    const source = "Apply 1 g cream to the left arm BID. " + warning;
    expect(sites(source)).toEqual(["left arm"]);
    const english = parseSig(source).longText;
    expect(english).toMatch(en);
    expect(english).not.toMatch(/into the nose|to the (?:eyes|mouth)/iu);
    expect(thai(source)).toMatch(th);
    expect(thai(source)).not.toMatch(/[a-z]{2,}/u);
  });

  it.each([
    ["Avoid contact with eyes", "หลีกเลี่ยงไม่ให้ยาสัมผัสตา"],
    ["Avoid contact with the eyes, nose and mouth", "หลีกเลี่ยงไม่ให้ยาสัมผัสตา, จมูกและปาก"],
    ["Do not get in eyes", "ระวังอย่าให้ยาเข้าตา"],
    ["Avoid touching the eyes", "ห้ามสัมผัสตา"]
  ])("words the whole contact warning in Thai: %s", (warning, label) => {
    const source = "Apply 1 g cream BID. " + warning;
    expect(sites(source)).toEqual([undefined]);
    expect(thai(source)).toContain(label);
    expect(parseSig(source).longText).toContain(warning);
  });

  it("does not forbid the hand washing that follows a contact warning", () => {
    const source = "Apply 1 g cream BID; avoid contact with eyes and wash hands";
    expect(parseSig(source).longText).toMatch(/wash hands/iu);
    expect(parseSig(source).longText).not.toMatch(/not wash/iu);
    expect(thai(source)).toContain("ล้างมือ");
    expect(thai(source)).not.toMatch(/(?:ห้าม|หลีกเลี่ยง)(?:การ)?ล้างมือ/u);
  });

  it("keeps both anatomical targets of a contact warning", () => {
    expect(thai("Apply 1 g cream BID. Avoid contact with eyes and mucous membranes"))
      .toContain("หลีกเลี่ยงไม่ให้ยาสัมผัสตาและเยื่อบุ");
  });
  it.each(["Avoid contact with your doctor", "Avoid contact with eyes and the sample vial"])(
    "keeps a warning it cannot word completely: %s", warning => {
      expect(thai("Apply 1 g cream BID. " + warning)).toContain(warning);
    });
});

describe("course ends described by how a symptom changes", () => {
  it.each([
    ["Apply 1 g cream BID until the rash clears", /until (?:the )?rash clears/iu, "จนกว่าผื่นจะหาย"],
    ["Take 1 tablet daily until hives resolve", /until hives resolve/iu, "จะหาย"]
  ])("keeps the end and adds no date: %s", (source, en, th) => {
    const parsed = parseSig(source);
    expect(parsed.longText).toMatch(en);
    expect(thai(source)).toContain(th);
    expect(parsed.fhir[0].timing?.repeat?.boundsPeriod).toBeUndefined();
    expect(parsed.fhir[0].timing?.repeat?.boundsDuration).toBeUndefined();
  });
});

describe("routes and event times said once", () => {
  it("does not add a route phrase to Inhale", () => {
    const text = parseSig("Inhale 2 puffs twice daily").longText;
    expect(text).toMatch(/^Inhale 2 puffs/u);
    expect(text).not.toMatch(/via inhalation|by inhalation/iu);
  });

  it("keeps the treatment a dose comes before", () => {
    const source = "Take 1 tablet before peritoneal dialysis";
    expect(parseSig(source).longText).toMatch(/before peritoneal dialysis/iu);
  });
});

describe("one fact said once", () => {
  const label = (source: string, style: "long" | "short" = "long", locale = "en"): string =>
    formatSig(parseSig(source).meta.canonical.course!, style, { locale });

  it.each([
    ["Take 1 tablet every 3 hours while awake", "every 3 hours while awake", "ทุก 3 ชั่วโมง ขณะตื่น"],
    ["Take 1 tablet every 4 hours during waking hours", "every 4 hours during waking hours", "ทุก 4 ชั่วโมง ช่วงที่ตื่น"]
  ])("names the waking window once: %s", (source, en, th) => {
    const parsed = parseSig(source);
    expect(parsed.meta.canonical.clauses[0].schedule?.eventWindow).toEqual({ start: "WAKE", end: "HS" });
    expect(parsed.meta.canonical.clauses[0].leftovers).toEqual([]);
    for (const style of ["long", "short"] as const)
      expect(label(source, style).match(/wak(?:e|ing)/gu)).toHaveLength(1);
    expect(label(source)).toContain(en);
    expect(label(source, "long", "th")).toContain(th);
    expect(label(source, "long", "th").match(/ตื่น/gu)).toHaveLength(1);
  });

  it("keeps hours and during as ordinary words elsewhere", () => {
    expect(parseSig("Take 1 tablet at 08:00 and 20:00 for 48 hours").fhir[0].timing?.repeat?.timeOfDay)
      .toEqual(["08:00:00", "20:00:00"]);
  });

  it.each([
    ["Take half a tablet at bedtime if symptoms worsen", /as needed if symptoms worsen/u],
    ["Take 1 tablet as needed if pain persists", /as needed if pain persists/u],
    ["Take 1 tablet prn for pain", /as needed for pain/u]
  ])("gives a stated event IF and a symptom FOR: %s", (source, en) => {
    expect(label(source)).toMatch(en);
  });

  it.each(["en", "th"])("does not show a covered second dose as older directions (%s)", locale => {
    const parsed = parseSig("Take 1 tablet BID; take half a tablet at bedtime only if symptoms persist");
    const rows = JSON.parse(JSON.stringify(parsed.fhir));
    expect(formatSigBatch(rows, "long", { locale })).not.toMatch(/Current:|original directions|ปัจจุบัน:|ข้อความเดิม/u);
    expect(formatSigBatch(rows, "long", { locale })).toMatch(locale === "en" ? /only if symptoms persist/u : /เฉพาะเมื่อ/u);
  });

  it.each(["en", "th"])("words a wait between eyes as a gap, not a moving clock (%s)", locale => {
    const parsed = parseSig("Instill 1 drop right eye at 08:00, wait 5 minutes, then 2 drops left eye");
    for (const text of [formatSig(parsed.meta.canonical.course!, "long", { locale }),
      formatSigBatch(JSON.parse(JSON.stringify(parsed.fhir)), "long", { locale }),
      formatSig(JSON.parse(JSON.stringify(parsed.fhirNext)), "long", { locale })]) {
      expect(text).toContain(locale === "en" ? "5 minutes after the previous dose" : "หลังจากครั้งก่อนหน้า 5 นาที");
      expect(text).not.toMatch(/each time|แต่ละครั้ง/u);
    }
  });

  it.each([["1 po am", "MORN", /\bAM\b/u], ["1 po pm", "EVE", /\bPM\b/u]])(
    "names a day part once in the short label: %s", (source, event, code) => {
      expect(label(source, "short")).toContain(event);
      expect(label(source, "short")).not.toMatch(code);
    });
});
