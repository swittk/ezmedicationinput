import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceRelation, FhirPeriodUnit, calculateTotalUnits, importCanonicalCourse,
  nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

function orders(source: string) {
  const p = parseSig(source);
  const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  return [p.meta.canonical.course!, wire(p.fhir), wire(p.fhirNext), wire(toFhirR5Dosages(p.fhir, p.course))];
}

const gargle = "Gargle 10 mL for 30 seconds twice daily ";
const limits = ["08:00:00", "20:00:00"].map(time => ({ relation: AdviceRelation.Before, time }));

describe("governed clocks on a single action", () => {
  it.each(["30 minutes before 8 am", "before 8 am or 8 pm", "before 8 am or before 8 pm"])(
    "retains only the twice-daily cadence for the governed clock phrase %s", tail => {
      for (const order of orders(gargle + tail)) {
        const course = importCanonicalCourse(order);
        expect(course.stages).toHaveLength(1);
        const members = course.stages[0].administrations;
        expect(members).toHaveLength(1);
        const member = members[0];
        expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 10, unit: "mL" });
        const repeat = member.schedule?.recurrence;
        expect(repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
        expect(repeat?.clocks).toBeUndefined();
        expect(repeat?.courseLength).toBeUndefined();
        const action = member.syntax!.instructionGraph!.actions[0];
        expect(action.args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Duration, quantity: { value: 30, unit: "s" }
        }));
        const time = action.args.find(a => a.role === AdviceArgumentRole.Time)!;
        expect(time.text).toBe(tail);
        if (tail.startsWith("30")) {
          expect(time).toMatchObject({ relation: AdviceRelation.Before, normalized: "08:00:00",
            quantity: { value: 30, unit: "min" } });
        } else {
          expect(time.clockAlternatives).toMatchObject(limits);
        }
      }
    });

  it("keeps both Thai limits and checks every configured round", () => {
    const start = "2027-01-01T00:00:00Z";
    const query = (pair: string[]) => ({ from: start, orderedAt: start, timeZone: "UTC", limit: 2,
      frequencyDefaults: { byCode: { BID: pair }, byFrequency: { "freq:2/d": pair } } });
    for (const order of orders("กลั้วคอ 10 มล. นาน 30 วินาที วันละ 2 ครั้ง ก่อน 08:00 หรือ 20:00")) {
      const members = importCanonicalCourse(order).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].syntax!.instructionGraph!.actions[0].args.find(a => a.clockAlternatives)?.clockAlternatives)
        .toMatchObject(limits);
      const allowed = query(["07:00", "19:00"]), blocked = query(["07:00", "20:00"]);
      const total = (q: typeof allowed) => calculateTotalUnits({ ...q, dosage: order,
        durationValue: 1, durationUnit: FhirPeriodUnit.Day });
      expect(total(allowed)).toMatchObject({ totalUnits: 20, unit: "mL" });
      expect(nextDueDosesDetailed(order, allowed).map(d => d.time))
        .toEqual(["2027-01-01T07:00:00+00:00", "2027-01-01T19:00:00+00:00"]);
      const review = expect.objectContaining({ code: "timing-required" });
      expect(() => nextDueDoses(order, blocked)).toThrowError(review);
      expect(() => total(blocked)).toThrowError(review);
    }
  });

  it("keeps the measured relation on both times without adding eight tablets", () => {
    for (const order of orders("Take 1 tablet 30 minutes before 8 am or 8 pm")) {
      const members = importCanonicalCourse(order).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity?.value).toBe(1);
      expect(members[0].schedule?.recurrence?.clocks).toBeUndefined();
      expect(members[0].syntax!.instructionGraph!.actions[0].args.find(a => a.clockAlternatives)?.clockAlternatives)
        .toMatchObject(limits.map(value => ({ ...value, quantity: { value: 30, unit: "min" } })));
    }
  });

  it("keeps the following procedure separate from the clock choice", () => {
    for (const order of orders(gargle + "before 8 am or 8 pm, then spit out.")) {
      const member = importCanonicalCourse(order).stages[0].administrations[0];
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
      const actions = member.syntax!.instructionGraph!.actions;
      expect(actions.map(a => a.predicate.lemma)).toEqual(["gargle", "spit"]);
      expect(actions[0].args.find(a => a.clockAlternatives)?.clockAlternatives).toMatchObject(limits);
    }
  });

  it("retains an independently measured alternative with its own clock", () => {
    for (const order of orders(gargle + "before 8 am or gargle 8 mL at 8 pm")) {
      const { stages } = importCanonicalCourse(order);
      const members = stages.reduce((list, stage) => list.concat(stage.administrations),
        [] as typeof stages[0]["administrations"]);
      expect(members.map(m => m.amounts?.[0]?.quantity?.value)).toEqual([10, 8]);
      expect(members[1].schedule?.recurrence?.clocks).toEqual(["20:00:00"]);
    }
  });
});
