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
