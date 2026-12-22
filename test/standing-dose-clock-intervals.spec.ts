import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdvicePolarity, calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

function orders(source: string) {
  const p = parseSig(source);
  const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  return [p.meta.canonical.course!, wire(p.fhir), wire(p.fhirNext), wire(toFhirR5Dosages(p.fhir, p.course))];
}

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 16, durationValue: 7, durationUnit: FhirPeriodUnit.Day };

function incompatible(order: ReturnType<typeof orders>[number]) {
  const members = importCanonicalCourse(order).stages[0].administrations;
  expect(members).toHaveLength(1);
  expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
  expect(members[0].schedule?.recurrence?.clocks).toEqual(["08:00:00", "21:00:00"]);
  expect(members[0].conditionTarget?.timeOfDay).toEqual(["21:00:00"]);
  expect(members[0].conditionAllocationUnresolved).toBe(true);
  const unresolved = expect.objectContaining({ code: "condition-allocation-unresolved" });
  expect(() => nextDueDoses(order, query)).toThrowError(unresolved);
  expect(() => nextDueDosesDetailed(order, query)).toThrowError(unresolved);
  expect(() => calculateTotalUnits({ ...query, dosage: order })).toThrowError(unresolved);
  return members[0].syntax!.instructionGraph!.actions;
}

describe("Clock restrictions on a standing dose", () => {
  it.each([
    "Take 1 tablet at 8 am and 9 pm. Hold the dose 8 pm to 10 pm.",
    "Take 1 tablet at 8 am and 9 pm. Hold the 8 pm to 10 pm dose.",
    "รับประทาน 1 เม็ด เวลา 08:00 และ 21:00. งดยามื้อ 20:00 ถึง 22:00"
  ])("retains the whole nominal without dispensing a conflicting slot in %s", source => {
    for (const order of orders(source)) {
      const actions = incompatible(order);
      expect(actions).toHaveLength(1);
      const object = actions[0].args.find(arg => arg.role === AdviceArgumentRole.Object);
      expect(object?.text).toMatch(/8 pm to 10 pm|20:00 ถึง 22:00/);
      for (const locale of ["en", "th"] as const) {
        expect(formatSig(order, "long", { locale, realizationMode: "normalized" })).toContain("20:00–22:00");
      }
    }
  });

  it.each([
    "Take 1 tablet at 8 am and 9 pm. Do not take 1 tablet at 8 pm to 10 pm.",
    "Take 1 tablet at 8 am and 9 pm. Do not take 1 tablet at 9 pm.",
    "รับประทาน 1 เม็ด เวลา 08:00 และ 21:00. ห้ามรับประทาน 1 เม็ด เวลา 21:00."
  ])("keeps the negative administration on an unresolved target in %s", source => {
    for (const order of orders(source)) {
      const actions = incompatible(order);
      expect(actions).toHaveLength(1);
      expect(actions[0].polarity).toBe(AdvicePolarity.Negate);
    }
  });

  it("excludes only the Friday evening position while retaining both bounds", () => {
    for (const order of orders("Take 1 tablet at 8 am and 9 pm. Hold the 8 pm to 10 pm dose on Friday.")) {
      expect(calculateTotalUnits({ ...query, dosage: order })).toMatchObject({ totalUnits: 13, unit: "tab" });
      const due = nextDueDoses(order, query).map(time => time.slice(0, 16));
      expect(due).toContain("2027-01-08T08:00");
      expect(due).not.toContain("2027-01-08T21:00");
      expect(due).toContain("2027-01-09T21:00");
      for (const locale of ["en", "th"] as const) {
        expect(formatSig(order, "long", { locale, realizationMode: "normalized" })).toContain("20:00–22:00");
      }
    }
  });

  it.each([
    "Take 1 tablet at 8 am and 9 pm. If dizzy, hold the 8 pm to 10 pm dose.",
    "รับประทาน 1 เม็ด เวลา 08:00 และ 21:00. ถ้าเวียนศีรษะ งดยามื้อ 20:00 ถึง 22:00"
  ])("uses the condition only on the matching evening position in %s", source => {
    for (const order of orders(source)) {
      const held = { ...query, evaluateCondition: () => false };
      const active = { ...query, evaluateCondition: () => true };
      expect(calculateTotalUnits({ ...held, dosage: order })).toMatchObject({ totalUnits: 7, unit: "tab" });
      expect(calculateTotalUnits({ ...active, dosage: order })).toMatchObject({ totalUnits: 14, unit: "tab" });
      expect(nextDueDoses(order, held).every(time => time.slice(11, 16) === "08:00")).toBe(true);
      for (const locale of ["en", "th"] as const) {
        expect(formatSig(order, "long", { locale, realizationMode: "normalized" })).toContain("20:00–22:00");
      }
    }
  });

  it("keeps an explicitly different amount disjoint", () => {
    for (const order of orders("Take 1 tablet at 8 am and 9 pm. Do not take 2 tablets at 8 pm to 10 pm.")) {
      expect(calculateTotalUnits({ ...query, dosage: order })).toMatchObject({ totalUnits: 14, unit: "tab" });
    }
  });

  it("preserves an independent ten tablet instruction at ten pm", () => {
    for (const order of orders("Take 1 tablet at 8 pm. Take 10 tablets at 10 pm.")) {
      expect(calculateTotalUnits({ ...query, dosage: order })).toMatchObject({ totalUnits: 77, unit: "tab" });
    }
  });
});

it("keeps a nominal Friday Clock window off a separately administered amount at the same clock", () => {
  const source = "Take 1 tablet at 8 am and 9 pm. Hold the 8 pm to 10 pm dose on Friday. Take 2 tablets at 9 pm.";
  for (const order of orders(source)) {
    const all = importCanonicalCourse(order).stages.flatMap(stage => stage.administrations);
    expect(all.map(row => row.amounts?.[0]?.quantity.value)).toEqual([1, 1, 2]);
    expect(all.flatMap(row => row.syntax?.instructionGraph?.actions ?? []).map(action => action.sourceText)).toEqual([
      "Hold the 8 pm to 10 pm dose on Friday"
    ]);
    const due = nextDueDosesDetailed(order, { ...query, limit: 24 });
    expect(due.filter(x => x.time.startsWith("2027-01-08")).map(x =>
      [x.time.slice(11, 16), x.administration.amounts?.[0]?.quantity.value])).toEqual([["08:00", 1], ["21:00", 2]]);
    expect(calculateTotalUnits({ ...query, dosage: order }).totalUnits).toBe(27);
  }
});

it("does not turn a weekday alternative on the same interval nominal into an exclusion", () => {
  const source = "Take 1 tablet at 8 am and 9 pm. Hold the 8 pm to 10 pm dose on Monday or Friday.";
  for (const order of orders(source)) {
    const [member] = importCanonicalCourse(order).stages[0].administrations;
    expect(member.schedule?.recurrence?.clocks).toEqual(["08:00:00", "21:00:00"]);
    expect(member.schedule?.recurrence?.dayOfWeek).toBeUndefined();
    expect(calculateTotalUnits({ ...query, dosage: order }).totalUnits).toBe(14);
  }
});
