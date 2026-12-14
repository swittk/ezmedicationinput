import { describe, expect, it } from "vitest";
import { FhirPeriodUnit, importCanonicalCourse, projectCanonicalCourse, nextDueDoses, nextDueDosesDetailed, calculateTotalUnits, type CanonicalCourse } from "../src/index";
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("033 owned visit dates, PRN cycles and boundary Coding", () => {
  type Member = CanonicalCourse["stages"][number]["administrations"][number];
  const day = FhirPeriodUnit.Day, hour = FhirPeriodUnit.Hour;
  const daily = { frequency: 1, period: 1, periodUnit: day };
  const amount = (value: number): Member => ({ kind: "administration", amounts: [{ quantity: { value, unit: "tab" } }] });
  const forms = (course: CanonicalCourse) => {
    const projected = projectCanonicalCourse(course);
    return [course, fresh(projected.fhir), fresh(projected.fhirNext)];
  };
  const options = { orderedAt: "2027-01-02T00:00:00Z", from: "2027-01-02T00:00:00Z", timeZone: "UTC", limit: 4 };
  const appointment = (partial: string, cap: "count" | "countMax"): CanonicalCourse => ({
    kind: "course", stages: [
      { administrations: [{ ...amount(1), schedule: { recurrence: { ...daily, count: 2, clocks: ["08:30:00"],
        courseLength: { value: 1, unit: "d", comparator: "~" } } } }] },
      { administrations: [{ ...amount(1), schedule: {
        recurrence: { [cap]: 1 }, explicitEvents: [partial, "2027-01-04T09:00:00Z"]
      } }] }
    ]
  });
  it.each(["count", "countMax"] as const)("excludes a wholly expired partial visit before the %s appointment", cap => {
    const query = { ...options, from: "2027-01-04T00:00:00Z" };
    const observed = forms(appointment("2026-12", cap)).map(dosage => ({
      due: nextDueDoses(dosage, query),
      detail: nextDueDosesDetailed(dosage, query).map(row => row.time),
      units: calculateTotalUnits({ dosage, ...query, durationValue: 1, durationUnit: day }).totalUnits,
      dates: importCanonicalCourse(dosage).stages[1].administrations[0].schedule?.explicitEvents
    }));
    expect(observed).toEqual([0, 1, 2].map(() => ({
      due: ["2027-01-04T09:00:00+00:00"], detail: ["2027-01-04T09:00:00+00:00"],
      units: 1, dates: ["2026-12", "2027-01-04T09:00:00Z"]
    })));
  });
  it.each(["count", "countMax"] as const)("keeps an overlapping partial month unresolved for %s", cap => {
    const query = { ...options, from: "2027-01-04T00:00:00Z" };
    for (const dosage of forms(appointment("2027-01", cap))) {
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(nextDueDosesDetailed(dosage, query)).toEqual([]);
    }
  });
  const cycles = (track: boolean, rolling = false): CanonicalCourse => ({
    kind: "course",
    ...(track ? { trackCycles: [{ members: [0], interval: { value: 12, unit: "h" }, count: 2 }] }
      : { cycleInterval: { value: 12, unit: "h" }, cycleCount: 2 }),
    stages: [{ administrations: [{
      ...amount(1), sourceMember: 0, asNeeded: true,
      schedule: { recurrence: { ...daily, clocks: ["08:00:00", "20:00:00"],
        courseLength: { value: 18, unit: "h" },
        ...(rolling ? { occurrenceCap: { max: 1, period: 24, periodUnit: hour } } : {}) } }
    }] }]
  });
  it.each([false, true])("keeps both independent allowances with track=%s", track => {
    const observed = forms(cycles(track)).map(dosage => ({
      due: nextDueDoses(dosage, options),
      detail: nextDueDosesDetailed(dosage, options).map(row => row.time),
      units: calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: day }).totalUnits
    }));
    const due = ["2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"];
    expect(observed).toEqual([0, 1, 2].map(() => ({ due, detail: due, units: 2 })));
  });
  it.each([false, true])("charges morning history only to its cycle with track=%s", track => {
    const query = { ...options, from: "2027-01-02T19:00:00Z", priorDoseTimes: ["2027-01-02T08:00:00Z"] };
    const observed = forms(cycles(track)).map(dosage => ({
      due: nextDueDoses(dosage, query),
      detail: nextDueDosesDetailed(dosage, query).map(row => row.time),
      units: calculateTotalUnits({ dosage, ...query, durationValue: 5, durationUnit: hour }).totalUnits
    }));
    const due = ["2027-01-02T20:00:00+00:00"];
    expect(observed).toEqual([0, 1, 2].map(() => ({ due, detail: due, units: 1 })));
  });
  it.each([false, true])("spends the second cycle's allowance on its own recorded use with track=%s", track => {
    const query = { ...options, from: "2027-01-02T19:00:00Z",
      priorDoseTimes: ["2027-01-02T08:00:00Z", "2027-01-02T18:30:00Z"] };
    for (const dosage of forms(cycles(track))) {
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 5, durationUnit: hour }).totalUnits).toBe(0);
    }
  });
  it("retains actual history in a separately authored rolling cap", () => {
    const query = { ...options, from: "2027-01-02T19:00:00Z", priorDoseTimes: ["2027-01-02T08:00:00Z"] };
    for (const dosage of forms(cycles(false, true))) {
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 5, durationUnit: hour }).totalUnits).toBe(0);
    }
  });
  it("shares a civil-day cap when an elapsed repeat overlaps only at the daylight-saving transition", () => {
    const query = { ...options, orderedAt: "2027-11-07T00:00:00-04:00", from: "2027-11-07T00:00:00-04:00",
      timeZone: "America/New_York" };
    for (const track of [false, true]) {
      const course: CanonicalCourse = { kind: "course",
        ...(track ? { trackCycles: [{ members: [0], interval: { value: 24, unit: "h" }, count: 2 }] }
          : { cycleInterval: { value: 24, unit: "h" }, cycleCount: 2 }),
        stages: [{ administrations: [{ ...amount(1), sourceMember: 0, asNeeded: true, schedule: {
          recurrence: { ...daily, clocks: ["23:30:00"], courseLength: { value: 1, unit: day } }
        } }] }] };
      for (const dosage of forms(course)) {
        expect(nextDueDoses(dosage, query)).toEqual(["2027-11-07T23:30:00-05:00"]);
        expect(calculateTotalUnits({ dosage, ...query, durationValue: 3, durationUnit: day }).totalUnits).toBe(1);
      }
    }
  });
  it.each(["treatment-start", "previous-phase-next-day"] as const)("retains a named %s Coding and its supplied metadata", anchor => {
    const system = anchor === "treatment-start" ? "http://hl7.org/fhir/evidence-variable-event"
      : "urn:ezmedicationinput:CodeSystem:course-phase-event";
    const coding = { system, code: anchor, display: "Start of induction", version: "clinic-2",
      _display: { id: "named-boundary", extension: [{ url: "urn:clinic:label-note", valueString: "retained" }] } };
    const other = { system: "urn:clinic:visit", code: "induction", display: "Induction" };
    const course: CanonicalCourse = { kind: "course", stages: [{
      start: { anchor, contextCode: { text: "Start of induction", coding: [coding, other], i18n: { th: "เริ่มช่วงนำ" } } },
      administrations: [{ ...amount(1), schedule: { recurrence: { ...daily, count: 1, clocks: ["08:00:00"] } } }]
    }] };
    const projected = projectCanonicalCourse(course);
    expect(projected.fhirNext.step?.[0].start?.contextCode?.coding).toEqual([coding, other]);
    for (const dosage of [fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const imported = importCanonicalCourse(dosage).stages[0].start!;
      expect(imported.anchor).toBe(anchor);
      expect(imported.contextCode?.coding).toEqual([coding, other]);
    }
  });
  it("adds the required boundary identity beside a compatible clinic Coding without replacing it", () => {
    const coding = { system: "urn:clinic:visit", code: "induction", display: "Induction" };
    const course: CanonicalCourse = { kind: "course", stages: [{
      start: { anchor: "treatment-start", displacement: { value: 0, unit: "d" }, contextCode: { coding: [coding] } },
      administrations: [{ ...amount(1), schedule: { recurrence: { ...daily, count: 1, clocks: ["08:00:00"] } } }]
    }] };
    const projected = projectCanonicalCourse(course);
    expect(projected.fhirNext.step?.[0].start?.contextCode?.coding).toEqual([coding, {
      system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start", display: "Start of Treatment"
    }]);
    expect(nextDueDoses(projected.fhirNext, options)).toEqual(["2027-01-02T08:00:00+00:00"]);
    const unlabeled: CanonicalCourse = { ...course, stages: [{ ...course.stages[0], start: { anchor: "treatment-start" } }] };
    expect(projectCanonicalCourse(unlabeled).fhirNext.step?.[0].start?.contextCode?.coding).toEqual([{
      system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start", display: "Start of Treatment"
    }]);
  });
});
