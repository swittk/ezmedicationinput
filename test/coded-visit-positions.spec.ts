import { describe, expect, it } from "vitest";
import { buildInstructionGraphExtension } from "../src/instruction-graph-fhir";
import { AdviceForce } from "../src/types";
import {
  AdviceArgumentRole, AdviceRelation, EventTiming, FhirPeriodUnit, calculateTotalUnits, importCanonicalCourse,
  nextDueDoses, nextDueDosesDetailed, projectCanonicalCourse,
  type CanonicalCourse, type FhirDosage
} from "../src";

const fresh = <T>(v: T): T => JSON.parse(JSON.stringify(v));
function wireViews(row: FhirDosage) {
  return [importCanonicalCourse(fresh([row])), fresh([row]), fresh({ step: [{ component: [row] }] })];
}

describe("independent visits and daily dose limits", () => {
  const from = "2027-01-02T00:00:00Z";
  const request = { from, orderedAt: from, timeZone: "UTC", limit: 2 };
  const oneDay = { durationValue: 1, durationUnit: FhirPeriodUnit.Day };
  const tablet = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };

  it("reserves prior use against code-only BID without losing the later PRN round", () => {
    const code = { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "BID" }] };
    for (const timing of [{ code }, { repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day } }]) {
      for (const dosage of wireViews({ ...tablet, asNeeded: true, timing })) {
        const options = { ...request, from: "2027-01-02T07:00:00Z" };
        const earlier = "2027-01-02T06:00:00Z";
        const supply = (priorDoseTimes: string[]) => calculateTotalUnits({ ...options, dosage, priorDoseTimes,
          durationValue: 17, durationUnit: FhirPeriodUnit.Hour }).totalUnits;
        expect(nextDueDoses(dosage, options)).toEqual(["2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"]);
        expect(supply([])).toBe(2);
        const used = { ...options, priorDoseTimes: [earlier] };
        const remaining = ["2027-01-02T08:00:00+00:00", "2027-01-03T08:00:00+00:00"];
        expect(nextDueDoses(dosage, used)).toEqual(remaining);
        expect(nextDueDosesDetailed(dosage, used).map(row => row.time)).toEqual(remaining);
        expect(supply([earlier])).toBe(1);
        expect(supply([earlier, "2027-01-02T06:30:00Z"])).toBe(0);
        expect(nextDueDoses(dosage, { ...used, from: "2027-01-02T12:00:00Z" })[0]).toBe("2027-01-02T20:00:00+00:00");
      }
    }
  });

  it("keeps an independently dated visit when the infusion end leaves a sibling uncertain", () => {
    type Row = CanonicalCourse["stages"][number]["administrations"][number];
    const volume = (value: number) => [{ quantity: { value, unit: "mL" } }];
    const once = { count: 1, frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
    const infusion: Row = { kind: "administration", amounts: volume(250), schedule: { recurrence: {
      ...once, clocks: ["08:00:00"], courseLength: { value: 1, unit: "d", comparator: "~" },
      occurrenceDuration: 12, occurrenceDurationMax: 36, occurrenceDurationUnit: FhirPeriodUnit.Hour
    } } };
    const visit: Row = { kind: "administration", amounts: volume(500),
      schedule: { explicitEvents: ["2027-01-04T10:00:00Z"] } };
    const dependent: Row = { kind: "administration", amounts: volume(100),
      schedule: { recurrence: { ...once, clocks: ["09:00:00"] } } };
    for (const administrations of [[visit, dependent], [dependent, visit], [dependent]]) {
      const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [infusion] }, { administrations }] };
      const projection = projectCanonicalCourse(course);
      for (const dosage of [course, fresh(projection.fhir), fresh(projection.fhirNext)]) {
        const options = { ...request, from: "2027-01-03T00:00:00Z" };
        const supply = () => calculateTotalUnits({ ...options, dosage, durationValue: 2, durationUnit: FhirPeriodUnit.Day });
        if (administrations.length === 1) {
          expect(supply).toThrowError(expect.objectContaining({ code: "course-duration-unresolved" }));
          continue;
        }
        expect(nextDueDoses(dosage, options)).toEqual(["2027-01-04T10:00:00+00:00"]);
        expect(supply()).toMatchObject({ totalUnits: 500, unit: "mL", explanation: expect.stringMatching(/not counted/i) });
      }
    }
  });

  it("counts a named meal at its fallback clock and rejects a third distinct position", () => {
    const row: FhirDosage = { ...tablet, timing: {
      code: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "BID" }] },
      repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day,
      timeOfDay: ["07:30:00", "20:00:00"], when: [EventTiming["Before Breakfast"]] } } };
    for (const dosage of wireViews(row)) {
      const expected = ["2027-01-02T07:30:00+00:00", "2027-01-02T20:00:00+00:00"];
      for (const options of [request, { ...request, eventClock: { ACM: "07:30" } }]) {
        expect(nextDueDoses(dosage, options)).toEqual(expected);
        expect(nextDueDosesDetailed(dosage, options).map(row => row.time)).toEqual(expected);
        expect(calculateTotalUnits({ dosage, ...options, ...oneDay }).totalUnits).toBe(2);
      }
      const separate = { ...request, eventClock: { ACM: "08:00" } };
      const conflict = expect.objectContaining({ code: "frequency-clock-count-conflict" });
      expect(() => nextDueDoses(dosage, separate)).toThrowError(conflict);
      expect(() => nextDueDosesDetailed(dosage, separate)).toThrowError(conflict);
      expect(() => calculateTotalUnits({ dosage, ...separate, ...oneDay })).toThrowError(conflict);
    }
  });

  it("coalesces a configured meal and matching daypart only at their common QD instant", () => {
    const code = { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "QD" }] };
    for (const when of [[EventTiming.Morning, EventTiming.Breakfast], [EventTiming.Breakfast, EventTiming.Morning]]) {
      for (const cadence of [{}, { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day }]) {
        const row: FhirDosage = { ...tablet, timing: { code, repeat: { ...cadence, when } } };
        for (const dosage of wireViews(row)) {
          const options = { ...request, eventClock: { MORN: "08:00", CM: "08:00" } };
          expect(nextDueDoses(dosage, options)).toEqual(["2027-01-02T08:00:00+00:00", "2027-01-03T08:00:00+00:00"]);
          expect(calculateTotalUnits({ dosage, ...options, ...oneDay }).totalUnits).toBe(1);
          for (const eventClock of [{ MORN: "08:00", CM: "09:00" }, { MORN: "20:00", CM: "20:00" }]) {
            const conflict = expect.objectContaining({ code: "frequency-clock-count-conflict" });
            expect(() => nextDueDosesDetailed(dosage, { ...request, eventClock })).toThrowError(conflict);
            expect(() => calculateTotalUnits({ dosage, ...request, ...oneDay, eventClock })).toThrowError(conflict);
          }
        }
      }
    }
  });

  it("admits only the dated round through its end date after a clipped induction", () => {
    type Member = CanonicalCourse["stages"][number]["administrations"][number];
    const dose = (value: number) => [{ quantity: { value, unit: "tab" } }];
    const daily = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
    const induction: Member = { kind: "administration", amounts: dose(1), schedule: { recurrence: {
      ...daily, clocks: ["08:00:00"], courseLength: { value: 1, unit: "d", comparator: "~" }
    } } };
    const visit: Member = { kind: "administration", amounts: dose(2), schedule: {
      explicitEvents: ["2027-01-04", "2027-01-05"],
      recurrence: { clocks: ["09:00:00"], calendarWindow: { end: "2027-01-04" } }
    } };
    const sibling: Member = { kind: "administration", amounts: dose(3),
      schedule: { recurrence: { ...daily, clocks: ["11:00:00"] } } };
    for (const administrations of [[visit], [visit, sibling], [sibling, visit]]) {
      const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [induction] }, { administrations }] };
      const { fhir, fhirNext } = projectCanonicalCourse(course);
      const options = { ...request, from: "2027-01-04T00:00:00Z" };
      for (const dosage of [course, fresh(fhir), fresh(fhirNext)]) {
        const expected = ["2027-01-04T09:00:00+00:00"];
        expect(nextDueDoses(dosage, options)).toEqual(expected);
        expect(nextDueDosesDetailed(dosage, options).map(item => item.time)).toEqual(expected);
        expect(calculateTotalUnits({ dosage, ...options, ...oneDay, durationValue: 2 }).totalUnits).toBe(2);
      }
    }
  });

  it("reserves prior use against a daily code beside a partial clock or appointment repeat", () => {
    const code = { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "QD" }] };
    const daily = { period: 1, periodUnit: FhirPeriodUnit.Day };
    const repeat = { ...daily, timeOfDay: ["09:00:00"] };
    for (const timing of [{ code, repeat: daily }, { code, repeat },
      { code, repeat, event: ["2027-01-02", "2027-01-03"] }]) {
      for (const dosage of wireViews({ ...tablet, asNeeded: true, timing })) {
        const options = { ...request, from: "2027-01-02T08:00:00Z", limit: 1 };
        const used = { ...options, priorDoseTimes: ["2027-01-02T07:00:00Z"] };
        const interval = { dosage, durationValue: 16, durationUnit: FhirPeriodUnit.Hour };
        expect(nextDueDoses(dosage, options)).toEqual(["2027-01-02T09:00:00+00:00"]);
        expect(calculateTotalUnits({ ...options, ...interval }).totalUnits).toBe(1);
        const expected = ["2027-01-03T09:00:00+00:00"];
        expect(nextDueDoses(dosage, used)).toEqual(expected);
        expect(nextDueDosesDetailed(dosage, used).map(item => item.time)).toEqual(expected);
        expect(calculateTotalUnits({ ...used, ...interval }).totalUnits).toBe(0);
      }
    }
  });

  it("counts noon and before lunch once only when the fallback or configured QD positions coincide", () => {
    const code = { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "QD" }] };
    const when = [EventTiming.Noon, EventTiming["Before Lunch"]];
    const repeat = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, when };
    for (const dosage of wireViews({ ...tablet, timing: { code, repeat } })) {
      for (const options of [request, { ...request, eventClock: { ACD: "12:00" } }]) {
        const expected = ["2027-01-02T12:00:00+00:00", "2027-01-03T12:00:00+00:00"];
        expect(nextDueDoses(dosage, options)).toEqual(expected);
        expect(nextDueDosesDetailed(dosage, options).map(item => item.time)).toEqual(expected);
        expect(calculateTotalUnits({ dosage, ...options, ...oneDay }).totalUnits).toBe(1);
      }
      const separate = { ...request, eventClock: { ACD: "11:30" } };
      const conflict = expect.objectContaining({ code: "frequency-clock-count-conflict" });
      expect(() => nextDueDoses(dosage, separate)).toThrowError(conflict);
      expect(() => nextDueDosesDetailed(dosage, separate)).toThrowError(conflict);
      expect(() => calculateTotalUnits({ dosage, ...separate, ...oneDay })).toThrowError(conflict);
    }
  });

  it("respects a standard daily code when the period omits its frequency", () => {
    const code = { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "QD" }] };
    const events = { when: [EventTiming.Noon, EventTiming["Before Lunch"]] };
    const clocks = { timeOfDay: ["07:00:00", "19:00:00"] };
    const conflict = expect.objectContaining({ code: "frequency-clock-count-conflict" });
    const split = { ...request, eventClock: { ACD: "11:30" } };
    for (const positions of [events, clocks]) {
      const repeat = { period: 1, periodUnit: FhirPeriodUnit.Day, ...positions };
      for (const dosage of wireViews({ ...tablet, timing: { code, repeat } })) {
        expect(importCanonicalCourse(dosage).stages[0].administrations[0].schedule?.code?.coding)
          .toContainEqual(expect.objectContaining(code.coding[0]));
        if (positions === events) {
          expect(nextDueDoses(dosage, request)).toEqual([
            "2027-01-02T12:00:00+00:00", "2027-01-03T12:00:00+00:00"
          ]);
          expect(calculateTotalUnits({ dosage, ...request, ...oneDay }).totalUnits).toBe(1);
        }
        expect(() => nextDueDoses(dosage, split)).toThrowError(conflict);
        expect(() => nextDueDosesDetailed(dosage, split)).toThrowError(conflict);
        expect(() => calculateTotalUnits({ dosage, ...split, ...oneDay })).toThrowError(conflict);
      }
    }
  });

  it("keeps an unknown frequency element distinct from the independent timing code", () => {
    const timeOfDay = ["07:00:00", "19:00:00"];
    const unknown = { extension: [{ url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown" }] };
    const code = { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "QD" }] };
    const conflict = expect.objectContaining({ code: "frequency-clock-count-conflict" });
    for (const dosage of wireViews({ ...tablet, timing: { code, repeat: { timeOfDay, _frequency: unknown } } })) {
      expect(() => nextDueDoses(dosage, request)).toThrowError(conflict);
      expect(() => calculateTotalUnits({ dosage, ...request, ...oneDay })).toThrowError(conflict);
    }
  });

  it("checks required clocks independently of the order of standard codings", () => {
    const system = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";
    const repeat = { period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["06:00:00", "10:00:00", "14:00:00", "18:00:00"] };
    for (const [left, right, error] of [
      ["TID", "Q8H", "frequency-clock-count-conflict"],
      ["QD", "BID", "timing-code-repeat-conflict"]
    ]) {
      for (const codes of [[left, right], [right, left]]) {
        const code = { coding: codes.map(value => ({ system, code: value })) };
        for (const dosage of wireViews({ ...tablet, timing: { code, repeat } })) {
          const conflict = expect.objectContaining({ code: error });
          expect(() => nextDueDoses(dosage, request)).toThrowError(conflict);
          expect(() => calculateTotalUnits({ dosage, ...request, ...oneDay })).toThrowError(conflict);
        }
      }
    }
  });

  it("keeps both meal opportunities under one QD allowance with an explicit daily period", () => {
    const code = { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "QD" }] };
    const repeat = { period: 1, periodUnit: FhirPeriodUnit.Day, when: [EventTiming.Breakfast, EventTiming.Dinner] };
    const query = { ...request, eventClock: { CM: "08:00", CV: "18:00" } };
    for (const dosage of wireViews({ ...tablet, asNeeded: true, timing: { code, repeat } })) {
      const expected = ["2027-01-02T08:00:00+00:00", "2027-01-03T08:00:00+00:00"];
      expect(nextDueDoses(dosage, query)).toEqual(expected);
      expect(nextDueDosesDetailed(dosage, query).map(row => row.time)).toEqual(expected);
      expect(calculateTotalUnits({ dosage, ...query, ...oneDay }).totalUnits).toBe(1);
      const later = { ...query, from: "2027-01-02T12:00:00Z", limit: 1 };
      expect(nextDueDoses(dosage, later)).toEqual(["2027-01-02T18:00:00+00:00"]);
      const used = { ...later, priorDoseTimes: ["2027-01-02T08:00:00Z"] };
      expect(nextDueDoses(dosage, used)).toEqual(["2027-01-03T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...used, durationValue: 12, durationUnit: FhirPeriodUnit.Hour }).totalUnits).toBe(0);
    }
  });

  it("admits an exact appointment beside an unclocked date after a clipped induction", () => {
    type Row = CanonicalCourse["stages"][number]["administrations"][number];
    const dose = (value: number) => [{ quantity: { value, unit: "tab" } }];
    const induction: Row = { kind: "administration", amounts: dose(1),
      schedule: { recurrence: { period: 1, periodUnit: FhirPeriodUnit.Day, frequency: 1, clocks: ["08:00:00"],
        courseLength: { value: 1, unit: "d", comparator: "~" } } } };
    const visit: Row = { kind: "administration", amounts: dose(2),
      schedule: { explicitEvents: ["2027-01-04", "2027-01-05T09:00:00Z"] } };
    const dependent: Row = { kind: "administration", amounts: dose(3),
      schedule: { recurrence: { period: 1, periodUnit: FhirPeriodUnit.Day, frequency: 1, clocks: ["11:00:00"] } } };
    for (const administrations of [[visit], [dependent, visit]]) {
      const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [induction] }, { administrations }] };
      const projected = projectCanonicalCourse(course);
      const query = { ...request, from: "2027-01-05T00:00:00Z" };
      for (const dosage of [course, fresh(projected.fhir), fresh(projected.fhirNext)]) {
        const expected = ["2027-01-05T09:00:00+00:00"];
        expect(nextDueDoses(dosage, query)).toEqual(expected);
        expect(nextDueDosesDetailed(dosage, query).map(row => row.time)).toEqual(expected);
        expect(nextDueDoses(dosage, { ...query, from: "2027-01-04T00:00:00Z" })).toEqual(expected);
        expect(calculateTotalUnits({ dosage, ...query, ...oneDay }).totalUnits).toBe(2);
      }
    }
  });

  it("checks the alternate-day clinic clock against a typed before limit", () => {
    const sourceText = "Rinse 10 mL every other day before 08:00";
    const row: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 10, unit: "mL" } }],
      timing: { code: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "QOD" }] } },
      extension: [buildInstructionGraphExtension({ sourceText, sourceLocale: "en",
        primaryOwnership: { administrationActionIndex: 0 }, actions: [{
          force: AdviceForce.Sequence, predicate: { lemma: "rinse", display: "Rinse" },
          sourceText, span: { start: 0, end: sourceText.length }, args: [{ role: AdviceArgumentRole.Time, text: "before 08:00",
            normalized: "08:00:00", relation: AdviceRelation.Before }]
        }] })!]
    };
    const early = { ...request, limit: 2, frequencyDefaults: { byCode: { QOD: ["07:30"] } } };
    const duration = { durationValue: 4, durationUnit: FhirPeriodUnit.Day };
    const unresolved = expect.objectContaining({ code: "timing-required" });
    for (const dosage of wireViews(row)) {
      expect(() => nextDueDoses(dosage, request)).toThrowError(unresolved);
      expect(() => nextDueDosesDetailed(dosage, request)).toThrowError(unresolved);
      expect(() => calculateTotalUnits({ dosage, ...request, ...duration })).toThrowError(unresolved);
      const expected = ["2027-01-02T07:30:00+00:00", "2027-01-04T07:30:00+00:00"];
      expect(nextDueDoses(dosage, early)).toEqual(expected);
      expect(nextDueDosesDetailed(dosage, early).map(item => item.time)).toEqual(expected);
      expect(calculateTotalUnits({ dosage, ...early, ...duration })).toMatchObject({ totalUnits: 20, unit: "mL" });
    }
  });
});

