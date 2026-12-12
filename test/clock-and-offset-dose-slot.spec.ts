import { describe, expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, formatSig, importCanonicalCourse, nextDueDoses,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

describe("clock and offset on one withholding nominal", () => {
  const schedules = [
    ["English", "Take 1 tablet at 08:00 and 2 tablets 30 minutes before breakfast. If dizzy, ",
      "hold the 08:00 dose 30 minutes before breakfast.", "hold the 08:00 dose and the dose 30 minutes before breakfast."],
    ["Thai", "รับประทาน 1 เม็ด เวลา 08:00 และ 2 เม็ด 30 นาทีก่อนอาหารเช้า ถ้าเวียนศีรษะ ",
      "งดยามื้อ 08:00 30 นาทีก่อนอาหารเช้า", "งดยามื้อ 08:00 และมื้อ 30 นาทีก่อนอาหารเช้า"]
  ] as const;
  function forms(source: string) {
    const parsed = parseSig(source);
    return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]
      .map(x => JSON.parse(JSON.stringify(x)));
  }
  function query(CM: string, dizzy: boolean) {
    return { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
      durationValue: 1, durationUnit: "d" as const, limit: 2, eventClock: { CM },
      evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
        evaluateMedicationCondition(condition, { dizzy, dizziness: dizzy, เวียนศีรษะ: dizzy }) };
  }
  it.each(schedules)("requires both qualifiers on one %s dose head", (_, schedule, nominal) => {
    for (const input of forms(schedule + nominal)) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(2);
      expect(members.every(m => !m.predicate)).toBe(true);
      const targets = members.filter(m => m.conditionAllocationUnresolved).map(m => m.conditionTarget);
      expect(targets).toHaveLength(1);
      expect(targets[0]).toMatchObject({ timeOfDay: ["08:00:00"], when: ["ACM"], offset: 30 });
      expect(targets[0]?.members).toBeUndefined();
      expect(targets[0]?.durationBounded).toBeUndefined();
      const label = (locale: string) => formatSig(input, "long", { locale, realizationMode: "normalized" });
      expect(label("en")).toContain("the 08:00 dose 30 minutes before breakfast");
      expect(label("th")).toMatch(/มื้อ\s*08:00.*30 นาทีก่อนอาหารเช้า/u);
      for (const breakfast of ["08:00", "08:30"]) {
        const clear = query(breakfast, false), active = query(breakfast, true);
        expect(calculateTotalUnits({ ...clear, dosage: input }).totalUnits).toBe(3);
        expect(nextDueDoses(input, clear).map(value => value.slice(11, 16)))
          .toEqual([breakfast === "08:00" ? "07:30" : "08:00", "08:00"]);
        const unresolved = expect.objectContaining({ code: "condition-allocation-unresolved" });
        expect(() => calculateTotalUnits({ ...active, dosage: input })).toThrowError(unresolved);
        expect(() => nextDueDoses(input, active)).toThrowError(unresolved);
        expect(() => nextDueDosesDetailed(input, active)).toThrowError(unresolved);
      }
    }
  });
  it.each(schedules)("keeps distinct %s dose heads as a union", (_, schedule, __, pair) => {
    for (const input of forms(schedule + pair)) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(2);
      expect(members.every(m => m.predicate?.kind === "not" && !m.conditionAllocationUnresolved)).toBe(true);
      const clear = query("08:00", false), active = query("08:00", true);
      expect(calculateTotalUnits({ ...clear, dosage: input }).totalUnits).toBe(3);
      expect(calculateTotalUnits({ ...active, dosage: input }).totalUnits).toBe(0);
      expect(nextDueDoses(input, active)).toEqual([]);
      expect(nextDueDosesDetailed(input, active)).toEqual([]);
    }
  });
});
