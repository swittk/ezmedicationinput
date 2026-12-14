import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, EventTiming, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDoses, nextDueDosesDetailed, parseSig, projectCanonicalCourse, toDosageDetails,
  type CanonicalCourse, type FhirDosage
} from "../src/index";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("Shared daily allowance across actual cycle slices and timing daughters", () => {
  const day = FhirPeriodUnit.Day, hour = FhirPeriodUnit.Hour;
  const start = "2027-01-01T00:00:00Z";
  const q = { orderedAt: start, from: start, timeZone: "UTC", limit: 3 };
  const forms = (course: CanonicalCourse) => {
    const projected = projectCanonicalCourse(course);
    return [course, fresh(projected.fhir), fresh(projected.fhirNext)];
  };
  const parsedForms = (source: string) => {
    const parsed = parseSig(source);
    return [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)];
  };
  const cycleCourse = (split: boolean, track: boolean): CanonicalCourse => {
    const member: CanonicalCourse["stages"][number]["administrations"][number] = {
      kind: "administration", sourceMember: 0, phaseOrigin: { value: 0, unit: day },
      amounts: [{ quantity: { value: 1, unit: "tab" } }], asNeeded: true,
      schedule: { recurrence: { frequency: 1, period: 1, periodUnit: day,
        clocks: ["08:00:00", "20:00:00"], courseLength: { value: 3, unit: day } } }
    };
    const cut = { anchor: "treatment-start" as const, displacement: { value: 12, unit: hour } };
    return { kind: "course",
      ...(track ? { trackCycles: [{ members: [0], interval: { value: 1, unit: day }, count: 2 }] }
        : { cycleInterval: { value: 1, unit: day }, cycleCount: 2 }),
      stages: split ? [{ end: cut, administrations: [member] }, { start: cut, administrations: [member] }]
        : [{ administrations: [member] }]
    };
  };
  it.each([false, true])("retains one daily use across a noon stage cut with track cycles %s", track => {
    for (const split of [false, true]) for (const dosage of forms(cycleCourse(split, track))) {
      const course = importCanonicalCourse(dosage);
      expect(course.stages.map(stage => stage.administrations[0].sourceMember)).toEqual(split ? [0, 0] : [0]);
      const expected = ["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00", "2027-01-02T08:00:00+00:00"];
      expect(nextDueDoses(dosage, q)).toEqual(expected);
      expect(nextDueDosesDetailed(dosage, q).map(dose => dose.time)).toEqual(expected);
      expect(calculateTotalUnits({ dosage, ...q, durationValue: 1, durationUnit: day }))
        .toMatchObject({ totalUnits: 1, unit: "tab" });
      expect(calculateTotalUnits({ dosage, ...q, durationValue: 2, durationUnit: day }))
        .toMatchObject({ totalUnits: 3, unit: "tab" });
      const used = { ...q, from: "2027-01-01T07:30:00Z", priorDoseTimes: ["2027-01-01T07:00:00Z"], limit: 2 };
      expect(nextDueDoses(dosage, used)).toEqual(["2027-01-02T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...used, durationValue: 16, durationUnit: hour }))
        .toMatchObject({ totalUnits: 0 });
      const late = { ...used, from: "2027-01-01T19:00:00Z" };
      expect(nextDueDoses(dosage, late)).toEqual(["2027-01-02T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...late, durationValue: 4, durationUnit: hour }))
        .toMatchObject({ totalUnits: 0 });
    }
  });
  it.each([["once", 1], ["twice", 2]] as const)(
    "shares the complete %s-daily PRN allowance across clock and meal daughters", (cadence, maximum) => {
      const source = "Take 1 tablet " + cadence + " daily as needed at 08:00 and 30 minutes before or 1 hour after dinner";
      for (const dosage of parsedForms(source)) {
        const members = importCanonicalCourse(dosage).stages[0].administrations;
        expect(members).toHaveLength(3);
        const shared = members[0].schedule?.recurrence?.sharedCount;
        expect(shared?.sameAdministration).toBe(true);
        expect(members.map(member => member.schedule?.recurrence?.sharedCount?.groupId))
          .toEqual([shared!.groupId, shared!.groupId, shared!.groupId]);
        expect(members.map(member => member.schedule?.recurrence?.frequency)).toEqual([maximum, maximum, maximum]);
        const choices = members.filter(member => member.choice);
        expect(choices).toHaveLength(2);
        for (const [index, member] of choices.entries()) {
          const { groupId, branchId } = member.choice!;
          const selected = { ...q, eventClock: { CV: "18:00", ACV: "18:00", PCV: "18:00" }, limit: 2,
            alternativeChoices: { [groupId]: branchId } };
          const expected = ["2027-01-01T08:00:00+00:00", maximum === 1
            ? "2027-01-02T08:00:00+00:00" : "2027-01-01T" + (index === 0 ? "17:30" : "19:00") + ":00+00:00"];
          expect(nextDueDoses(dosage, selected)).toEqual(expected);
          expect(nextDueDosesDetailed(dosage, selected).map(dose => dose.time)).toEqual(expected);
          expect(calculateTotalUnits({ dosage, ...selected, durationValue: 1, durationUnit: day }))
            .toMatchObject({ totalUnits: maximum, unit: "tab" });
          if (maximum === 1) {
            const used = { ...selected, from: "2027-01-01T07:00:00Z", priorDoseTimes: ["2027-01-01T06:00:00Z"] };
            expect(nextDueDoses(dosage, used)).toEqual(["2027-01-02T08:00:00+00:00", "2027-01-03T08:00:00+00:00"]);
            expect(calculateTotalUnits({ dosage, ...used, durationValue: 16, durationUnit: hour })).toMatchObject({ totalUnits: 0 });
          } else {
            const used = { ...selected, from: "2027-01-01T07:00:00Z", priorDoseTimes: ["2027-01-01T06:00:00Z"] };
            expect(nextDueDoses(dosage, used)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
            expect(calculateTotalUnits({ dosage, ...used, durationValue: 16, durationUnit: hour })).toMatchObject({ totalUnits: 1 });
            const exhausted = { ...used, priorDoseTimes: ["2027-01-01T05:00:00Z", "2027-01-01T06:00:00Z"] };
            expect(nextDueDoses(dosage, exhausted)).toEqual(["2027-01-02T08:00:00+00:00",
              "2027-01-02T" + (index === 0 ? "17:30" : "19:00") + ":00+00:00"]);
            expect(calculateTotalUnits({ dosage, ...exhausted, durationValue: 16, durationUnit: hour })).toMatchObject({ totalUnits: 0 });
          }
        }
        for (const locale of ["en", "th"]) {
          const text = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
          expect(text).toMatch(locale === "en" ? /\b0?8(?::00)?\s*am\b/i : /0?8[.:]00/);
          expect(text).toContain(locale === "en" ? "as needed" : "เมื่อจำเป็น");
          expect(text).toContain(locale === "en" ? "dinner" : "อาหารเย็น");
        }
      }
    });
  it("keeps independently supplied PRN administrations on independent allowances", () => {
    const rows: FhirDosage[] = [
      { asNeeded: true, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        timing: { repeat: { frequency: 1, period: 1, periodUnit: day, timeOfDay: ["08:00:00"] } } },
      { asNeeded: true, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        timing: { repeat: { frequency: 1, period: 1, periodUnit: day, when: [EventTiming["Before Dinner"]], offset: 30 } } }
    ];
    for (const dosage of [rows, fresh(toDosageDetails(rows))]) {
      const selected = { ...q, limit: 2, eventClock: { CV: "18:00", ACV: "18:00" } };
      expect(nextDueDoses(dosage, selected)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-01T17:30:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...selected, durationValue: 1, durationUnit: day })).toMatchObject({ totalUnits: 2 });
    }
  });
});

describe("Daily actual-use reservations across overlapping PRN cycles", () => {
  const day = FhirPeriodUnit.Day;
  const forms = (course: CanonicalCourse) => {
    const projected = projectCanonicalCourse(course);
    return [course, fresh(projected.fhir), fresh(projected.fhirNext)];
  };
  const course = (count: number, maximum: number, track: boolean): CanonicalCourse => ({
    kind: "course",
    ...(track ? { trackCycles: [{ members: [0], interval: { value: 1, unit: day }, count }] }
      : { cycleInterval: { value: 1, unit: day }, cycleCount: count }),
    stages: [{ administrations: [{ kind: "administration", sourceMember: 0,
      amounts: [{ quantity: { value: 1, unit: "tab" } }], asNeeded: true,
      schedule: { recurrence: { frequency: maximum, period: 1, periodUnit: day,
        clocks: maximum === 1 ? ["08:00:00"] : ["08:00:00", "20:00:00"],
        courseLength: { value: count + 1, unit: day } } } }] }]
  });
  const query = { orderedAt: "2027-01-02T00:00:00Z", timeZone: "UTC", limit: 3 };
  it.each([false, true])("assigns three recorded uses to three eligible daily allowances with track=%s", track => {
    const options = { ...query, from: "2027-01-04T07:00:00Z",
      priorDoseTimes: ["2027-01-03T05:00:00Z", "2027-01-04T05:00:00Z",
        "2027-01-04T06:00:00Z", "2027-01-04T06:30:00Z"] };
    const due = ["2027-01-05T08:00:00+00:00", "2027-01-05T08:00:00+00:00", "2027-01-05T08:00:00+00:00"];
    for (const dosage of forms(course(3, 1, track))) {
      expect(nextDueDoses(dosage, options)).toEqual(due);
      expect(nextDueDosesDetailed(dosage, options).map(row => row.time)).toEqual(due);
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 17, durationUnit: FhirPeriodUnit.Hour }).totalUnits)
        .toBe(0);
    }
  });
  it("honors a two-use daily quota before assigning history to the next course", () => {
    const options = { ...query, from: "2027-01-03T07:30:00Z", limit: 2,
      priorDoseTimes: ["2027-01-03T05:00:00Z", "2027-01-03T06:00:00Z", "2027-01-03T07:00:00Z"] };
    const due = ["2027-01-03T08:00:00+00:00", "2027-01-04T08:00:00+00:00"];
    for (const dosage of forms(course(2, 2, false))) {
      expect(nextDueDoses(dosage, options)).toEqual(due);
      expect(nextDueDosesDetailed(dosage, options).map(row => row.time)).toEqual(due);
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 16, durationUnit: FhirPeriodUnit.Hour }).totalUnits)
        .toBe(1);
    }
  });
  it("preserves the multiplicity of simultaneous recorded administrations", () => {
    const options = { ...query, from: "2027-01-03T07:00:00Z", limit: 2,
      priorDoseTimes: ["2027-01-03T05:00:00Z", "2027-01-03T05:00:00Z"] };
    const due = ["2027-01-04T08:00:00+00:00", "2027-01-04T08:00:00+00:00"];
    for (const dosage of forms(course(2, 1, false))) {
      expect(nextDueDoses(dosage, options)).toEqual(due);
      expect(nextDueDosesDetailed(dosage, options).map(row => row.time)).toEqual(due);
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 17, durationUnit: FhirPeriodUnit.Hour }).totalUnits)
        .toBe(0);
    }
  });
});

