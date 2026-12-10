import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions
} from "../src";

const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 20 };

function views(source: string, options?: ParseOptions) {
  const p = parseSig(source, options);
  expect(p.meta.canonical.course?.instruction).toBe(source);
  return [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]
    .map(value => JSON.parse(JSON.stringify(value)));
}

describe("fractional nominal complements", () => {
  it.each(["half a glass of water", "a quarter of a biscuit", "half of a Zorbix", "half a cup of milk",
    "half a glass of water if needed"])("keeps %s with its own noun and preserves the scheduled dose", note => {
    for (const input of views("Take 1 tablet daily and " + note + ".")) {
      const rows = importCanonicalCourse(input).stages.flatMap(g => g.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.[0].quantity?.value).toBe(1);
      expect(rows[0].asNeeded).not.toBe(true);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 1, unit: "tab", quantityKind: "scheduled" });
      for (const locale of ["en", "th"])
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase().split(note.toLowerCase())).toHaveLength(2);
    }
  });

  it("keeps a local clock off the drug and preserves the subsequent PRN", () => {
    const text = "Take 1 tablet at 08:00 and half a glass of water at 20:00 for 7 days then as needed.";
    for (const input of views(text)) {
      const rows = importCanonicalCourse(input).stages.flatMap(g => g.administrations);
      expect(rows.map(row => !!row.asNeeded)).toEqual([false, true]);
      expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([1, 1]);
      expect(nextDueDoses(input, query)).toEqual(Array.from({ length: 7 }, (_, i) => "2026-12-0" + (i + 1) + "T08:00:00+00:00"));
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase())
        .toContain("half a glass of water at 20:00");
      expect(() => calculateTotalUnits({ ...query, dosage: input, durationValue: 14, durationUnit: "d" }))
        .toThrow(/frequency|timing|dosing time/i);
    }
  });

  it.each(["Take 1 tablet daily and half of a tablet.", "Take 1 tablet daily and half a tabule.",
    "Take 1 tablet daily and half at bedtime.", "กิน 1 เม็ดตอนเช้าและครึ่งเม็ดก่อนนอน"])
  ("retains genuinely measured and elliptical doses in %s", source => {
    for (const input of views(source, { unitMap: { tabule: "tab" } })) {
      const rows = importCanonicalCourse(input).stages.flatMap(g => g.administrations);
      expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([1, 0.5]);
      expect(rows[1].amounts?.[0].quantity?.unit).toBe("tab");
    }
  });
});

describe("singular partitive complements", () => {
  it.each([
    ["half of one tablet", 0.5], ["half of 1 tablet", 0.5], ["half of one whole tablet", 0.5],
    ["a quarter of one tablet", 0.25], ["three quarters of one tablet", 0.75],
    ["1/2 of one tablet", 0.5], ["half of 1 tabule", 0.5]
  ] as const)("binds the entire measured nominal in %s", (phrase, value) => {
    const source = "Take " + phrase + " daily.", options = { unitMap: { tabule: "tab" } };
    const clause = parseSig(source, options).meta.canonical.clauses[0];
    expect(clause.evidence.filter(item => item.lexicalCategory === "dose").flatMap(item => item.spans)
      .map(span => span.text)).toEqual([phrase]);
    for (const input of views(source, options)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value, unit: "tab" });
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 3, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 3 * value, unit: "tab", quantityKind: "scheduled" });
      for (const locale of ["en", "th"])
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toContain(String(value));
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("preserves a local indication on an unregistered partitive while the daily tablet stays scheduled", () => {
    const note = "half of one glass of water if needed";
    for (const input of views("Take 1 tablet daily and " + note + ".")) {
      const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].asNeeded).not.toBe(true);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 3, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 3, unit: "tab", quantityKind: "scheduled" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase()).toContain(note);
    }
  });

  it("leaves a PRN successor unmeasured when the two actual amounts disagree", () => {
    const source = "Take 1 tablet at 08:00 and half of one tablet at 20:00 for 7 days then as needed.";
    for (const input of views(source)) {
      const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([1, 0.5, undefined]);
      expect(rows.map(row => !!row.asNeeded)).toEqual([false, false, true]);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 10.5, unit: "tab" });
      expect(() => calculateTotalUnits({ ...query, dosage: input, durationValue: 14, durationUnit: "d" })).toThrow();
    }
  });
});
