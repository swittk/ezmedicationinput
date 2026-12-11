import { describe, expect, it } from "vitest";
import { FhirDayOfWeek, FhirPeriodUnit, formatSig, importCanonicalCourse, toDosageDetails, type FhirDosage } from "../src/index";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
function wireViews(row: FhirDosage) {
  return [importCanonicalCourse(fresh([row])), fresh([row]), fresh(toDosageDetails([fresh(row)]))];
}

function expectPositiveWeekdays(en: string, th: string, style: "short" | "long") {
  const [days] = en.split(/\bexcept\b/iu), [thaiDays] = th.split("ยกเว้น");
  for (const day of style === "short" ? ["Mon", "Tue", "Wed", "Thu", "Fri"]
    : ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]) expect(days).toContain(day);
  for (const day of ["จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์"]) expect(thaiDays).toContain(day);
  expect(days).not.toMatch(/\b(?:sat(?:urday)?|sun(?:day)?)s?\b/iu);
  expect(thaiDays).not.toMatch(/เสาร์|อาทิตย์/u);
}

function expectWeekendExclusion(en: string, th: string) {
  expect(en.split(/\bexcept\b/iu).slice(1)).toEqual([expect.stringMatching(/^\s*Saturday and Sunday\.?$/u)]);
  expect(th.split("ยกเว้น").slice(1)).toEqual([expect.stringMatching(/^\s*วันเสาร์\s*และ\s*วันอาทิตย์\.?$/u)]);
}

describe("FULL622901 weekly clock observation", () => {
  it("B11 retains the weekly weekday clock without an authored frequency", () => {
    const row: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { period: 1, periodUnit: FhirPeriodUnit.Week,
        dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Tuesday, FhirDayOfWeek.Wednesday, FhirDayOfWeek.Thursday, FhirDayOfWeek.Friday],
        timeOfDay: ["08:00:00"] } },
      extension: [{ url: "urn:ezmedicationinput:StructureDefinition:medication-excluded-weekdays",
        extension: [{ url: "day", valueCode: "sat" }, { url: "day", valueCode: "sun" }] }]
    };
    for (const input of wireViews(row)) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.schedule?.recurrence).toMatchObject({
        period: 1, periodUnit: "wk", clocks: ["08:00:00"], dayOfWeek: ["mon", "tue", "wed", "thu", "fri"]
      });
      expect(member.schedule?.recurrence?.frequency).toBeUndefined();
      expect(member.excludedWeekdays).toEqual(["sat", "sun"]);
      for (const style of ["short", "long"] as const) {
        const en = formatSig(input, style, { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, style, { locale: "th", realizationMode: "normalized" });
        expect(en).toMatch(style === "short" ? /08:00/u : /8:00 am/u);
        expect(th).toContain("08:00");
        expectPositiveWeekdays(en, th, style);
        expectWeekendExclusion(en, th);
      }
      expect(input).toStrictEqual(before);
    }
  });
});
