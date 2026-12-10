import { describe, expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

function views(source: string, options?: ParseOptions) {
  const parsed = parseSig(source, options);
  expect(parsed.meta.canonical.course?.instruction).toBe(source);
  return [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]
    .map(value => JSON.parse(JSON.stringify(value)));
}

const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 1 };

describe("PRN time complements", () => {
  it.each([
    ["Take 1 tablet as needed at bedtime.", "HS", "22:00"],
    ["Take 1 tablet PRN at 22:00.", undefined, "22:00"],
    ["Take 1 tablet as needed before breakfast.", "ACM", "07:30"],
    ["Take 1 tablet as needed 30 minutes before breakfast.", "ACM", "07:30"],
    ["Take 1 tablet prn after dinner.", "PCV", "19:00"],
    ["Take 1 tablet if needed in the morning.", "MORN", "08:00"],
    ["กิน 1 เม็ด เมื่อจำเป็น ก่อนนอน", "HS", "22:00"],
    ["กิน 1 เม็ด เมื่อจำเป็น เวลา 22:00", undefined, "22:00"]
  ] as const)("preserves the original time and no false indication in %s", (source, anchor, time) => {
    for (const input of views(source)) {
      const rows = importCanonicalCourse(input).stages.flatMap(g => g.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].asNeeded).toBe(true);
      expect(rows[0].syntax?.prn?.reason).toBeUndefined();
      if (anchor) expect(rows[0].schedule?.recurrence?.anchors).toEqual([anchor]);
      if (source.includes("30 minutes")) expect(rows[0].schedule?.recurrence?.offset).toBe(30);
      expect(nextDueDoses(input, query)).toEqual(["2026-12-01T" + time + ":00+00:00"]);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 1, unit: "tab", quantityKind: "maximum" });
    }
  });

  it("keeps a bounded course without inventing a frequency or indication", () => {
    for (const input of views("Take 1 tablet as needed for 7 days.")) {
      const row = importCanonicalCourse(input).stages[0].administrations[0];
      expect(row.asNeeded).toBe(true);
      expect(row.syntax?.prn?.reason).toBeUndefined();
      expect(row.schedule?.recurrence?.courseLength?.value).toBe(7);
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage: input, durationValue: 7, durationUnit: "d" }))
        .toThrow(/frequency|timing|dosing time/i);
    }
  });

  it.each(["night sweats", "morning sickness", "at rest", "after breakfast"])("preserves the registered indication %s", reason => {
    const coding = { system: "urn:clinic", code: "ZZ" };
    for (const input of views("Take 1 tablet as needed for " + reason + ".", { prnReasonMap: { [reason]: { text: reason, coding } } })) {
      const row = importCanonicalCourse(input).stages[0].administrations[0];
      expect(row.asNeeded).toBe(true);
      expect(row.syntax?.prn?.reason).toMatchObject({ text: reason, coding });
      expect(nextDueDoses(input, query)).toEqual([]);
    }
  });

  it.each(["for pain at bedtime", "at bedtime for pain", "for pain in the morning"])("keeps just the indication in %s", phrase => {
    for (const input of views("Take 1 tablet as needed " + phrase + ".")) {
      const row = importCanonicalCourse(input).stages[0].administrations[0];
      expect(row.syntax?.prn?.reason?.text).toBe("pain");
      expect(row.schedule?.recurrence?.anchors).toEqual([phrase.includes("morning") ? "MORN" : "HS"]);
    }
  });
});
