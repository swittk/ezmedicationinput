import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse,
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

describe("Selected medication and physical interval complements", () => {
  it.each([
    "Take 1 tablet at 8 am and 9 pm. Do not take your 8 pm to 10 pm dose.",
    "Take 1 tablet at 8 am and 9 pm. Do not take the medication from 8 pm to 10 pm.",
    "Take 1 tablet at 8 am and 9 pm. Hold the medicine from 8 pm to 10 pm.",
    "Take 1 tablet at 8 am and 9 pm. Hold your dose between 8 pm and 10 pm.",
    "รับประทาน 1 เม็ด เวลา 08:00 และ 21:00. ห้ามรับประทานยาโดส 20:00 ถึง 22:00"
  ])("keeps both explicit boundaries with the target in %s", source => {
    for (const order of orders(source)) {
      expect(unresolved(order)).toHaveLength(1);
      const en = formatSig(order, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(order, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toMatch(/8 pm to 10 pm|20:00.+22:00/);
      expect(th).toMatch(/20:00.+22:00/);
    }
  });

  it.each([
    "Take 1 tablet at 8 am and 9 pm. Do not take the medicine from 8 pm to 10 pm on Friday.",
    "Take 1 tablet at 8 am and 9 pm. Hold your 8 pm to 10 pm dose on Friday.",
    "รับประทาน 1 เม็ด เวลา 08:00 และ 21:00. ห้ามรับประทานยาโดส 20:00 ถึง 22:00 วันศุกร์"
  ])("retains a Friday qualifier on the selected window in %s", source => {
    for (const order of orders(source)) {
      const due = nextDueDoses(order, query);
      expect(due).toContain("2027-01-08T08:00:00+00:00");
      expect(due).not.toContain("2027-01-08T21:00:00+00:00");
      expect(due).toContain("2027-01-09T21:00:00+00:00");
      expect(calculateTotalUnits({ ...query, dosage: order })).toMatchObject({ totalUnits: 13, unit: "tab" });
    }
  });

  it.each([
    "Take 1 tablet at 8 am and 9 pm. Hold the medication bottle from 8 pm to 10 pm.",
    "Take 1 tablet at 8 am and 9 pm. Hold your breath from 8 pm to 10 pm.",
    "Take 1 tablet at 8 am and 9 pm. Do not take the medication from 6 pm to 7 pm."
  ])("keeps independent physical and disjoint time readings in %s", source => {
    for (const order of orders(source)) {
      const members = importCanonicalCourse(order).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence?.clocks).toEqual(["08:00:00", "21:00:00"]);
      expect(nextDueDoses(order, query).slice(0, 2))
        .toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T21:00:00+00:00"]);
      expect(calculateTotalUnits({ ...query, dosage: order })).toMatchObject({ totalUnits: 14, unit: "tab" });
    }
  });
});

describe("Closed physical Actions beyond a complete measured schedule", () => {
  it.each([
    ["hold the inhaler from 8 pm to 10 pm", "hold", "retain", "the inhaler", "from 8 pm to 10 pm"],
    ["hold the syringe from 8 pm to 10 pm.", "hold", "retain", "the syringe", "from 8 pm to 10 pm"],
    ["close the bottle at 9 pm", "close", "manipulate", "the bottle", "9 pm"],
    ["check blood pressure at 9 pm.", "check", "observe", "blood pressure", "9 pm"]
  ])("retains independent advice without taking a scheduled dose away: %s", (tail, lemma, kind, nominal, time) => {
    const p = parseSig("Take 1 tablet at 8 am and 9 pm. " + tail);
    expect(p.meta.leftoverText).toBeUndefined();
    const measured = p.meta.canonical.clauses.filter(clause => !!clause.dose);
    expect(measured.map(clause => clause.dose)).toEqual([expect.objectContaining({ value: 1, unit: "tab" })]);
    expect(measured[0]?.schedule?.timeOfDay).toEqual(["08:00:00", "21:00:00"]);
    const actions = p.meta.canonical.clauses.flatMap(clause => clause.instructionGraph?.actions ?? []);
    expect(actions).toEqual([expect.objectContaining({
      predicate: expect.objectContaining({ lemma, semanticClass: kind }),
      args: [expect.objectContaining({ text: nominal }), expect.objectContaining({ role: "time", text: time })]
    })]);
    for (const order of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
      const wire = JSON.parse(JSON.stringify(order));
      expect(nextDueDoses(wire, query).slice(0, 2))
        .toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T21:00:00+00:00"]);
      expect(calculateTotalUnits({ ...query, dosage: wire })).toMatchObject({ totalUnits: 14, unit: "tab" });
    }
  });
});

describe("Direct clock restrictions on a standing dose", () => {
  it.each([
    "Take 1 tablet at 8 am and 9 pm. Do not take 8 pm to 10 pm.",
    "Take 1 tablet at 8 am and 9 pm. Do not take 20:00 to 22:00.",
    "Take 1 tablet at 8 am and 9 pm. Do not take between 8 pm and 10 pm.",
    "Take 1 tablet at 8 am and 9 pm. Hold 20:00 to 22:00.",
    "รับประทาน 1 เม็ด เวลา 08:00 และ 21:00. งดยาตั้งแต่ 20:00 ถึง 22:00",
    "รับประทาน 1 เม็ด เวลา 08:00 และ 21:00. ห้ามรับประทานยา 20:00 ถึง 22:00",
    "รับประทาน 1 เม็ด เวลา 08:00 และ 21:00. ห้ามรับประทานยาตั้งแต่ 20:00 ถึง 22:00",
    "รับประทาน 1 เม็ด เวลา 08:00 และ 21:00. งดยาตั้งแต่ ๒๐:๐๐ ถึง ๒๒:๐๐",
    "รับประทาน 1 เม็ด เวลา 08:00 และ 21:00. งดยาตั้งแต่เวลา 20:00 ถึง 22:00"
  ])("retains both boundaries and isolates the conflicting evening dose in %s", source => {
    for (const order of orders(source)) {
      const actions = unresolved(order);
      expect(actions).toHaveLength(1);
      expect(actions[0].predicate.semanticClass).not.toBe("retain");
      expect(actions[0].args).toEqual([expect.objectContaining({ role: "time", normalized: "20:00–22:00" })]);
      const en = formatSig(order, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(order, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toMatch(/8 pm.+10 pm|20:00.+22:00/);
      expect(th).toMatch(/(?:งด|ห้าม).+20:00.+22:00/);
    }
  });

  it.each([
    "Take 1 tablet at 8 am and 9 pm. Do not take 8 pm to 10 pm on Friday.",
    "Take 1 tablet at 8 am and 9 pm. Hold 8 pm to 10 pm on Friday.",
    "รับประทาน 1 เม็ด เวลา 08:00 และ 21:00. ห้ามรับประทานยา 20:00 ถึง 22:00 วันศุกร์",
    "รับประทาน 1 เม็ด เวลา 08:00 และ 21:00. งดยาตั้งแต่ 20:00 ถึง 22:00 วันศุกร์"
  ])("keeps the interval scoped to Friday in %s", source => {
    for (const order of orders(source)) {
      const due = nextDueDoses(order, query);
      expect(due).toContain("2027-01-08T08:00:00+00:00");
      expect(due).not.toContain("2027-01-08T21:00:00+00:00");
      expect(due).toContain("2027-01-09T21:00:00+00:00");
      expect(calculateTotalUnits({ ...query, dosage: order })).toMatchObject({ totalUnits: 13, unit: "tab" });
    }
  });

  it.each([
    "Take 1 tablet at 8 am and 9 pm. Do not drive 20:00 to 22:00.",
    "Take 1 tablet at 8 am and 9 pm. Hold the medication bottle 20:00 to 22:00.",
    "Take 1 tablet at 8 am and 9 pm. Do not take 18:00 to 19:00.",
    "รับประทาน 1 เม็ด เวลา 08:00 และ 21:00. งดยาตั้งแต่ 18:00 ถึง 19:00"
  ])("preserves both daily slots outside a medication conflict in %s", source => {
    for (const order of orders(source)) {
      expect(nextDueDoses(order, query).slice(0, 2))
        .toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T21:00:00+00:00"]);
      expect(calculateTotalUnits({ ...query, dosage: order })).toMatchObject({ totalUnits: 14, unit: "tab" });
    }
  });
});
