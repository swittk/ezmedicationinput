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

function unresolved(order: ReturnType<typeof orders>[number], clocks = ["21:00:00"]) {
  const members = importCanonicalCourse(order).stages[0].administrations;
  expect(members).toHaveLength(1);
  expect(members[0].amounts?.[0]?.quantity?.value).toBe(1);
  expect(members[0].schedule?.recurrence?.clocks).toEqual(["08:00:00", "21:00:00"]);
  expect(members[0].conditionTarget?.timeOfDay).toEqual(clocks);
  expect(members[0].conditionAllocationUnresolved).toBe(true);
  const error = expect.objectContaining({ code: "condition-allocation-unresolved" });
  expect(() => nextDueDoses(order, query)).toThrowError(error);
  expect(() => nextDueDosesDetailed(order, query)).toThrowError(error);
  expect(() => calculateTotalUnits({ ...query, dosage: order })).toThrowError(error);
  return members[0].syntax!.instructionGraph!.actions;
}

describe("Signed bounded times on measured medication orders", () => {
  it.each([
    "Take 1 tablet at 8 am and 9 pm. Hold the dose between 8 pm and 10 pm.",
    "Take 1 tablet at 8 am and 9 pm. Hold the dose from 8 pm to 10 pm.",
    "Take 1 tablet at 8 am and 9 pm. Hold 1 tablet from 8 pm to 10 pm.",
    "Instill 1 drop in right eye at 8 am and 9 pm. Hold the right eye dose 8 pm to 10 pm."
  ])("retains the open conflict without creating an endpoint dose in %s", source => {
    for (const order of orders(source)) {
      const actions = unresolved(order);
      expect(actions).toHaveLength(1);
      expect(actions[0].predicate.semanticClass).toBe("withhold-administration");
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(order, "long", { locale, realizationMode: "normalized" });
        expect(text).toContain("20:00");
        expect(text).toContain("22:00");
      }
    }
  });

  it.each([
    "Take 1 tablet at 8 am and 9 pm. Do not take 1 tablet between 8 pm and 10 pm.",
    "Take 1 tablet at 8 am and 9 pm. Do not take 1 tablet from 8 pm to 10 pm.",
    "รับประทาน 1 เม็ด เวลา 08:00 และ 21:00. ห้ามรับประทาน 1 เม็ด ตั้งแต่ 20:00 ถึง 22:00"
  ])("retains the measured prohibition and both time bounds in %s", source => {
    for (const order of orders(source)) {
      const actions = unresolved(order);
      expect(actions).toHaveLength(1);
      expect(actions[0].polarity).toBe(AdvicePolarity.Negate);
      expect(actions[0].args.some(a => a.role === AdviceArgumentRole.Time)).toBe(true);
      const text = formatSig(order, "long", { locale: "th", realizationMode: "normalized" });
      expect(text).toContain("ห้าม");
      expect(text).toContain("20:00");
      expect(text).toContain("22:00");
    }
  });

  it("keeps both standing positions in an overnight restriction", () => {
    for (const order of orders("Take 1 tablet at 8 am and 9 pm. Do not take 1 tablet from 8 pm to 10 am."))
      unresolved(order, ["08:00:00", "21:00:00"]);
  });

  it("omits the Friday evening dose alone when a date restriction resolves the conflict", () => {
    for (const order of orders("Take 1 tablet at 8 am and 9 pm. Do not take 1 tablet from 8 pm to 10 pm on Friday.")) {
      const due = nextDueDoses(order, query);
      expect(due).toContain("2027-01-08T08:00:00+00:00");
      expect(due).not.toContain("2027-01-08T21:00:00+00:00");
      expect(due).toContain("2027-01-09T21:00:00+00:00");
      expect(calculateTotalUnits({ ...query, dosage: order })).toMatchObject({ totalUnits: 13, unit: "tab" });
    }
  });

  it.each([
    "Take 1 tablet at 8 am and 9 pm. Do not take 2 tablets between 8 pm and 10 pm.",
    "Instill 1 drop in right eye at 8 am and 9 pm. Hold the left eye dose 8 pm to 10 pm."
  ])("keeps a restriction on another amount or site separate in %s", source => {
    for (const order of orders(source)) {
      const members = importCanonicalCourse(order).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity?.value).toBe(1);
      expect(nextDueDoses(order, query).slice(0, 2))
        .toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T21:00:00+00:00"]);
      expect(calculateTotalUnits({ ...query, dosage: order })).toMatchObject({ totalUnits: 14 });
    }
  });
});

it.each([
  ["Take 1 tablet at 8 am and 9 pm. Do not take 1 tablet from 8 pm to 10 pm on Tuesday and Friday.", ["05", "08"], 12],
  ["รับประทาน 1 เม็ด เวลา 08:00 และ 21:00. ห้ามรับประทาน 1 เม็ด ตั้งแต่ 20:00 ถึง 22:00 ในวันศุกร์.", ["08"], 13]
] as const)("omits only the conflicting evening doses in %s", (source, days, totalUnits) => {
  for (const order of orders(source)) {
    const due = nextDueDoses(order, query);
    for (const day of days) {
      expect(due).toContain(`2027-01-${day}T08:00:00+00:00`);
      expect(due).not.toContain(`2027-01-${day}T21:00:00+00:00`);
    }
    expect(due).toContain("2027-01-09T21:00:00+00:00");
    expect(calculateTotalUnits({ ...query, dosage: order })).toMatchObject({ totalUnits, unit: "tab" });
  }
});

it("keeps a calendar restriction on its recipient before another independent order", () => {
  for (const order of orders("Take 1 tablet at 8 am and 9 pm. Do not take 1 tablet on Friday. Take 2 tablets on Monday.")) {
    const due = nextDueDoses(order, query);
    expect(due.some(time => time.startsWith("2027-01-08"))).toBe(false);
    expect(due).toContain("2027-01-09T21:00:00+00:00");
    expect(calculateTotalUnits({ ...query, dosage: order })).toMatchObject({ totalUnits: 14, unit: "tab" });
  }
});

it("keeps a standalone signed calendar instruction non-executable", () => {
  const original = orders("Do not take 1 tablet from 8 pm to 10 pm on Friday.");
  const labels = new Set(original.flatMap(order => (["en", "th"] as const).map(locale =>
    formatSig(order, "long", {locale, realizationMode: "normalized"}))));
  for (const order of [...original, ...[...labels].flatMap(label => orders(label))]) {
    const rows = importCanonicalCourse(order).stages.flatMap(stage => stage.administrations);
    expect(rows.flatMap(row => row.amounts ?? [])).toEqual([]);
    expect(rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? [])).toMatchObject([{
      predicate: {lemma: "take"}, polarity: "negate", args: [
        {role: "amount", quantity: {value: 1, unit: "tab"}},
        {role: "time", normalized: "20:00:00–22:00:00"}, {role: "time", normalized: "fri"}
      ]
    }]);
    expect(nextDueDoses(order, query)).toEqual([]);
    expect(calculateTotalUnits({...query, dosage: order}).totalUnits).toBe(0);
  }
});
