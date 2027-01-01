import { describe, expect, it } from "vitest";
import { formatSig, parseSig } from "../src";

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

  it.each(["Avoid contact with your doctor", "Avoid contact with eyes and mucous membranes"])(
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
