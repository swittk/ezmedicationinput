import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, FhirPeriodUnit, calculateTotalUnits, formatSig, importCanonicalCourse,
  nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const meal = "30 minutes or 1 hour before breakfast";
const ranged = "30 to 45 minutes or 1 hour before breakfast";
const q = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2,
  eventClock: { CM: "08:00", CV: "18:00" }, durationValue: 2, durationUnit: FhirPeriodUnit.Day };
const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const duration = (q?: { value?: number; unit?: string; code?: string }) => q && [q.value, q.code ?? q.unit];
function views(text: string, options?: ParseOptions) {
  const result = parseSig(text, options);
  return [copy(result.meta.canonical.course!), copy(result.fhir), copy(result.fhirNext), copy(toFhirR5Dosages(result.fhirNext))] as const;
}

describe("An original displacement pair selects its complete Event nominal", () => {
  it.each([
    ["กิน 1 เม็ด วันละครั้ง 30 นาที หรือ 1 ชั่วโมง ก่อนอาหารเช้า", 1, "tab", 30, 60, "07:30", "07:00"],
    ["Take 3 capsules daily 1 hour or 30 minutes before breakfast", 3, "cap", 60, 30, "07:00", "07:30"],
    ["Take 1 tablet daily 30 minutes or 1 hour after breakfast for 7 days", 1, "tab", 30, 60, "08:30", "09:00"]
  ] as const)("represents each selected displacement, never the sum: %s", (text, dose, unit, first, last, time1, time2) => {
    for (const v of views(text)) {
      const c = importCanonicalCourse(v), rows = c.stages.flatMap(s => s.administrations);
      expect(c.instruction).toBe(text);
      expect(rows.map(a => a.schedule?.recurrence?.offset)).toEqual([first, last]);
      expect(rows.every(a => a.amounts?.[0].quantity?.value === dose && a.schedule?.recurrence?.frequency === 1)).toBe(true);
      if (text.endsWith("7 days")) for (const a of rows) expect(duration(a.schedule?.recurrence?.courseLength)).toEqual([7, "d"]);
      expect(() => nextDueDoses(v, q)).toThrow(/alternativeChoices/);
      for (const [i, a] of rows.entries()) {
        const choice = a.choice!, options = { ...q, alternativeChoices: { [choice.groupId]: choice.branchId } };
        const time = i ? time2 : time1;
        expect(nextDueDoses(v, options)).toEqual(["01", "02"].map(d => `2027-01-${d}T${time}:00+00:00`));
        expect(calculateTotalUnits({ dosage: v, ...options })).toMatchObject({ totalUnits: 2 * dose, unit });
      }
    }
  });

  it.each([
    ["Take 1 tablet daily 1 hour or 30 to 45 minutes before breakfast", "1 hour or 30 to 45 minutes before breakfast"],
    ["กิน 1 เม็ด วันละครั้ง 30 ถึง 45 นาที หรือ 1 ชั่วโมง ก่อนอาหารเช้า", "30 ถึง 45 นาที หรือ 1 ชั่วโมง ก่อนอาหารเช้า"],
    ["Take 1 tablet daily " + ranged + " for 7 days", ranged]
  ])("keeps a noncomputable alternative on the actual dose: %s", (text, literal) => {
    for (const v of views(text)) {
      const c = importCanonicalCourse(v), rows = c.stages.flatMap(s => s.administrations);
      expect(c.instruction).toBe(text);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[0].choice).toBeUndefined();
      expect(rows[0].schedule).toBeUndefined();
      expect(rows[0].provisionalSchedule?.recurrence).toMatchObject({ frequency: 1, periodUnit: "d" });
      if (text.endsWith("7 days")) expect(duration(rows[0].provisionalSchedule?.recurrence?.courseLength)).toEqual([7, "d"]);
      expect(formatSig(v, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase()).toContain(literal);
      expect(nextDueDoses(v, q)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: v, ...q })).toThrow();
    }
  });

  it.each([false, true])("a separate measured noon dose remains the only due dose; placed first=%s", first => {
    const left = "Take 1 tablet daily " + ranged, right = "Take 2 capsules at 12:00";
    const text = (first ? [right, left] : [left, right]).join(". ") + ".";
    for (const v of views(text)) {
      const c = importCanonicalCourse(v), rows = c.stages.flatMap(s => s.administrations);
      expect(c.instruction).toBe(text);
      expect(rows.map(a => a.amounts?.[0].quantity?.unit)).toEqual(first ? ["cap", "tab"] : ["tab", "cap"]);
      expect(rows[first ? 1 : 0].provisionalSchedule?.recurrence?.frequency).toBe(1);
      expect(rows.every(a => !a.choice)).toBe(true);
      expect(nextDueDosesDetailed(v, q).map(d => [d.time.slice(11, 16), d.administration.amounts?.[0].quantity?.value]))
        .toEqual([["12:00", 2], ["12:00", 2]]);
      expect(() => calculateTotalUnits({ dosage: v, ...q })).toThrow();
    }
  });

  it("configured meal is review-only; an unrelated object cannot donate an executable time", () => {
    const text = "Take 1 tablet daily 30 minutes or 1 hour before a light breakfast";
    for (const role of [AdviceArgumentRole.MealState, AdviceArgumentRole.Object]) {
      for (const v of views(text, { instructionConceptMap: { "light breakfast": { role, code: "light", display: "light breakfast" } } })) {
        const c = importCanonicalCourse(v), rows = c.stages.flatMap(s => s.administrations);
        expect(c.instruction).toBe(text);
        expect(nextDueDoses(v, q)).toEqual([]);
        expect(() => calculateTotalUnits({ dosage: v, ...q })).toThrow();
        if (role === AdviceArgumentRole.MealState) {
          expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
          expect(rows[0].schedule).toBeUndefined();
          expect(rows[0].provisionalSchedule?.recurrence?.frequency).toBe(1);
        }
      }
    }
  });

  it("retains an explicitly governed course and a separate administration", () => {
    const text = "Take 1 tablet daily for 30 minutes; take 2 capsules 1 hour before breakfast";
    for (const v of views(text)) {
      const rows = importCanonicalCourse(v).stages.flatMap(s => s.administrations);
      expect(rows.map(a => a.amounts?.[0].quantity?.value)).toEqual([1, 2]);
      expect(duration(rows[0].schedule?.recurrence?.courseLength)).toEqual([30, "min"]);
      expect(rows[1].schedule?.recurrence?.offset).toBe(60);
      expect(calculateTotalUnits({ dosage: v, ...q })).toMatchObject({ totalUnits: 4, unit: "cap" });
    }
  });

  it.each(["Do not take 1 tablet daily " + meal, "Rinse mouth daily " + meal])("never converts a negative or undosed action to a positive amount: %s", text => {
    for (const v of views(text)) {
      const rows = importCanonicalCourse(v).stages.flatMap(s => s.administrations);
      expect(rows.every(a => !a.amounts?.some(amount => amount.quantity?.value))).toBe(true);
      for (const a of rows) {
        const choice = a.choice, opts = choice ? { ...q, alternativeChoices: { [choice.groupId]: choice.branchId } } : q;
        expect(nextDueDosesDetailed(v, opts).every(d => !d.administration.amounts?.length)).toBe(true);
        expect(() => calculateTotalUnits({ dosage: v, ...opts })).toThrow();
      }
    }
  });
});

