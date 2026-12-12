import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function views(result: ReturnType<typeof parseSig>) {
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)];
}

const week = {
  from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", durationValue: 7, durationUnit: "d" as const,
  frequencyDefaults: { byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] }, byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } }
};

it("keeps the selected substance and each action’s own frequency", () => {
  for (const [source, cadence, totalUnits] of [
    ["Rinse mouth with water twice daily and take 5 mL once daily", "BID", 35],
    ["Rinse mouth with water once daily and take 5 mL twice daily", "QD", 70],
    ["บ้วนปากด้วยน้ำวันละสองครั้งและรับประทาน 5 มิลลิลิตรวันละครั้ง", "BID", 35]
  ] as const) {
    for (const input of views(parseSig(source))) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.syntax?.instructionGraph?.actions[0]).toMatchObject({
        predicate: { lemma: "rinse_mouth" },
        args: [{ role: "substance", normalized: "water", relation: "with" }, { role: "time", normalized: cadence }]
      });
      expect(calculateTotalUnits({ ...week, dosage: input })).toMatchObject({ totalUnits, unit: "mL", quantityKind: "scheduled" });
    }
  }
});

it("keeps the governed meal distinct from the independent frequency on the same action", () => {
  for (const input of views(parseSig("Rinse mouth after breakfast twice daily and take 5 mL once daily"))) {
    const action = importCanonicalCourse(input).stages[0].administrations[0].syntax?.instructionGraph?.actions[0];
    expect(action?.args).toMatchObject([
      { role: "time", relation: "after", normalized: "CM" }, { role: "time", normalized: "BID" }
    ]);
    expect(action?.args[1].relation).toBeUndefined();
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Rinse mouth twice daily after breakfast and take 5 mL orally once daily.");
    expect(calculateTotalUnits({ ...week, dosage: input })).toMatchObject({ totalUnits: 35, unit: "mL" });
  }
});

it("retains the complete dependent activity beyond the local recurrence", () => {
  const result = parseSig("Rinse mouth with water twice daily after using inhaler and take 5 mL once daily");
  for (const input of views(result)) {
    const first = importCanonicalCourse(input).stages[0].administrations[0];
    expect(first.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "substance", normalized: "water" }, { role: "time", normalized: "BID" },
      { role: "activity", relation: "after", text: "using inhaler" }
    ]);
    expect(calculateTotalUnits({ ...week, dosage: input })).toMatchObject({ totalUnits: 35, unit: "mL" });
  }
});

it("distinguishes the measured preparation vehicle from a tablet and keeps the guard", () => {
  const result = parseSig("If dizzy, mix with 30 mL water twice daily and take 1 tablet once daily");
  for (const input of views(result)) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.asNeeded).toBe(true);
    expect(member.syntax?.instructionGraph?.actions[0]).toMatchObject({
      predicate: { lemma: "mix" },
      args: [{ role: "substance", normalized: "water", quantity: { value: 30, unit: "mL" } }, { role: "time", normalized: "BID" }]
    });
    expect(calculateTotalUnits({ ...week, dosage: input })).toMatchObject({ totalUnits: 7, unit: "tab", quantityKind: "maximum" });
  }
});

it("keeps a selected treatment site for both actions without sharing their cadence", () => {
  for (const input of views(parseSig("If dizzy, clean wound twice daily and apply 1 g daily"))) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.target?.text).toBe("wound");
    expect(member.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "site", normalized: "wound" }, { role: "time", normalized: "BID" }
    ]);
    expect(calculateTotalUnits({ ...week, dosage: input })).toMatchObject({ totalUnits: 7, unit: "g", quantityKind: "maximum" });
  }
});

it("keeps a selected removal interval off the tablet schedule", () => {
  for (const input of views(parseSig("Remove the patch after 12 hours twice daily and take 1 tablet daily"))) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "object", normalized: "patch" },
      { role: "duration", relation: "after", quantity: { value: 12, unit: "h" } },
      { role: "time", normalized: "BID" }
    ]);
    expect(calculateTotalUnits({ ...week, dosage: input })).toMatchObject({ totalUnits: 7, unit: "tab", quantityKind: "scheduled" });
  }
});

it("does not fill an absent medication frequency from a procedure with its own complement", () => {
  for (const input of views(parseSig("Rinse mouth with water twice daily and take 5 mL"))) {
    expect(() => calculateTotalUnits({ ...week, dosage: input }))
      .toThrow(expect.objectContaining({ code: "timing-required" }));
  }
});
