import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const start = "2026-11-02T00:00:00+07:00";
const query = { orderedAt: start, from: start, timeZone: "Asia/Bangkok", limit: 40 };

describe("conjunction before a sequencer", () => {
  const expected: string[] = [];
  for (let day = 2; day <= 15; day++) {
    const date = "2026-11-" + (day < 10 ? "0" : "") + day;
    expected.push(date + "T08:00:00+07:00");
    if (day < 9) expected.push(date + "T20:00:00+07:00");
  }
  it.each([
    "Take 1 tablet at 08:00 and 20:00 for 7 days, and then take 1 tablet at 08:00 for 7 days.",
    "Take 1 tablet at 08:00 and 20:00 for 7 days; after that take 1 tablet at 08:00 for 7 days.",
    "Take 1 tabule at 08:00 and 20:00 for 7 days and then take 1 tabule at 08:00 for 7 days.",
    "กิน 1 เม็ด เวลา 08:00 และ 20:00 นาน 7 วัน และจากนั้น กิน 1 เม็ด เวลา 08:00 นาน 7 วัน"
  ])("preserves all twenty-one times and the seven-day cutover in %s", source => {
    const p = parseSig(source, source.includes("tabule") ? { unitMap: { tabule: "tab" } } : undefined);
    for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const input = JSON.parse(JSON.stringify(view)), saved = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      expect(course.instruction).toBe(source);
      expect(course.stages.map(stage => stage.administrations.map(member => member.schedule?.recurrence?.clocks)))
        .toEqual([[["08:00:00", "20:00:00"]], [["08:00:00"]]]);
      expect(nextDueDoses(input, query)).toEqual(expected);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 21, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 21, unit: "tab", quantityKind: "scheduled" });
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text.split(locale === "en" ? "Then take" : "จากนั้นรับประทาน")).toHaveLength(2);
      }
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it.each([" and then ", " after that ", ", and then ", "; after that "])(
    "keeps the initial amount and onset separate across %s", connector => {
      const p = parseSig("Take 1 tablet now" + connector + "take 2 tablets daily.");
      for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
        const input = JSON.parse(JSON.stringify(view)), course = importCanonicalCourse(input);
        expect(course.stages.map(stage => stage.administrations.map(member => member.amounts?.[0].quantity?.value)))
          .toEqual([[1], [2]]);
        expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual([
          "2026-11-02T00:00:00+07:00", "2026-11-02T09:00:00+07:00", "2026-11-03T09:00:00+07:00"
        ]);
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toBe("Take 1 tablet orally immediately. Then take 2 tablets orally once daily.");
      }
    });

  it.each(["meal", "procedure", "unknown visit"])("preserves the longer after that %s modifier", noun => {
    const p = parseSig("Take 1 tablet after that " + noun + ".");
    for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const input = JSON.parse(JSON.stringify(view));
      expect(importCanonicalCourse(input).stages).toHaveLength(1);
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase())
        .toContain("after that " + noun);
    }
  });
});
