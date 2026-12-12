import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, parseSig, projectCanonicalCourse, toFhirR5Dosages } from "../src";

function views(result: ReturnType<typeof parseSig>) {
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)];
}

const week = {
  from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", durationValue: 7, durationUnit: "d" as const,
  frequencyDefaults: { byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] }, byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } }
};

it("keeps each frequency on the action that carries it in either order", () => {
  for (const [source, code, frequency] of [
    ["Rinse mouth twice daily and take 5 mL once daily", "BID", 1],
    ["Rinse mouth once daily and take 5 mL twice daily", "QD", 2],
    ["Rinse mouth twice daily and take 5 mL twice daily", "BID", 2]
  ] as const) {
    for (const input of views(parseSig(source))) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.schedule?.recurrence).toMatchObject({ frequency, period: 1, periodUnit: "d" });
      expect(member.syntax?.instructionGraph?.actions[0]).toMatchObject({
        predicate: { lemma: "rinse_mouth" }, args: [{ role: "time", normalized: code }]
      });
      expect(calculateTotalUnits({ ...week, dosage: input })).toMatchObject({
        totalUnits: 35 * frequency, unit: "mL", quantityKind: "scheduled"
      });
    }
  }
});

it("keeps the fronted indication while the rinse owns the first cadence in English and Thai", () => {
  for (const source of ["If dizzy, rinse mouth twice daily and take 5 mL once daily",
    "ถ้าเวียนศีรษะ ให้บ้วนปากวันละสองครั้งและรับประทาน 5 มิลลิลิตรวันละครั้ง"]) {
    for (const input of views(parseSig(source))) {
      const course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
      expect(member.asNeeded).toBe(true);
      expect(projectCanonicalCourse(course).fhir[0].asNeededFor?.map(reason => reason.coding?.[0].code)).toEqual(["404640003"]);
      expect(member.syntax?.instructionGraph?.actions[0].args).toMatchObject([{ role: "time", normalized: "BID" }]);
      expect(calculateTotalUnits({ ...week, dosage: input })).toMatchObject({
        totalUnits: 35, unit: "mL", quantityKind: "maximum"
      });
    }
  }
});

it("keeps a preposed pulse threshold distinct from the one-tablet dose", () => {
  const parsed = parseSig("If pulse < 60, rinse mouth twice daily and take 1 tablet daily");
  for (const input of views(parsed)) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.predicate).toMatchObject({ kind: "measurement", name: "pulse", operation: "lt", value: 60 });
    expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    for (const permitted of [false, true]) {
      expect(calculateTotalUnits({ ...week, dosage: input, evaluateCondition: () => permitted }))
        .toMatchObject({ totalUnits: permitted ? 7 : 0, unit: "tab" });
    }
  }
});

it("keeps the course of the rinse separate from the medication course", () => {
  const parsed = parseSig("If dizzy, rinse mouth twice daily for 5 days and take 5 mL once daily");
  for (const input of views(parsed)) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "time", normalized: "BID" }, { role: "duration", quantity: { value: 5, unit: "d" } }
    ]);
    expect(calculateTotalUnits({ ...week, dosage: input })).toMatchObject({ totalUnits: 35, unit: "mL" });
  }
});

it("refuses a fixed supply when only the preceding rinse has a cadence", () => {
  for (const input of views(parseSig("Rinse mouth twice daily and take 5 mL"))) {
    expect(() => calculateTotalUnits({ ...week, dosage: input }))
      .toThrow(expect.objectContaining({ code: "timing-required" }));
  }
});

it("preserves a prior dose and both explicitly measured administrations", () => {
  for (const [source, totalUnits] of [
    ["Use 10 mL, rinse mouth twice daily", 140],
    ["Rinse mouth 10 mL twice daily and take 5 mL once daily", 175]
  ] as const) {
    for (const input of views(parseSig(source))) {
      expect(calculateTotalUnits({ ...week, dosage: input })).toMatchObject({ totalUnits, unit: "mL" });
    }
  }
});

it("keeps the caller's registered action and local frequency beside an independent medication", () => {
  const parsed = parseSig("If dizzy, rill twice daily and take 5 mL once daily", {
    instructionActionMap: {
      rill: { code: "rill", semanticClass: "cleanse", display: "Rill", i18n: { th: "กลั้ว" },
        procedural: true, argumentParser: "amount-duration", realizer: "amount-duration", acceptsAmount: true, definesDose: true }
    }
  });
  for (const input of views(parsed)) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.syntax?.instructionGraph?.actions[0]).toMatchObject({
      predicate: { lemma: "rill" }, args: [{ role: "time", normalized: "BID" }]
    });
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("กลั้ว");
    expect(calculateTotalUnits({ ...week, dosage: input })).toMatchObject({
      totalUnits: 35, unit: "mL", quantityKind: "maximum"
    });
  }
});