describe("The same measured dose owns a governed list of meal positions", () => {
  const thai = "รับประทาน 2 เม็ดก่อนอาหารเช้า กลางวัน และเย็น", en = "Take 2 tablets before breakfast lunch and dinner";
  const at = { ...q, limit: 3, durationValue: 1, eventClock: { ACM: "07:30", ACD: "12:00", ACV: "18:30" } };
  it.each([thai + " 30 นาที", en + " 30 minutes"])("retains the dose and shifts all three actual meals: %s", text => {
    for (const v of views(text)) {
      const c = importCanonicalCourse(v), rows = c.stages.flatMap(s => s.administrations);
      expect(c.instruction).toBe(text);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(rows[0].schedule?.recurrence).toMatchObject({ anchors: ["ACM", "ACD", "ACV"], offset: 30 });
      expect(nextDueDoses(v, at).map(t => t.slice(11, 16))).toEqual(["07:00", "11:30", "18:00"]);
      expect(calculateTotalUnits({ dosage: v, ...at })).toMatchObject({ totalUnits: 6, unit: "tab" });
    }
  });

  it.each([thai + " 30 ถึง 45 นาที", en + " 30 to 45 minutes"])("does not execute three unshifted doses for a range: %s", text => {
    for (const v of views(text)) {
      const c = importCanonicalCourse(v), rows = c.stages.flatMap(s => s.administrations);
      expect(c.instruction).toBe(text);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(rows[0].schedule?.recurrence?.anchors?.length ?? 0).toBe(0);
      expect(rows[0].choice).toBeUndefined();
      expect(formatSig(v, "long", { locale: "en", realizationMode: "normalized" })).toContain("45");
      expect(nextDueDoses(v, at)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: v, ...at })).toThrow();
    }
  });

  it.each([thai + " เป็นเวลา 30 นาที", en + " for 30 minutes"])("retains an explicitly governed treatment duration, not an offset: %s", text => {
    for (const v of views(text)) {
      const row = importCanonicalCourse(v).stages[0].administrations[0];
      expect(row.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(duration(row.schedule?.recurrence?.courseLength)).toEqual([30, "min"]);
      expect(row.schedule?.recurrence?.offset).toBeUndefined();
      expect(nextDueDoses(v, at)).toEqual([]);
      expect(calculateTotalUnits({ dosage: v, ...at })).toMatchObject({ totalUnits: 0, unit: "tab" });
    }
  });

  it.each([false, true])("keeps a separate independently timed capsule, first=%s", first => {
    const tab = thai + " 30 ถึง 45 นาที", cap = "กิน 3 แคปซูล เวลา 22:30";
    const text = (first ? [cap, tab] : [tab, cap]).join(". ") + ".";
    for (const v of views(text)) {
      const c = importCanonicalCourse(v), rows = c.stages.flatMap(s => s.administrations);
      expect(c.instruction).toBe(text);
      expect(rows.map(a => [a.amounts?.[0].quantity?.value, a.amounts?.[0].quantity?.unit]))
        .toEqual(first ? [[3,"cap"], [2,"tab"]] : [[2,"tab"], [3,"cap"]]);
      expect(nextDueDosesDetailed(v, at).map(d => [d.time.slice(11, 16),d.administration.amounts?.[0].quantity?.value]))
        .toEqual([["22:30",3],["22:30",3],["22:30",3]]);
    }
  });
});

