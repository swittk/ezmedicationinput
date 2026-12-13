import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, nextDueDoses, nextDueDosesDetailed,
  projectCanonicalCourse, parseSig, toFhirR5Dosages, type CanonicalCourse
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

it.each([
  "Take 1 tablet now, take 2 tablets twice daily on 2 January 2027 PRN",
  "Take 1 tablet now, take 2 tablets twice daily on 2027-01-02 PRN",
  "กิน 1 เม็ดทันที, กิน 2 เม็ด วันละ 2 ครั้ง วันที่ 02/01/2570 PRN"
])("resolves the actual dated BID hours in %s", source => {
  const p = parseSig(source, { datePolicy: { referenceDate: "2027-01-01" } });
  const options = { ...query, durationValue: 4, durationUnit: day };
  for (const input of [p.meta.canonical.course!, fresh(toFhirR5Dosages(p.fhir, p.course)), fresh(p.fhirNext)]) {
    const before = structuredClone(input);
    const due = nextDueDosesDetailed(input, options);
    expect(due.map(d => [d.time, d.asNeeded])).toEqual([
      ["2027-01-01T00:00:00+00:00", false],
      ["2027-01-02T08:00:00+00:00", true],
      ["2027-01-02T20:00:00+00:00", true]
    ]);
    expect(nextDueDoses(input, options)).toEqual(due.map(d => d.time));
    expect(calculateTotalUnits({ ...options, dosage: input }).totalUnits).toBe(5);
    expect(input).toStrictEqual(before);
  }
});

it.each([false, true])("uses the same clinic positions for dated opportunities and supply with PRN=%s", asNeeded => {
  const member: Member = { ...amount(1), asNeeded, schedule: {
    explicitEvents: ["2027-01-03", "2027-01-02", "2027-01-02"],
    recurrence: { ...daily, frequency: 2 }
  } };
  const options = { ...query, durationValue: 4, durationUnit: day,
    frequencyDefaults: { byFrequency: { "freq:2/d": ["09:30", "19:30"] } } };
  for (const input of forms({ kind: "course", stages: [{ administrations: [member] }] })) {
    const saved = structuredClone(input), due = nextDueDosesDetailed(input, options);
    expect(due.map(d => d.time)).toEqual([
      "2027-01-02T09:30:00+00:00", "2027-01-02T19:30:00+00:00",
      "2027-01-03T09:30:00+00:00", "2027-01-03T19:30:00+00:00"
    ]);
    expect(due[0].origins).toEqual([
      { kind: "date", value: "2027-01-02" }, { kind: "configured-clock", clock: "09:30:00" }
    ]);
    expect(calculateTotalUnits({ ...options, dosage: input }).totalUnits).toBe(4);
    const later = { ...options, from: "2027-01-02T12:00:00Z", priorDoseTimes: ["2027-01-02T07:00:00Z"] };
    expect(nextDueDoses(input, later)).toEqual(due.slice(1).map(d => d.time));
    expect(calculateTotalUnits({ ...later, dosage: input }).totalUnits).toBe(3);
    expect(input).toStrictEqual(saved);
  }
});

it("expands only date precision, preserving an explicit instant on another day", () => {
  const member: Member = { ...amount(2), schedule: {
    explicitEvents: ["2027-01-02T15:15:00Z", "2027-01-03"], recurrence: { ...daily, frequency: 2 }
  } };
  for (const input of forms({ kind: "course", stages: [{ administrations: [member] }] })) {
    expect(nextDueDoses(input, query)).toEqual([
      "2027-01-02T15:15:00+00:00", "2027-01-03T08:00:00+00:00", "2027-01-03T20:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 4, durationUnit: day }).totalUnits).toBe(6);
  }
});

it("applies a lifetime occurrence count to the expanded dates", () => {
  const member: Member = { ...amount(1), schedule: {
    explicitEvents: ["2027-01-02", "2027-01-03"], recurrence: { ...daily, frequency: 2, count: 1 }
  } };
  for (const input of forms({ kind: "course", stages: [{ administrations: [member] }] })) {
    expect(nextDueDoses(input, query)).toEqual(["2027-01-02T08:00:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 4, durationUnit: day }).totalUnits).toBe(1);
  }
});
