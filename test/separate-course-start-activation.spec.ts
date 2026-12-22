import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages
} from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4,
  durationValue: 3, durationUnit: FhirPeriodUnit.Day };
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
function views(text: string) {
  const parsed = parseSig(text);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const r6 = fresh(parsed.fhirNext);
  return [parsed.meta.canonical.course!, fresh(parsed.meta.canonical.course!),
    fresh(parsed.fhir), r6, fresh(toFhirR5Dosages(r6))];
}

it.each([".", ";"])("retains the later measured start without inventing a due time after %s", separator => {
  for (const input of views(`Take 3 tablets at 07:00${separator} take 2 tablets daily starting at dialysis`)) {
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([3, 2]);
    expect(members[0].schedule?.recurrence?.clocks).toEqual(["07:00:00"]);
    expect(members[0].phaseStart).toBeUndefined();
    expect(members[1].phaseStart).toMatchObject({ anchor: "coded-event", description: "starting at dialysis",
      contextCode: { coding: [expect.objectContaining({ code: "108241001" })] } });
    expect(members[1].schedule?.recurrence?.clocks).toBeUndefined();
    expect(() => nextDueDoses(input, query)).toThrow(/requires a treatment-start offset/);
    expect(() => nextDueDosesDetailed(input, query)).toThrow(/requires a treatment-start offset/);
    expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrow(/requires a treatment-start offset/);
  }
});

it("keeps recognized onsets on their own measured member across independent repeats", () => {
  for (const input of views("Take 1 tablet at 07:10. Take 2 tablets daily starting at dialysis. " +
      "Take 3 tablets at 07:12. Take 4 tablets daily starting at dialysis.")) {
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1, 2, 3, 4]);
    expect(members.map(member => member.phaseStart?.anchor)).toEqual([undefined, "coded-event", undefined, "coded-event"]);
    expect(members[0].schedule?.recurrence?.clocks).toEqual(["07:10:00"]);
    expect(members[2].schedule?.recurrence?.clocks).toEqual(["07:12:00"]);
  }
});

it("preserves ordinary daily due times when no treatment start was authored", () => {
  for (const input of views("Take 3 tablets at 07:00. Take 2 tablets daily.")) {
    expect(nextDueDoses(input, query)).toEqual([
      "2027-01-01T07:00:00+00:00", "2027-01-01T09:00:00+00:00",
      "2027-01-02T07:00:00+00:00", "2027-01-02T09:00:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(15);
  }
});

it.each([
  { authored: "from dialysis", field: "phaseStart" },
  { authored: "from the dialysis session", field: "phaseStart" },
  { authored: "until the dialysis session", field: "phaseEnd" }
] as const)("retains the actual event boundary in $authored across independent punctuation", ({ authored, field }) => {
  for (const separator of [".", ";"]) {
    for (const input of views(`Take 3 tablets at 07:00${separator} take 2 tablets daily ${authored}`)) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([3, 2]);
      expect(members[0].schedule?.recurrence?.clocks).toEqual(["07:00:00"]);
      expect(members[0].phaseStart).toBeUndefined();
      expect(members[0].phaseEnd).toBeUndefined();
      expect(members[1][field]).toMatchObject({ anchor: "coded-event", description: authored,
        contextCode: { coding: [expect.objectContaining({ code: "108241001" })] } });
      expect(members[1][field === "phaseStart" ? "phaseEnd" : "phaseStart"]).toBeUndefined();
      expect(() => nextDueDoses(input, query)).toThrow(/requires a treatment-start offset/);
      expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrow(/requires a treatment-start offset/);
    }
  }
});
