import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, nextDueDoses, nextDueDosesDetailed, parseSig } from "../src";

const start = "2027-01-04T00:00:00Z"; // a Monday
const query = { orderedAt: start, from: start, timeZone: "UTC", eventClock: { MORN: "08:00", CM: "08:00", HS: "22:00" } };
const views = (source: string) => {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))];
};
const due = (input: Parameters<typeof nextDueDoses>[0], limit: number, extra = {}) =>
  nextDueDoses(input, { ...query, ...extra, limit }).map(time => time.slice(8, 16));
const supply = (input: never, days: number, extra = {}) =>
  calculateTotalUnits({ ...query, ...extra, dosage: input, durationValue: days, durationUnit: "d" as never }).totalUnits;

describe("a hold that does not say which dose", () => {
  it("limits a conditional choice of held doses to its named day", () => {
    for (const input of views("Take 1 tablet at 08:00 and 20:00 for 3 days; hold 08:00 or 20:00 on Monday if dizzy")) {
      const dizzy = { evaluateCondition: () => true }, well = { evaluateCondition: () => false };
      expect(due(input, 10, dizzy)).toEqual(["05T08:00", "05T20:00", "06T08:00", "06T20:00"]);
      expect(due(input, 10, well)).toEqual(["04T08:00", "04T20:00", "05T08:00", "05T20:00", "06T08:00", "06T20:00"]);
      expect(supply(input as never, 3, dizzy)).toBe(5);
      expect(supply(input as never, 3, well)).toBe(6);
    }
  });

  it.each([
    ["Take 1 tablet at 08:00 and 20:00 for 3 days; hold 08:00 or 20:00 on Monday",
      ["05T08:00", "05T20:00", "06T08:00", "06T20:00"], 5],
    ["รับประทาน 1 เม็ด เวลา 08:00 และ 20:00 เป็นเวลา 3 วัน งดยา 08:00 หรือ 20:00 วันจันทร์",
      ["05T08:00", "05T20:00", "06T08:00", "06T20:00"], 5],
    ["Take 1 tablet twice daily for 3 days; hold on Monday or Tuesday", ["06T08:00", "06T20:00"], 4],
    ["รับประทาน 1 เม็ด ก่อนอาหารเช้า และ ก่อนนอน เป็นเวลา 2 วัน งดยามื้อก่อนอาหารเช้าหรือก่อนนอนวันจันทร์",
      ["05T08:00", "05T22:00"], 3]
  ])("confirms neither dose and supplies all but one: %s", (source, doses, units) => {
    for (const input of views(source)) {
      const before = JSON.stringify(input);
      expect(due(input, 10)).toEqual(doses);
      expect(supply(input as never, 3)).toBe(units);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("supplies the larger dose when the two differ", () => {
    for (const input of views("Take 1 tablet at 08:00 and 2 tablets at 20:00 for 3 days; hold 08:00 or 20:00 on Monday"))
      expect(supply(input as never, 3)).toBe(8);
  });

  it("keeps every dose in supply when calling may replace the hold", () => {
    for (const input of views("Take 1 tablet at 8 AM and 8 PM for 2 days. If dizzy, skip the 8 PM dose or call the clinic.")) {
      expect(due(input, 4, { evaluateCondition: () => true })).toEqual(["04T08:00", "05T08:00"]);
      expect(due(input, 4, { evaluateCondition: () => false })).toEqual(["04T08:00", "04T20:00", "05T08:00", "05T20:00"]);
      expect(supply(input as never, 2, { evaluateCondition: () => true })).toBe(4);
    }
  });

  it("reports each dose under the administration the caller supplied", () => {
    const [course] = views("Take 1 tablet at 08:00 and 20:00 for 3 days; hold 08:00 or 20:00 on Monday");
    const doses = nextDueDosesDetailed(course, { ...query, limit: 2 });
    for (const dose of doses) {
      expect(dose.administration).toBe(course.stages[0].administrations[0]);
      expect(dose.source).toMatchObject({ stageIndex: 0, administrationIndex: 0 });
    }
  });

  it.each([
    "Take 1 tablet at 08:00 and 20:00 for 2 days; hold for surgery or procedure",
    "Take 1 tablet at 08:00 and 20:00 for 2 days; hold your breath on Monday or Tuesday"
  ])("leaves the schedule alone when no dose is named: %s", source => {
    for (const input of views(source)) expect(due(input, 4)).toEqual(["04T08:00", "04T20:00", "05T08:00", "05T20:00"]);
  });

  it("keeps the choice as written on the label", () => {
    const [course] = views("Take 1 tablet at 08:00 and 20:00 for 3 days; hold 08:00 or 20:00 on Monday");
    expect(formatSig(course, "long", { locale: "en" })).toMatch(/hold (?:at )?08:00 or 20:00 on Monday/iu);
  });
});
