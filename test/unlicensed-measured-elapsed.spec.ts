import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, getMedicationInstructionAction, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const options = (allowed: string[]) => ({ instructionActionMap: { pump: {
  ...getMedicationInstructionAction("infuse")!, code: "pump", display: "Pump", aliases: ["pump"], i18n: {},
  administrationDurationIntroducers: allowed
} } });
const start = "2026-12-01T00:00:00Z", query = { orderedAt: start, from: start, timeZone: "UTC",
  limit: 12, durationValue: 2, durationUnit: FhirPeriodUnit.Day };
const first = "Pump 100 mL in 30 minutes, then ";
function views(source: string, allowed: string[]) {
  const p = parseSig(source, options(allowed));
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)].map(x => JSON.parse(JSON.stringify(x)));
}
it.each([false,true])("preserves a measured successor but only times it when its own method licenses the elapsed quantity: %s", allowed => {
  const source = first + "over 90 minutes, 130 mL.";
  for (const dosage of views(source, allowed ? ["in","over"] : ["in"])) {
    const course = importCanonicalCourse(dosage), next = course.stages[1].administrations[0];
    expect(course.instruction).toBe(source);
    expect(next.amounts?.[0]?.quantity).toMatchObject({ value: 130, unit: "mL" });
    expect(next.schedule?.recurrence?.courseLength).toBeUndefined();
    const due = nextDueDosesDetailed(dosage, query).map(d => d.administration.amounts?.[0]?.quantity?.value);
    if (allowed) {
      expect(next.schedule?.recurrence).toMatchObject({ occurrenceDuration: 90, occurrenceDurationUnit: "min" });
      expect(due).toEqual([100,130]);
      expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(230);
    } else {
      expect(next.schedule?.recurrence?.occurrenceDuration).toBeUndefined();
      expect(due).toEqual([100]);
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  }
});

it("a trailing 13:00 must not turn a refused runtime into 200 mL recurring every day", () => {
  const source = first + "over 2 hours, 200 mL at 13:00";
  for (const dosage of views(source, ["in"])) {
    expect(importCanonicalCourse(dosage).instruction).toBe(source);
    expect(nextDueDosesDetailed(dosage, query).some(d =>
      d.time.slice(0,10) > "2026-12-01" && d.administration.amounts?.[0]?.quantity?.value === 200)).toBe(false);
  }
});
it("does not move an unlicensed duration or its volume onto a separately timed later medicine", () => {
  const source = first + "over 2 hours, 200 mL. Take 2 tablets at noon for 1 day.";
  for (const dosage of views(source, ["in"])) {
    const due = nextDueDosesDetailed(dosage, query);
    expect(due.some(d => d.time.slice(0,16) === "2026-12-01T12:00" && d.administration.amounts?.[0]?.quantity?.value === 2)).toBe(true);
    expect(due.some(d => d.administration.amounts?.[0]?.quantity?.value === 200)).toBe(false);
  }
});
