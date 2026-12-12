import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, projectCanonicalCourse, toFhirR5Dosages } from "../src";

function forms(result: ReturnType<typeof parseSig>) {
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)];
}

const week = {
  from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC",
  durationValue: 7, durationUnit: "d" as const,
  frequencyDefaults: {
    byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] },
    byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] }
  }
};

it("keeps both the procedural duration and recurrence while scheduling the tablet independently", () => {
  for (const [source, minutes, localCode, frequency] of [
    ["Leave on for 5 minutes twice daily and take 1 tablet daily", 5, "BID", 1],
    ["ทิ้งไว้ 5 นาทีวันละสองครั้งและรับประทาน 1 เม็ดวันละครั้ง", 5, "BID", 1],
    ["Leave on for 10 minutes once daily and take 1 tablet twice daily", 10, "QD", 2],
    ["Leave on for 5 minutes twice daily and take 1 tablet twice daily", 5, "BID", 2]
  ] as const) {
    for (const input of forms(parseSig(source))) {
      const course = importCanonicalCourse(input);
      expect(course.stages[0].administrations).toHaveLength(1);
      const member = course.stages[0].administrations[0];
      expect(member.syntax?.instructionGraph?.actions[0]).toMatchObject({
        predicate: { lemma: "leave" },
        args: [
          { role: "duration", quantity: { value: minutes, unit: "min" } },
          { role: "time", normalized: localCode }
        ]
      });
      expect(member.schedule?.recurrence).toMatchObject({ frequency, period: 1, periodUnit: "d" });
      expect(nextDueDoses(input, { ...week, limit: 2 })).toEqual(["2027-01-04T08:00:00+00:00",
        frequency === 1 ? "2027-01-05T08:00:00+00:00" : "2027-01-04T20:00:00+00:00"]);
      expect(calculateTotalUnits({ ...week, dosage: input })).toMatchObject({
        totalUnits: 7 * frequency, unit: "tab", quantityKind: "scheduled"
      });
    }
  }
});

it("expresses each instruction's own time in both languages", () => {
  for (const input of forms(parseSig("Leave on for 5 minutes twice daily and take 5 mL once daily"))) {
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Leave on for 5 minutes twice daily and take 5 mL orally once daily.");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toBe("ทิ้งไว้ 5 นาทีวันละ 2 ครั้ง และรับประทานครั้งละ 5 มิลลิลิตร วันละครั้ง.");
    expect(calculateTotalUnits({ ...week, dosage: input })).toMatchObject({ totalUnits: 35, unit: "mL" });
  }
});

it("respects a second duration head and refuses a missing medication frequency", () => {
  for (const input of forms(parseSig("Blow nose for 1 minute twice daily and take 1 tablet daily"))) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.syntax?.instructionGraph?.actions[0]?.args).toMatchObject([
      { role: "duration", quantity: { value: 1, unit: "min" } },
      { role: "time", normalized: "BID" }
    ]);
    expect(calculateTotalUnits({ ...week, dosage: input })).toMatchObject({ totalUnits: 7, unit: "tab" });
  }
  for (const input of forms(parseSig("Leave on for 5 minutes twice daily and take 1 tablet"))) {
    expect(() => calculateTotalUnits({ ...week, dosage: input }))
      .toThrow(expect.objectContaining({ code: "timing-required" }));
  }
});

it("keeps a preposed symptom as the indication and reports the daily maximum supply", () => {
  for (const input of forms(parseSig("If dizzy, leave on for 5 minutes twice daily and take 1 tablet daily"))) {
    const course = importCanonicalCourse(input);
    expect(course.stages[0].administrations[0].asNeeded).toBe(true);
    expect(projectCanonicalCourse(course).fhir[0].asNeededFor?.map(v => v.coding?.[0].code)).toEqual(["404640003"]);
    expect(calculateTotalUnits({ ...week, dosage: input })).toMatchObject({
      totalUnits: 7, unit: "tab", quantityKind: "maximum"
    });
  }
});

it("retains the measured predicate for both true and false evaluator outcomes", () => {
  for (const [guard, name, operation, value] of [["pulse < 60", "pulse", "lt", 60], ["SBP > 140", "sbp", "gt", 140]] as const) {
    const result = parseSig("If " + guard + ", leave on for 5 minutes twice daily and take 1 tablet daily");
    for (const input of forms(result)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.predicate).toMatchObject({ kind: "measurement", name, operation, value });
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(nextDueDoses(input, { ...week, limit: 1, evaluateCondition: () => false })).toEqual([]);
      for (const permitted of [false, true]) {
        expect(calculateTotalUnits({ ...week, dosage: input, evaluateCondition: () => permitted }))
          .toMatchObject({ totalUnits: permitted ? 7 : 0, unit: "tab", quantityKind: "scheduled" });
      }
    }
  }
});
