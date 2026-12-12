import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, nextDueDoses, nextDueDosesDetailed,
  projectCanonicalCourse, type CanonicalCourse
} from "../src/index";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const query = {
  from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
  frequencyDefaults: { byFrequency: { "freq:2/d": ["08:00", "20:00"] } }
};

type Member = CanonicalCourse["stages"][number]["administrations"][number];
const day = FhirPeriodUnit.Day;
const daily = { period: 1, periodUnit: day, frequency: 1 };
const amount = (value: number, unit = "tab"): Member => ({
  kind: "administration", amounts: [{ quantity: { value, unit } }]
});
const forms = (course: CanonicalCourse) => {
  const projected = projectCanonicalCourse(course);
  return [course, fresh(projected.fhir), fresh(projected.fhirNext)];
};

it.each(["2027-01-02", "2027-01-02T20:00:00Z"])(
  "charges actual PRN history against a dated opportunity on %s", event => {
    const member: Member = { ...amount(1), asNeeded: true, schedule: {
      explicitEvents: [event], recurrence: { ...daily, clocks: ["20:00:00"] }
    } };
    const later = { ...query, orderedAt: "2027-01-02T00:00:00Z", from: "2027-01-02T12:00:00Z" };
    for (const input of forms({ kind: "course", stages: [{ administrations: [member] }] })) {
      const saved = fresh(input);
      expect(nextDueDoses(input, later)).toEqual(["2027-01-02T20:00:00+00:00"]);
      expect(calculateTotalUnits({ ...later, dosage: input, durationUnit: day, durationValue: 1 }).totalUnits).toBe(1);
      const used = { ...later, priorDoseTimes: ["2027-01-02T08:00:00Z"] };
      expect(nextDueDoses(input, used)).toEqual([]);
      expect(nextDueDosesDetailed(input, used)).toEqual([]);
      expect(calculateTotalUnits({ ...used, dosage: input, durationUnit: day, durationValue: 1 }).totalUnits).toBe(0);
      expect(input).toStrictEqual(saved);
    }
  });


it("keeps a later eligible date when a local day is full and the next date repeats", () => {
  const member: Member = { ...amount(1), asNeeded: true, schedule: {
    explicitEvents: ["2027-01-03", "2027-01-02", "2027-01-03"], recurrence: { ...daily, clocks: ["20:00:00"] }
  } };
  const options = { ...query, from: "2027-01-02T12:00:00Z", priorDoseTimes: ["2027-01-02T08:00:00Z"] };
  for (const input of forms({ kind: "course", stages: [{ administrations: [member] }] })) {
    const details = nextDueDosesDetailed(input, options);
    expect(details.map(row => row.time)).toEqual(["2027-01-03T20:00:00+00:00"]);
    expect(details[0].origins).toEqual(expect.arrayContaining([{ kind: "date", value: "2027-01-03" },
      { kind: "clock", clock: "20:00:00" }]));
    expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 36, durationUnit: FhirPeriodUnit.Hour }).totalUnits).toBe(1);
  }
});

it("spends a dated PRN allowance only at an eligible clock and stops at the requested result", () => {
  const member: Member = { ...amount(1), asNeeded: true, predicate: { kind: "state", name: "dizzy", text: "dizzy", expected: true },
    schedule: { explicitEvents: ["2027-01-02", "2027-01-03"], recurrence: { ...daily, clocks: ["08:00:00", "20:00:00"] } }
  };
  for (const input of forms({ kind: "course", stages: [{ administrations: [member] }] })) {
    for (const allowMorning of [true, false]) {
      const seen: string[] = [];
      const opts = { ...query, from: "2027-01-02T07:00:00Z", limit: 1, evaluateCondition: (_: unknown, at: string) => {
        seen.push(at); return allowMorning || at.slice(11, 16) !== "08:00";
      } };
      const morning = "2027-01-02T08:00:00+00:00", evening = "2027-01-02T20:00:00+00:00";
      const expected = allowMorning ? [morning] : [morning, evening];
      expect(nextDueDoses(input, opts)).toEqual([allowMorning ? morning : evening]);
      expect(seen).toEqual(expected);
      seen.length = 0;
      expect(calculateTotalUnits({ ...opts, dosage: input, durationValue: 17, durationUnit: FhirPeriodUnit.Hour }).totalUnits).toBe(1);
      expect(seen).toEqual(expected);
    }
  }
});

it("preserves scheduled and ranged positions with a recorded PRN-sized dose", () => {
  for (const [asNeeded, frequencyMax] of [[false, undefined], [true, 2]] as const) {
    const member: Member = { ...amount(1), asNeeded, schedule: {
      explicitEvents: ["2027-01-02"], recurrence: { ...daily, frequencyMax, clocks: ["20:00:00"] }
    } };
    const options = { ...query, from: "2027-01-02T12:00:00Z", priorDoseTimes: ["2027-01-02T08:00:00Z"] };
    for (const input of forms({ kind: "course", stages: [{ administrations: [member] }] })) {
      expect(nextDueDoses(input, options)).toEqual(["2027-01-02T20:00:00+00:00"]);
      expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 12, durationUnit: FhirPeriodUnit.Hour }).totalUnits).toBe(1);
    }
  }
});