import { courseFromAdministrations } from "../src/canonical/compile";
import type { CanonicalAdministration } from "../src";

describe("Authored breakfast positions and member-specific waits", () => {
  const day = FhirPeriodUnit.Day;
  const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
  const system = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";
  it.each([["QD", undefined, 1], ["QD", 1, 1], ["BID", undefined, 2]] as const)(
    "keeps the written breakfast clock and only independently prescribed doses (%s, frequency %s)",
    (code, frequency, units) => {
      const row: FhirDosage = {
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        timing: { code: { coding: [{ system, code }] }, repeat: {
          ...(frequency === undefined ? {} : { frequency }), period: 1, periodUnit: day,
          when: [EventTiming.Breakfast], timeOfDay: ["09:00:00"]
        } }
      };
      const expected = units === 1
        ? ["2027-01-04T09:00:00+00:00", "2027-01-05T09:00:00+00:00"]
        : ["2027-01-04T08:00:00+00:00", "2027-01-04T09:00:00+00:00"];
      const actual = wireViews(row).map(dosage => ({
        due: nextDueDoses(dosage, query),
        units: calculateTotalUnits({ dosage, ...query, durationValue: 1, durationUnit: day }).totalUnits
      }));
      for (const result of actual) expect(result).toEqual({ due: expected, units });
    }
  );

  it("keeps unequal waits on their own members and refuses an unresolved dialysis opening", () => {
    const event = { coding: [{ system: "urn:clinic:events", code: "dialysis-slot" }] };
    const scheduled = (wait: number, value: number): CanonicalAdministration => ({
      kind: "administration", onsetDays: wait, amounts: [{ quantity: { value, unit: "tab" } }],
      schedule: { recurrence: { frequency: 1, period: 1, periodUnit: day, clocks: ["09:00:00"] } }
    });
    const dialysis: CanonicalAdministration = {
      ...scheduled(3, 2), phaseStart: { anchor: "coded-event", contextCode: event }
    };
    const course = courseFromAdministrations([scheduled(1, 1), dialysis], "");
    const exported = projectCanonicalCourse(course);
    for (const dosage of [course, exported.fhir, exported.fhirNext]) {
      const [stage] = importCanonicalCourse(dosage).stages;
      expect(stage.start).toBeUndefined();
      expect(stage.administrations[0].phaseOrigin).toMatchObject({ value: 1, unit: "d" });
      expect(stage.administrations[1]).toMatchObject({
        onsetDays: 3, phaseStart: { anchor: "coded-event", contextCode: event }
      });
      expect(() => nextDueDoses(dosage, query)).toThrowError("requires a treatment-start offset");
      expect(() => calculateTotalUnits({ dosage, ...query, durationValue: 4, durationUnit: day }))
        .toThrowError("requires a treatment-start offset");
    }
  });
});
