import { expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceRelation, calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const query = {
  orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
  durationUnit: FhirPeriodUnit.Day, durationValue: 1, limit: 2
};

for (const [relation, site, target, code] of [
  [AdviceRelation.Before, "around anus", /anus|ทวารหนัก/giu, "181262009"],
  [AdviceRelation.After, "around the eye", /eye|ตา/giu, "81745001"]
] as const) {
  it("keeps the selected amount, anatomical target and " + relation + " activity once per view", () => {
    const source = "Apply 1 mL " + site + " " + relation + " the clinic procedure BID";
    const p = parseSig(source);
    const clause = p.meta.canonical.clauses[0];
    const args = clause.instructionGraph!.actions[0].args;
    expect(args.filter(a => a.role === AdviceArgumentRole.Object)).toHaveLength(0);
    expect(args.filter(a => a.role === AdviceArgumentRole.Amount).map(a => a.text)).toEqual(["1 mL"]);
    const event = args.find(a => a.role === AdviceArgumentRole.Activity);
    expect(event).toMatchObject({ relation, text: "the clinic procedure",
      span: { start: source.indexOf("the clinic"), end: source.indexOf(" BID") } });
    expect(event?.coding).toBeUndefined();
    expect(clause.site?.spatialRelation?.targetCoding?.code).toBe(code);
    for (const view of [p.meta.canonical.course!, p.fhir, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const input = structuredClone(view);
      expect(importCanonicalCourse(input).instruction).toBe(source);
      expect(nextDueDosesDetailed(input, query).map(d => d.time.slice(11, 16))).toEqual(["08:00", "20:00"]);
      expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: 2, unit: "mL" });
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text.match(target)).toHaveLength(1);
        expect(text.match(/the clinic procedure/giu)).toHaveLength(1);
        expect(text).toContain(locale === "en" ? relation : relation === AdviceRelation.After ? "หลัง" : "ก่อน");
      }
    }
  });
}

it("retains an independent product inside the measured object", () => {
  const source = "Apply 1 g special gel around the eye after washing twice daily";
  const parsed = parseSig(source);
  expect(parsed.longText).toContain("special gel");
  expect(parsed.meta.canonical.clauses[0].instructionGraph!.actions[0].args.some(arg =>
    arg.role === AdviceArgumentRole.Object && arg.text.includes("special gel"))).toBe(true);
});

it("keeps the administration site out of the washing activity in natural wording", () => {
  const source = "Apply 1 mL around the eye after washing BID";
  const p = parseSig(source);
  expect(p.meta.canonical.clauses[0].schedule?.activityTiming?.[0].activity.text).toBe("washing");
  for (const view of [p.meta.canonical.course!, p.fhir, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    const input = structuredClone(view);
    for (const [locale, site, event] of [
      ["en", "around the eye", "after washing"], ["th", "บริเวณรอบตา", "หลังการล้าง"]
    ] as const) {
      const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
      expect(text.split(site)).toHaveLength(2);
      expect(text.split(event)).toHaveLength(2);
      expect(text.indexOf(site)).toBeLessThan(text.indexOf(event));
      const trailing = formatSig(input, "long", { locale, realizationMode: "normalized", sitePlacement: "trailing" });
      expect(trailing.indexOf(event)).toBeGreaterThan(-1);
      expect(trailing.indexOf(site)).toBeGreaterThan(trailing.indexOf(event));
    }
  }
});
