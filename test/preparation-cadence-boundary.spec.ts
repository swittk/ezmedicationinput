import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

function views(source: string) {
  const result = parseSig(source);
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)];
}

const query = {
  from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC",
  frequencyDefaults: { byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] },
    byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } }
};

it("keeps twice daily on the bottle opening before a daily application", () => {
  for (const input of views("Clean wound then open the bottle twice daily and apply 1 g daily")) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.syntax?.instructionGraph?.actions).toMatchObject([
      { predicate: { lemma: "clean" }, args: [{ role: "site", text: "wound" }] },
      { predicate: { lemma: "open" }, args: [
        { role: "container", conceptId: "bottle" },
        { role: "time", text: "twice daily", span: { start: 33, end: 44 }, coding: { code: "BID" } }
      ] }
    ]);
    expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 7, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 7, unit: "g" });
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("open the bottle twice daily and apply 1 g topically once daily");
  }
});

it("keeps two daily applications after a once daily bottle opening", () => {
  for (const input of views("Clean wound then open the bottle daily and apply 1 g twice daily")) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.syntax?.instructionGraph?.actions[1].args[1]).toMatchObject({ role: "time", text: "daily", normalized: "QD" });
    expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 7, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 14, unit: "g" });
  }
});

it("leaves an untimed application without a borrowed dose schedule", () => {
  for (const input of views("Open the bottle twice daily and apply 1 g")) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.syntax?.instructionGraph?.actions[0].args[1]).toMatchObject({ role: "time", text: "twice daily" });
    expect(member.schedule).toBeUndefined();
    expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([]);
    expect(() => calculateTotalUnits({ ...query, dosage: input, durationValue: 7, durationUnit: "d" }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("binds the preparation duration before the conjunction to the shaking action", () => {
  for (const input of views("Shake bottle twice daily for 7 days and apply 1 g daily")) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "container", conceptId: "bottle" }, { role: "time", normalized: "BID" },
      { role: "duration", quantity: { value: 7, unit: "d" } }
    ]);
    expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(member.schedule?.recurrence?.frequency).toBe(1);
  }
});

it("preserves a Thai container frequency and an independent daily amount", () => {
  for (const input of views("เขย่าขวดวันละสองครั้งและทา 1 กรัมวันละครั้ง")) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.syntax?.instructionGraph?.actions[0].args[1]).toMatchObject({
      role: "time", text: "วันละสองครั้ง", span: { start: 8, end: 21 }, coding: { code: "BID" }
    });
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 7, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 7, unit: "g" });
  }
});
