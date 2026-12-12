import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";
import { lexInput } from "../src/lexer/lex";

const query = { from: "2026-10-21T01:00:00Z", orderedAt: "2026-10-21T01:00:00Z",
  timeZone: "UTC", limit: 30, durationValue: 7, durationUnit: FhirPeriodUnit.Day };

describe("measured instructions at a segmented script boundary", () => {
  it.each(["กิน 2เม็ดเช้า, 3เม็ดเย็น 1 สัปดาห์", "กิน 2 เม็ดเช้า, 3 เม็ดเย็น 1 สัปดาห์"])(
    "retains both doses for one week in %s", source => {
      const p = parseSig(source, { locale: "th" });
      for (const view of [p.meta.canonical.course!, p.fhir, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
        const detached = structuredClone(view);
        expect(importCanonicalCourse(detached).instruction).toBe(source);
        const due = nextDueDosesDetailed(detached, query);
        expect(due).toHaveLength(14);
        for (let i = 0; i < due.length; i++) {
          expect(due[i].time.slice(11, 16)).toBe(i % 2 ? "19:00" : "08:00");
          expect(due[i].administration.amounts?.[0].quantity).toMatchObject({ value: i % 2 ? 3 : 2, unit: "tab" });
        }
        expect(calculateTotalUnits({ dosage: detached, ...query })).toMatchObject({ totalUnits: 35, unit: "tab" });
      }
    });

  it.each([["1/2", 0.5], [".5", 0.5], ["1.5", 1.5]] as const)("keeps the whole numeral %s", (number, value) => {
    const source = "กิน " + number + "เม็ดหลังอาหาร";
    const p = parseSig(source, { locale: "th" });
    expect(p.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value, unit: "tab" });
    expect(p.longText).toContain("หลังอาหาร");
    for (const token of lexInput(source))
      expect(token.sourceText).toBe(source.slice(token.sourceStart, token.sourceEnd));
  });

  it("counts the written drop once per eye at each administration", () => {
    const p = parseSig("หยอด 1หยดตาทั้งสองข้างวันละ 2 ครั้ง", { locale: "th" });
    for (const dosage of [p.meta.canonical.course!, p.fhir, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 1 })).toMatchObject({ totalUnits: 4, unit: "drop" });
    }
  });

  it.each(["กิน 22เกจ", "กิน 1/0เม็ดเช้า", "กิน 1/2/3เม็ดเช้า", "กิน 1อันก่อนอาหาร", "กิน 2ห้องเช้า"])(
    "does not infer a measured dose from %s", source => {
      for (const row of parseSig(source, { locale: "th" }).fhir) {
        expect(row.doseAndRate?.[0].doseQuantity).toBeUndefined();
        expect(row.timing?.repeat?.when).toBeUndefined();
      }
    });
});
