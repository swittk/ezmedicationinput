import { describe, expect, it } from "vitest";
import { getMedicationInstructionAction, importCanonicalCourse, parseSig, RouteCode, toFhirR5Dosages } from "../src";

const options = {
  instructionActionMap: { pump: { ...getMedicationInstructionAction("infuse")!, code: "pump", display: "Pump", aliases: ["pump"] } },
  routeMap: { vesselway: RouteCode["Intravenous route"] }
};
const iv = RouteCode["Intravenous route"];
type Reading = readonly [method: string, administered: number, ceiling: number, hours: number, runtimeMinutes?: number];

function expectReadings(source: string, readings: readonly Reading[]) {
  const parsed = parseSig(source, options);
  expect(parsed.meta.leftoverText).toBeUndefined();
  const fresh = <T>(v: T): T => JSON.parse(JSON.stringify(v));
  for (const view of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
    const course = importCanonicalCourse(view), members: typeof course.stages[0]["administrations"] = [];
    for (const stage of course.stages) for (const member of stage.administrations) members.push(member);
    expect(course.instruction).toBe(source);
    expect(members).toHaveLength(readings.length);
    for (let i = 0; i < readings.length; i++) {
      const [method, administered, ceiling, hours, runtimeMinutes] = readings[i], member = members[i];
      expect(member.method?.text).toBe(method);
      expect(member.route?.coding?.[0].code).toBe(iv);
      expect(member.amounts).toHaveLength(1);
      expect(member.amounts?.[0].quantity).toMatchObject({ value: administered, unit: "mL" });
      expect(member.amounts?.[0].rate).toBeUndefined();
      if (runtimeMinutes === undefined) expect(member.amounts?.[0].rateRatio).toBeUndefined();
      else expect(member.amounts?.[0].rateRatio).toMatchObject({
        numerator: { value: administered, unit: "mL" }, denominator: { value: runtimeMinutes, unit: "min" }
      });
      expect(member.limits).toHaveLength(1);
      expect(member.limits?.[0]).toMatchObject({ scope: "period", amount: { value: ceiling, unit: "mL" }, period: { value: hours, unit: "h" } });
      expect(member.schedule?.recurrence?.occurrenceDuration).toBe(runtimeMinutes);
      if (runtimeMinutes !== undefined) expect(member.schedule?.recurrence?.occurrenceDurationUnit).toBe("min");
    }
  }
}

describe("separately authored administration and quantity ceiling", () => {
  it("keeps the amount and original route of the caller-selected action", () => {
    expectReadings("Pump 125 mL vesselway, no more than 75 mL within 2 hours", [["Pump", 125, 75, 2]]);
  });
  it("keeps each time denominator and each original amount in its own sentence", () => {
    expectReadings("Infuse 100 mL IV, no more than 50 mL within an hour. Pump 125 mL vesselway, no more than 75 mL within 2 hours.",
      [["Infuse", 100, 50, 1], ["Pump", 125, 75, 2]]);
  });
  it("retains a Thai period ceiling without inventing an infusion time", () => {
    expectReadings("ให้ยา 100 มล. IV ไม่เกิน 50 มล. ใน 1 ชั่วโมง", [["Administer", 100, 50, 1]]);
  });
  it("retains an expressly authored infusion time alongside the ceiling", () => {
    expectReadings("Infuse 100 mL IV over 30 minutes, maximum 175 mL per 2 hours", [["Infuse", 100, 175, 2, 30]]);
  });
});