describe("Whole selected daily position coverage", () => {
  const day = FhirPeriodUnit.Day;
  const start = "2027-01-01T00:00:00Z";
  const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 3,
    eventClock: { ACV: "18:00", PCV: "18:00" } };
  const member = (frequency: number,
    recurrence: NonNullable<CanonicalCourse["stages"][number]["administrations"][number]["schedule"]>["recurrence"]) => ({
      kind: "administration" as const, asNeeded: true,
      amounts: [{ quantity: { value: 1, unit: "tab" } }],
      schedule: { recurrence: { frequency, period: 1, periodUnit: day,
        sharedCount: { groupId: "one-daily-allowance", sameAdministration: true as const }, ...recurrence } }
    });
  const course = (frequency: number, extraClock = false): CanonicalCourse => ({
    kind: "course", stages: [{ administrations: [
      member(frequency, { clocks: ["08:00:00"] }),
      { ...member(frequency, { anchors: [EventTiming["Before Dinner"]], offset: 30 }),
        choice: { groupId: "dinner-position", branchId: "before" } },
      { ...member(frequency, { anchors: [EventTiming["After Dinner"]], offset: 60 }),
        choice: { groupId: "dinner-position", branchId: "after" } },
      ...(extraClock ? [member(frequency, { clocks: ["22:00:00"] })] : [])
    ] }]
  });
  const forms = (native: CanonicalCourse) => {
    const wire = projectCanonicalCourse(native);
    return [native, fresh(wire.fhir), fresh(wire.fhirNext)];
  };
  it("does not count an unselected meal alternative as a missing third daily position", () => {
    for (const dosage of forms(course(3))) for (const branch of ["before", "after"]) {
      const options = { ...query, limit: 2, alternativeChoices: { "dinner-position": branch } };
      expect(nextDueDoses(dosage, options)).toEqual(["2027-01-01T08:00:00+00:00",
        "2027-01-01T" + (branch === "before" ? "17:30" : "19:00") + ":00+00:00"]);
      expect(() => calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: day }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });
  it("accepts the third independently selected clock on the same daily administration", () => {
    for (const dosage of forms(course(3, true))) for (const branch of ["before", "after"]) {
      const options = { ...query, alternativeChoices: { "dinner-position": branch } };
      expect(nextDueDoses(dosage, options)).toEqual(["2027-01-01T08:00:00+00:00",
        "2027-01-01T" + (branch === "before" ? "17:30" : "19:00") + ":00+00:00",
        "2027-01-01T22:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: day }))
        .toMatchObject({ totalUnits: 3, unit: "tab", quantityKind: "maximum" });
    }
  });
  it("keeps a once-daily allowance when an extra offered daypart has no clock", () => {
    const partitioned: CanonicalCourse = { kind: "course", stages: [{ administrations: [
      member(1, { clocks: ["08:00:00"] }), member(1, { anchors: [EventTiming.Afternoon] })
    ] }] };
    const unpartitioned: CanonicalCourse = { kind: "course", stages: [{ administrations: [
      member(1, { clocks: ["08:00:00"], anchors: [EventTiming.Afternoon] })
    ] }] };
    for (const native of [partitioned, unpartitioned]) for (const dosage of forms(native)) {
      expect(nextDueDoses(dosage, { ...query, limit: 2 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 1, durationUnit: day }))
        .toMatchObject({ totalUnits: 1, unit: "tab", quantityKind: "maximum" });
      expect(calculateTotalUnits({ dosage, ...query, eventClock: { AFT: "16:00" },
        durationValue: 1, durationUnit: day })).toMatchObject({ totalUnits: 1, unit: "tab" });
    }
  });
  it("keeps ordinary unshared daily positions outside the selected shared allowance", () => {
    const ordinary = member(1, { clocks: ["08:00:00"], anchors: [EventTiming.Afternoon],
      sharedCount: undefined });
    for (const dosage of forms({ kind: "course", stages: [{ administrations: [ordinary] }] })) {
      const options = { ...query, eventClock: { AFT: "16:00" }, limit: 2 };
      expect(nextDueDoses(dosage, options)).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T16:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: day }))
        .toMatchObject({ totalUnits: 2, unit: "tab", quantityKind: "maximum" });
    }
  });
  it("keeps an unresolved bedtime independent of the group's known clock", () => {
    const native: CanonicalCourse = { kind: "course", stages: [{ administrations: [
      member(2, { clocks: ["08:00:00"] }), member(2, { anchors: [EventTiming["Before Sleep"]] })
    ] }] };
    for (const dosage of forms(native)) {
      expect(() => calculateTotalUnits({ dosage, ...query, durationValue: 1, durationUnit: day }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
      expect(calculateTotalUnits({ dosage, ...query, eventClock: { HS: "22:00" },
        durationValue: 1, durationUnit: day })).toMatchObject({ totalUnits: 2, unit: "tab" });
    }
  });
});

describe("Shared selected daily allowance wording", () => {
  const forms = (course: CanonicalCourse) => {
    const wire = projectCanonicalCourse(course);
    return [course, fresh(wire.fhir), fresh(wire.fhirNext)];
  };
  const courseFor = (frequency: number | undefined, asNeeded = true): CanonicalCourse => {
    const recurrence = { frequency,
      ...(frequency === undefined ? {} : { period: 1, periodUnit: FhirPeriodUnit.Day }),
      sharedCount: { groupId: "selected-daily-positions", sameAdministration: true as const } };
    const member = { kind: "administration" as const, asNeeded,
      amounts: [{ quantity: { value: 1, unit: "tab" } }] };
    return { kind: "course", stages: [{ administrations: [
      { ...member, schedule: { recurrence: { ...recurrence, clocks: ["08:00:00"] } } },
      { ...member, choice: { groupId: "dinner-position", branchId: "before" },
        schedule: { recurrence: { ...recurrence, anchors: ["ACV" as EventTiming], offset: 30 } } },
      { ...member, choice: { groupId: "dinner-position", branchId: "after" },
        schedule: { recurrence: { ...recurrence, anchors: ["PCV" as EventTiming], offset: 60 } } }
    ] }] };
  };
  it.each([1, 2])("states the shared %s-per-day PRN allowance across clock and meal alternatives", frequency => {
    for (const input of forms(courseFor(frequency))) {
      for (const style of ["long", "short"] as const) {
        const en = formatSig(input, style, { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, style, { locale: "th", realizationMode: "normalized" });
        expect(en.split("Schedule sharing its limits")).toHaveLength(2);
        expect(th.split("ตารางให้ยาที่ใช้ข้อจำกัดร่วมกัน")).toHaveLength(2);
        expect(en.indexOf("Schedule sharing its limits")).toBeLessThan(en.indexOf("8:00"));
        expect(en).toContain("30 minutes before dinner");
        expect(en).toContain("1 hour after dinner");
        expect(th).toContain("ก่อนอาหารเย็น");
        expect(th).toContain("หลังอาหารเย็น");
        expect(th).toMatch(/0?8:00/u);
        if (style === "long") {
          expect(en).toContain(frequency === 1 ? "once daily" : "twice daily");
          expect(en).toContain("1 tablet");
          expect(en).toContain("as needed");
          if (frequency === 1) expect(th).toContain("วันละครั้ง");
          else expect(th).toMatch(/วันละ\s*(?:2|สอง)\s*ครั้ง/u);
        }
      }
    }
  });
  it.each([
    [undefined, true],
    [1, false]
  ] as const)("keeps identity-only timing plain when frequency=%s and PRN=%s", (frequency, asNeeded) => {
    for (const input of forms(courseFor(frequency, asNeeded))) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .not.toContain("Schedule sharing its limits");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .not.toContain("ตารางให้ยาที่ใช้ข้อจำกัดร่วมกัน");
    }
  });
});
