import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src/index";
import * as review627886 from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const views = (parsed: ReturnType<typeof parseSig>) => [
  fresh(parsed.meta.canonical.course!),
  fresh(toFhirR5Dosages(parsed.fhir, parsed.course)),
  fresh(parsed.fhirNext)
];

describe("FULL6278860982 selected clinical wording and provider boundaries", () => {
  it("I01 keeps Thai hourly limits distinct from a total count and from the prescribed interval", () => {
    for (const [source, unit] of [
      ["ไม่เกิน 2 ครั้งต่อชั่วโมง", "h"], ["ไม่เกิน 2 ครั้ง ต่อ ชั่วโมง", "h"],
      ["ไม่เกิน 2 ครั้งต่อชั่วโมงละ", "h"], ["ไม่เกิน 2 ครั้งต่อวัน", "d"],
      ["ไม่เกิน 2 ครั้ง", undefined]
    ] as const) {
      const parsed = parseSig(source, { locale: "th" }), saved = structuredClone(parsed);
      for (const input of views(parsed)) {
        const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
        const repeat = member.schedule?.recurrence;
        expect(repeat?.occurrenceCap).toEqual(unit ? { max: 2, period: 1, periodUnit: unit } : undefined);
        expect(repeat?.countMax).toBe(unit ? undefined : 2);
        expect(repeat?.frequency).toBeUndefined();
        expect(member.amounts).toBeUndefined();
        expect(input).toStrictEqual(before);
      }
      expect(parsed).toStrictEqual(saved);
    }
    const parsed = parseSig("รับประทาน 1 เม็ด ทุก 20 นาที, ไม่เกิน 2 ครั้งต่อชั่วโมง", { locale: "th" });
    const from = "2027-01-01T08:00:00Z", window = { from, orderedAt: from, timeZone: "UTC", limit: 4 };
    for (const input of views(parsed)) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ period: 20, periodUnit: "min",
        occurrenceCap: { max: 2, period: 1, periodUnit: "h" } });
      expect(nextDueDoses(input, window)).toEqual(["08:00", "08:20", "09:00", "09:20"].map(
        clock => "2027-01-01T" + clock + ":00+00:00"));
      expect(calculateTotalUnits({ dosage: input, ...window, durationValue: 2, durationUnit: FhirPeriodUnit.Hour }))
        .toMatchObject({ totalUnits: 4, unit: "tab" });
      expect(input).toStrictEqual(before);
    }
  });
});

describe("FULL6278860982 clinical comparison, admission and wording", () => {
  const day = review627886.FhirPeriodUnit.Day;
  const daily = () => ({ frequency: 1, period: 1, periodUnit: day });
  it("I08 starts NEXT after the last infusion admitted with recorded rolling history", () => {
    const native: review627886.CanonicalCourse = { kind: "course", stages: [
      { administrations: [{
        kind: "administration", sourceMember: 0,
        amounts: [{ quantity: { value: 250, unit: "mL" } }],
        schedule: {
          explicitEvents: ["2027-01-02T08:00:00Z", "2027-01-02T20:00:00Z"],
          recurrence: { courseLength: { value: 1, unit: "d", comparator: "~" },
            occurrenceDuration: 12, occurrenceDurationUnit: review627886.FhirPeriodUnit.Hour }
        },
        limits: [{ scope: "period", amount: { value: 250, unit: "mL" }, period: { value: 24, unit: "h" } }]
      }] },
      { start: { anchor: "previous-phase-next-day" }, administrations: [{
        kind: "administration", sourceMember: 1,
        amounts: [{ quantity: { value: 500, unit: "mL" } }],
        schedule: { recurrence: { ...daily(), clocks: ["09:00:00"], count: 1 } }
      }] }
    ] };
    const original = structuredClone(native), projected = review627886.projectCanonicalCourse(native);
    const start = "2027-01-02T00:00:00Z";
    for (const input of [native, fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const before = structuredClone(input);
      for (const [prior, infusion, successor, januaryThird] of [
        ["2027-01-01T18:00:00Z", "2027-01-02T20:00:00+00:00", "2027-01-04T09:00:00+00:00", 0],
        ["2027-01-01T08:00:00Z", "2027-01-02T08:00:00+00:00", "2027-01-03T09:00:00+00:00", 500],
        [undefined, "2027-01-02T08:00:00+00:00", "2027-01-03T09:00:00+00:00", 500]
      ] as const) {
        const options = { orderedAt: start, from: start, timeZone: "UTC", limit: 10,
          ...(prior ? { priorDoseTimes: [prior] } : {}) };
        const saved = structuredClone(options);
        expect(nextDueDoses(input, options)).toEqual([infusion, successor]);
        expect(review627886.nextDueDosesDetailed(input, options).map(dose =>
          [dose.time, dose.administration.amounts?.[0].quantity?.value])).toEqual([[infusion, 250], [successor, 500]]);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 7, durationUnit: day }))
          .toMatchObject({ totalUnits: 750, unit: "mL" });
        expect(calculateTotalUnits({ dosage: input, ...options, from: "2027-01-03T00:00:00Z",
          durationValue: 1, durationUnit: day }).totalUnits).toBe(januaryThird);
        expect(options).toStrictEqual(saved);
      }
      expect(input).toStrictEqual(before);
    }
    expect(native).toStrictEqual(original);
  });
});
