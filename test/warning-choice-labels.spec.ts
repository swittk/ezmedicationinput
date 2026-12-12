import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function check(source: string, expected: [string, string], recipients: string[][]): void {
  const p = parseSig(source);
  for (const value of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const input = structuredClone(value);
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(2);
    expect(members[0].choice?.groupId).toBeTruthy();
    expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
    expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
    expect(members.map(row => row.syntax?.instructionGraph?.actions
      .filter(a => a.polarity === "negate").map(a => a.predicate.lemma) ?? [])).toEqual(recipients);
    for (const [index, locale] of ["en", "th"].entries()) {
      const opts = { locale, realizationMode: "normalized" } as const;
      expect(formatSig(input, "long", opts)).toBe(expected[index]);
      expect(formatSig(input, "short", opts)).toBe(index === 0
        ? "Choose one: 1 tab PO 1x/d or 2 tab PO 1x/d."
        : "เลือกอย่างใดอย่างหนึ่ง: 1 เม็ด PO วันละครั้ง หรือ 2 เม็ด PO วันละครั้ง.");
    }
    expect(input).toEqual(value);
  }
}

it("keeps each complete dose and its warning on the same side of the choice", () => {
  for (const source of [
    "Take 1 tablet daily; do not crush; or take 2 tablets daily",
    "รับประทาน 1 เม็ด วันละครั้ง; ห้ามบด; หรือรับประทาน 2 เม็ด วันละครั้ง"
  ]) check(source, [
    "Choose one: (Take 1 tablet orally once daily. Do not crush) or (Do not crush. Take 2 tablets orally once daily).",
    "เลือกอย่างใดอย่างหนึ่ง: (รับประทานครั้งละ 1 เม็ด วันละครั้ง. ห้ามบด) หรือ (ห้ามบด. รับประทานครั้งละ 2 เม็ด วันละครั้ง)."
  ], [["crush"], ["crush"]]);
});

it("keeps a measured warning within the alternative that owns it", () => {
  check("Take 1 tablet daily; do not crush or chew 1 tablet; or take 2 tablets daily", [
    "Choose one: (Take 1 tablet orally once daily. Do not crush; do not chew 1 tablet) or Take 2 tablets orally once daily.",
    "เลือกอย่างใดอย่างหนึ่ง: (รับประทานครั้งละ 1 เม็ด วันละครั้ง. ห้ามบด; ห้ามเคี้ยว 1 เม็ด) หรือ รับประทานครั้งละ 2 เม็ด วันละครั้ง."
  ], [["crush", "chew"], []]);
});

it("retains the ordinary preview when neither alternative has a separate warning", () => {
  check("Take 1 tablet daily or take 2 tablets daily.", [
    "Choose one: Take 1 tablet orally once daily or Take 2 tablets orally once daily.",
    "เลือกอย่างใดอย่างหนึ่ง: รับประทานครั้งละ 1 เม็ด วันละครั้ง หรือ รับประทานครั้งละ 2 เม็ด วันละครั้ง."
  ], [[], []]);
});

it("shows a shared preparation warning once without removing it from the selected administrations", () => {
  const p = parseSig("Pour 2 mL into the palm, then rinse with water and apply to the wound after use " +
    "or apply to the scalp before use. Do not douche the vagina.");
  for (const value of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const input = structuredClone(value);
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members.map(row => Boolean(row.choice))).toEqual([false, true, true]);
    for (const member of members) {
      const warnings = member.syntax?.instructionGraph?.actions.filter(a => a.polarity === "negate");
      expect(warnings?.map(a => a.predicate.lemma)).toEqual(["douche"]);
    }
    for (const [locale, warning] of [["en", "Do not douche the vagina"], ["th", "ห้ามสวนล้างช่องคลอด"]]) {
      const label = formatSig(input, "long", { locale, realizationMode: "normalized" });
      expect(label.split(warning)).toHaveLength(2);
    }
    expect(input).toEqual(value);
  }
});