describe("A measured Event keeps its own indication or clinical predicate", () => {
  const en = "Take 2 tablets before breakfast lunch and dinner ", th = "รับประทาน 2 เม็ดก่อนอาหารเช้า กลางวัน และเย็น ";
  const clock = "Take 3 capsules at 22:30";
  const at = { ...q, limit: 3, durationValue: 1,
    eventClock: { ACM: "07:30", ACD: "12:00", ACV: "18:30" } };
  it.each([
    [en + "30 to 45 minutes as needed for itching", true], [th + "30 ถึง 45 นาที เมื่อมีอาการคัน", true],
    [en + "30 minutes as needed for itching", false], [th + "30 นาที เมื่อมีอาการคัน", false]
  ] as const)("keeps the selected need separate from its timing: %s", (text, unknown) => {
    for (const v of views(text)) {
      const c = importCanonicalCourse(v), rows = c.stages.flatMap(s => s.administrations);
      expect(c.instruction).toBe(text);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ amounts: [{ quantity: { value: 2, unit: "tab" } }], asNeeded: true });
      expect(rows[0].predicate).toBeUndefined();
      const hits = nextDueDosesDetailed(v, at);
      if (unknown) {
        expect(hits).toEqual([]);
        expect(() => calculateTotalUnits({ dosage: v, ...at })).toThrow();
        expect(formatSig(v, "long", { locale: "en", realizationMode: "normalized" })).toContain("45");
      } else {
        expect(hits.map(h => [h.time.slice(11,16), h.asNeeded])).toEqual([["07:00",true],["11:30",true],["18:00",true]]);
        expect(calculateTotalUnits({ dosage: v, ...at })).toMatchObject({ totalUnits: 6, unit: "tab" });
      }
    }
  });
  it.each([
    [en + "30 minutes if blood pressure < 90", "blood pressure", 90, false],
    [th + "30 นาที ถ้าชีพจรต่ำกว่า 60", "ชีพจร", 60, false],
    [en + "30 to 45 minutes if blood pressure < 90", "blood pressure", 90, true],
    [th + "30 ถึง 45 นาที ถ้าชีพจรต่ำกว่า 60", "ชีพจร", 60, true]
  ] as const)("uses the measurement only on the selected dose: %s", (text, name, value, unknown) => {
    for (const v of views(text)) {
      const rows = importCanonicalCourse(v).stages.flatMap(s => s.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ amounts: [{ quantity: { value: 2, unit: "tab" } }],
        predicate: { kind: "measurement", name, operation: "lt", value } });
      expect(rows[0].asNeeded).toBeFalsy();
      for (const active of [false, true]) {
        const opts = { ...at, evaluateCondition: () => active };
        expect(nextDueDoses(v, opts).map(t => t.slice(11, 16)))
          .toEqual(active && !unknown ? ["07:00", "11:30", "18:00"] : []);
        if (unknown) expect(() => calculateTotalUnits({ dosage: v, ...opts })).toThrow();
        else expect(calculateTotalUnits({ dosage: v, ...opts })).toMatchObject({ totalUnits: active ? 6 : 0, unit: "tab" });
      }
    }
  });
  it.each([false, true])("never puts the tablet predicate on an independently measured capsule, first=%s", first => {
    const tablet = en + "30 minutes if blood pressure < 90";
    const text = (first ? [clock, tablet] : [tablet, clock]).join(". ") + ".";
    for (const v of views(text)) {
      const rows = importCanonicalCourse(v).stages.flatMap(s => s.administrations);
      expect(rows.map(a => a.amounts?.[0].quantity?.unit)).toEqual(first ? ["cap","tab"] : ["tab","cap"]);
      expect(rows[first ? 0 : 1].predicate).toBeUndefined();
      expect(rows[first ? 1 : 0].predicate).toMatchObject({ kind: "measurement", operation: "lt", value: 90 });
      for (const active of [false, true]) {
        const opts = { ...at, limit: 4, evaluateCondition: () => active };
        const hits = nextDueDosesDetailed(v, opts).map(h => [h.time.slice(8,16),h.administration.amounts?.[0].quantity?.value]);
        expect(hits).toEqual(active ? [["01T07:00",2],["01T11:30",2],["01T18:00",2],["01T22:30",3]] :
          ["01","02","03","04"].map(d => [d+"T22:30",3]));
        if (!active) expect(calculateTotalUnits({ dosage: v, ...opts })).toMatchObject({ totalUnits: 3, unit: "cap" });
      }
    }
  });
});
