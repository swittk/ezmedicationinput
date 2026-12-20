import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, projectCanonicalCourse, toFhirR5Dosages } from "../src";

function views(result: ReturnType<typeof parseSig>) {
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)];
}

const week = {
  from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", durationValue: 7, durationUnit: "d" as const,
  frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } }
};

it("keeps the preposed indication on the dose after the conjoined preparation", () => {
  const parsed = parseSig("If dizzy, shake well twice daily and take 5 mL once daily");
  for (const input of views(parsed)) {
    const course = importCanonicalCourse(input);
    const member = course.stages[0].administrations[0];
    expect(member.syntax?.instructionGraph?.actions.map(action => action.predicate.lemma)).toEqual(["shake", "take"]);
    expect(member.asNeeded).toBe(true);
    expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(projectCanonicalCourse(course).fhir[0].asNeededFor?.map(reason => reason.coding?.[0].code)).toEqual(["404640003"]);
    expect(calculateTotalUnits({ ...week, dosage: input })).toMatchObject({
      totalUnits: 35, unit: "mL", quantityKind: "maximum"
    });
  }
});

it("keeps the pulse and blood pressure thresholds out of the administered amount", () => {
  for (const [guard, name, operation, value] of [
    ["pulse < 60", "pulse", "lt", 60],
    ["SBP > 140", "sbp", "gt", 140]
  ] as const) {
    const parsed = parseSig("If " + guard + ", shake well twice daily and take 5 mL once daily");
    for (const input of views(parsed)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.predicate).toMatchObject({ kind: "measurement", name, operation, value });
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
      expect(nextDueDoses(input, { ...week, limit: 1, evaluateCondition: () => false })).toEqual([]);
      for (const permitted of [false, true]) {
        expect(calculateTotalUnits({ ...week, dosage: input, evaluateCondition: () => permitted }))
          .toMatchObject({ totalUnits: permitted ? 35 : 0, unit: "mL", quantityKind: "scheduled" });
      }
    }
  }
});

it("keeps dizziness as a guard when pain is the explicit as-needed indication", () => {
  const parsed = parseSig("If dizzy, shake well twice daily and take 5 mL once daily as needed for pain");
  for (const input of views(parsed)) {
    const course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
    expect(member.predicate).toMatchObject({ kind: "state", name: "dizzy", expected: true });
    expect(member.asNeeded).toBe(true);
    expect(projectCanonicalCourse(course).fhir[0].asNeededFor?.map(reason => reason.coding?.[0].code)).toEqual(["22253000"]);
    for (const permitted of [false, true]) {
      expect(calculateTotalUnits({ ...week, dosage: input, evaluateCondition: () => permitted }))
        .toMatchObject({ totalUnits: permitted ? 35 : 0, unit: "mL", quantityKind: "maximum" });
    }
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("as needed for pain only if dizziness");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toContain("ใช้เมื่อปวด เฉพาะเมื่อ เวียนศีรษะ");
  }
});

it("keeps a separate daily dose independent of the preceding guarded preparation", () => {
  for (const source of ["If dizzy, shake well twice daily. Take 5 mL once daily.",
    "If dizzy, shake well twice daily; take 5 mL once daily"]) {
    for (const input of views(parseSig(source))) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.predicate).toBeUndefined();
      expect(member.asNeeded).not.toBe(true);
      expect(member.amounts).toMatchObject([{ quantity: { value: 5, unit: "mL" } }]);
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      const graph = member.syntax?.instructionGraph;
      expect(graph?.actions[0]).toMatchObject({ predicate: { lemma: "shake" },
        args: expect.arrayContaining([expect.objectContaining({ role: "time", text: "twice daily" })]) });
      expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0,
        condition: expect.objectContaining({ coding: expect.objectContaining({ code: "404640003" }) }) }));
      expect(calculateTotalUnits({ ...week, dosage: input, evaluateCondition: () => false }))
        .toMatchObject({ totalUnits: 35, unit: "mL", quantityKind: "scheduled" });
    }
  }
});
