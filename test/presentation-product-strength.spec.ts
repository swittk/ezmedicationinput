import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses,
  nextDueDosesDetailed, parseSig } from "../src";

const twice = " twice daily";
const lead = "Take 1 tablet of ";
const thai = "รับประทาน 1 เม็ด ";
const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
  timeZone: "UTC", limit: 2 };

function check(source: string, strength: string, amount = 1, unit = "tab") {
  const parsed = parseSig(source);
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  for (const dosage of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
    const saved = structuredClone(dosage);
    const course = importCanonicalCourse(dosage);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].amounts).toMatchObject([{ quantity: { value: amount, unit } }]);
    const times = ["08", "20"].map(hour => "2027-01-01T" + hour + ":00:00+00:00");
    expect(nextDueDoses(dosage, query)).toEqual(times);
    expect(nextDueDosesDetailed(dosage, query).map(item => item.time)).toEqual(times);
    expect(calculateTotalUnits({ ...query, dosage, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 4 * amount, unit });
    for (const locale of ["en", "th"]) {
      for (const size of ["long", "short"] as const) {
        const label = formatSig(dosage, size, { locale, realizationMode: "normalized" });
        expect(label.split(strength)).toHaveLength(2);
      }
    }
    expect(dosage).toStrictEqual(saved);
  }
}

it("retains the administered tablet separately from ingredient strength", () => {
  check(lead + "500 mg" + twice, "500 mg");
  check("Take 2 tablets of 250 mg" + twice, "250 mg", 2);
});

it("preserves the individual ingredient amounts across slash spacing", () => {
  for (const products of ["500 mg/125 mg", "500 mg / 125 mg", "500mg/125mg"])
    check(lead + products + twice, products);
});

it("retains the source components of a combined strength with a common unit", () => {
  check(lead + "500/125 mg" + twice, "500/125 mg");
});

it("keeps a parenthesized mass on its tablet", () => {
  check("Take 1 tablet (500 mg)" + twice, "500 mg");
  check("Take 1 tablet (500 mg/125 mg)" + twice, "500 mg/125 mg");
});

it("assigns a concentration to the liquid while preserving the measured volume", () => {
  for (const strength of ["125 mg/5 mL", "125 mg / 5 mL"])
    check("Take 5 mL of " + strength + twice, strength, 5, "mL");
});

it("preserves Thai strengths with dotted mass units and explicit counts", () => {
  check(thai + "(500 มก./125 มก.) วันละ 2 ครั้ง", "500 มก./125 มก.");
  check(thai + "ขนาด 500 มก. วันละ 2 ครั้ง", "500 มก.");
});

it("retains a fractional dose count when its product strength is explicit", () => {
  check("Take 1/2 tablet of 500 mg" + twice, "500 mg", 0.5);
});

it("keeps a product qualifier on the same administration without a phase cue", () => {
  const p = parseSig(lead + "500 mg/125 mg" + twice);
  for (const dose of [p.meta.canonical.course!, JSON.parse(JSON.stringify(p.fhir)), JSON.parse(JSON.stringify(p.fhirNext))]) {
    for (const locale of ["en", "th"]) {
      const label = formatSig(dose, "short", { locale, realizationMode: "normalized" });
      expect(label).toContain(locale === "en" ? "(Product strength 500 mg/125 mg)" : "(ความแรง 500 mg/125 mg)");
      expect(label).not.toMatch(/\bthen\b|จากนั้น/iu);
    }
  }
});

it("lets an intervening strength modify the counted presentation after a numeral", () => {
  check("Take 1 500 mg tablet" + twice, "500 mg");
  check("Take 2 250 mg tablets" + twice, "250 mg", 2);
});

it("keeps a written count and compound strength on the same unit", () => {
  check("Take one 500 mg tablet" + twice, "500 mg");
  check("Take two 250 mg tablets" + twice, "250 mg", 2);
  check("Take one 500 mg/125 mg tablet" + twice, "500 mg/125 mg");
});

it("keeps a liquid dose separate from ingredients sharing a mass unit", () => {
  check("Take 5 mL (400/57 mg/5 mL)" + twice, "400/57 mg/5 mL", 5, "mL");
  check("Take 2.5 mL of 400 / 57 mg / 5 mL" + twice, "400 / 57 mg / 5 mL", 2.5, "mL");
  check("รับประทาน 5 มิลลิลิตร (400/57 มก./5 มล.) วันละ 2 ครั้ง", "400/57 มก./5 มล.", 5, "mL");
});

it("keeps a dotted ingredient unit inside the full measured strength", () => {
  check("รับประทาน 5 มล. (400/57 มก./5 มล.) วันละ 2 ครั้ง", "400/57 มก./5 มล.", 5, "mL");
  check("รับประทาน 2.5 มิลลิลิตร ขนาด 125 มก./5 มล. วันละ 2 ครั้ง", "125 มก./5 มล.", 2.5, "mL");
  check(thai + "ขนาด 400 มก./57 มก. วันละ 2 ครั้ง", "400 มก./57 มก.");
});
