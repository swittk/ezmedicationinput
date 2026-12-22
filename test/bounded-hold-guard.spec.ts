import { expect, it } from "vitest";
import {
  calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, importCanonicalCourse,
  nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";
import type { MedicationCondition } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = {
  from, orderedAt: from, timeZone: "UTC", limit: 4, eventClock: { MORN: "08:00", EVE: "18:00" },
  durationValue: 1, durationUnit: FhirPeriodUnit.Day
};
function readings(sbp: number, pulse: number) {
  return { ...query, evaluateCondition: (condition: MedicationCondition) =>
    evaluateMedicationCondition(condition, { sbp, pulse, "ชีพจร": pulse }) };
}

function views(text: string, locale: string) {
  const parsed = parseSig(text, { locale });
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]
    .map(value => JSON.parse(JSON.stringify(value)));
}

it.each([
  ["en", "If SBP < 90, withhold for 7 days", "If pulse < 60, take 2 tablets every evening for 3 days"],
  ["th", "ถ้าความดันตัวบนต่ำกว่า 90 งดยา 7 วัน", "ถ้าชีพจรต่ำกว่า 60 ครั้งต่อนาที ให้กิน 2 เม็ดทุกเย็น 3 วัน"]
])("keeps the %s bounded hold separate from the recipient's eligibility", (locale, hold, order) => {
  for (const text of [hold + "; " + order, order + "; " + hold]) for (const dosage of views(text, locale)) {
    const saved = JSON.stringify(dosage);
    const { stages } = importCanonicalCourse(dosage);
    const members: typeof stages[number]["administrations"] = [];
    for (const stage of stages) members.push(...stage.administrations);
    expect(members).toHaveLength(1);
    expect(members[0]).toMatchObject({
      amounts: [{ quantity: { value: 2, unit: "tab" } }],
      predicate: { kind: "measurement", operation: "lt", value: 60 },
      conditionAllocationUnresolved: true,
      conditionTarget: { durationBounded: true,
        condition: { kind: "not", condition: { kind: "measurement", operation: "lt", value: 90 } } }
    });
    expect(members[0].syntax?.instructionGraph?.actions.some(action => action.args.some(arg =>
      arg.role === "duration" && arg.quantity?.unit === "d" && arg.quantity.value === 7))).toBe(true);
    for (const q of [query, readings(89, 59)]) {
      expect(() => nextDueDoses(dosage, q)).toThrow(/hold interval/);
      expect(() => nextDueDosesDetailed(dosage, q)).toThrow(/hold interval/);
      expect(() => calculateTotalUnits({ ...q, dosage })).toThrow(/hold interval/);
    }
    expect(nextDueDoses(dosage, readings(89, 60))).toHaveLength(0);
    expect(calculateTotalUnits({ ...readings(89, 60), dosage }).totalUnits).toBe(0);
    expect(nextDueDoses(dosage, readings(90, 59))).toHaveLength(3);
    expect(calculateTotalUnits({ ...readings(90, 59), dosage }).totalUnits).toBe(2);
    expect(JSON.stringify(dosage)).toBe(saved);
  }
});

it.each([
  ["morning", 0], ["evening", 1]
] as const)("retains the bounded %s target only on its own member", (time, held) => {
  const text = "Take 1 tablet every morning and 2 tablets every evening; If SBP < 90, hold the " + time + " dose for 2 days";
  const unaffected = held === 0 ? "Take 2 tablets every evening" : "Take 1 tablet every morning";
  for (const other of views(unaffected, "en")) {
    expect(nextDueDoses(other, readings(89, 59))).toHaveLength(4);
    expect(calculateTotalUnits({ ...readings(89, 59), dosage: other }).totalUnits).toBe(2 - held);
  }
  for (const dosage of views(text, "en")) {
    const members = importCanonicalCourse(dosage).stages[0].administrations;
    expect(members).toHaveLength(2);
    expect(members[held].conditionTarget?.durationBounded).toBe(true);
    expect(members[1 - held].conditionTarget).toBeUndefined();
    const other = members[1 - held];
    expect(other.amounts?.[0]?.quantity).toMatchObject({ value: 2 - held, unit: "tab" });
    expect(other.schedule?.recurrence?.anchors).toEqual([held === 0 ? "EVE" : "MORN"]);
    expect(other.predicate).toBeUndefined();
    expect(() => nextDueDoses(dosage, readings(89, 59))).toThrow(/hold interval/);
    expect(calculateTotalUnits({ ...readings(90, 59), dosage }).totalUnits).toBe(3);
  }
});

it("keeps bounded and unbounded sibling warnings on their own breakfast alternatives", () => {
  const text = "Take 1 tablet 30 minutes before or 1 hour after breakfast. " +
    "If dizzy, hold the before-breakfast dose for 2 days and hold the after-breakfast dose.";
  for (const dosage of views(text, "en")) {
    const [before, after] = importCanonicalCourse(dosage).stages[0].administrations;
    expect(before.conditionTarget).toMatchObject({ durationBounded: true, when: ["ACM"] });
    expect(before.conditionTarget?.members).toBeUndefined();
    expect(before.predicate).toBeUndefined();
    expect(after.conditionTarget).toBeUndefined();
    expect(after.predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "dizzy" } });
    const q = { ...query, eventClock: { ACM: "07:00", PCM: "09:00", CM: "08:00" },
      evaluateCondition: (p: MedicationCondition) => evaluateMedicationCondition(p, { dizzy: true }) };
    const select = (member: typeof before) => ({
      ...q, alternativeChoices: { [member.choice!.groupId]: member.choice!.branchId }
    });
    expect(() => nextDueDoses(dosage, select(before))).toThrow(/hold interval/);
    expect(nextDueDoses(dosage, select(after))).toHaveLength(0);
  }
});

it.each([
  ["en", "If SBP < 90, withhold for 7 days", "If pulse < 60, take 2 tablets every evening for 3 days",
    "If dizzy, hold for 2 days"],
  ["th", "ถ้าความดันตัวบนต่ำกว่า 90 งดยา 7 วัน", "ถ้าชีพจรต่ำกว่า 60 ครั้งต่อนาที ให้กิน 2 เม็ดทุกเย็น 3 วัน",
    "ถ้าเวียนศีรษะ งดยา 2 วัน"]
])("preserves both independent %s holds and their own durations on one recipient", (locale, a, dose, b) => {
  const orders = [[a, dose, b], [a, b, dose], [dose, a, b]];
  for (const order of orders) for (const dosage of views(order.join("; "), locale)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(1);
    expect(stages[0].administrations).toHaveLength(1);
    const row = stages[0].administrations[0];
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(row.schedule?.recurrence).toMatchObject({ anchors: ["EVE"], courseLength: { value: 3 } });
    expect(row.predicate).toMatchObject({ kind: "measurement", operation: "lt", value: 60 });
    expect(row.conditionTarget?.condition).toMatchObject({ kind: "all", conditions: [
      { kind: "not", condition: { kind: "measurement", value: 90 } },
      { kind: "not", condition: { kind: "state" } }
    ] });
    expect(row.conditionTarget?.members?.map(target => target.condition))
      .toEqual(row.conditionTarget?.condition?.kind === "all" ? row.conditionTarget.condition.conditions : []);
    expect(row.syntax?.instructionGraph?.actions.map(action =>
      action.args.find(arg => arg.role === "duration")?.quantity?.value)).toEqual([7, 2]);
    const q = (sbp: number, dizzy: boolean) => ({
      ...query, evaluateCondition: (p: MedicationCondition) =>
        evaluateMedicationCondition(p, { sbp, pulse: 59, "ชีพจร": 59, dizzy, "เวียนศีรษะ": dizzy })
    });
    for (const active of [q(89, false), q(90, true), q(89, true)]) {
      expect(() => nextDueDoses(dosage, active)).toThrow(/hold interval/);
      expect(() => nextDueDosesDetailed(dosage, active)).toThrow(/hold interval/);
      expect(() => calculateTotalUnits({ ...active, dosage })).toThrow(/hold interval/);
    }
    expect(nextDueDoses(dosage, q(90, false))).toHaveLength(3);
    expect(calculateTotalUnits({ ...q(90, false), dosage }).totalUnits).toBe(2);
  }
});

it.each(["en", "th"])("retains each %s bounded warning beside its own guarded program", locale => {
  const parts: string[] = [];
  for (let i = 0; i < 4; i++) {
    const count = i + 1, duration = i + 2, course = i + 3, sbp = 81 + i, pulse = 61 + i;
    parts.push(locale === "en"
      ? "If SBP < " + sbp + ", withhold for " + duration + " days; If pulse < " + pulse +
        ", take " + count + (count === 1 ? " tablet" : " tablets") + " every evening for " + course + " days"
      : "ถ้าความดันตัวบนต่ำกว่า " + sbp + " งดยา " + duration + " วัน; ถ้าชีพจรต่ำกว่า " + pulse +
        " ครั้งต่อนาที ให้กิน " + count + " เม็ดทุกเย็น " + course + " วัน");
  }
  const reverse = parts.map(part => part.split("; ").reverse().join("; "));
  for (const program of [parts, reverse]) for (const dosage of views(program.join(". ") + ".", locale)) {
    const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(4);
    for (let i = 0; i < members.length; i++) {
      const row = members[i];
      expect(row).toMatchObject({
        amounts: [{ quantity: { value: i + 1, unit: "tab" } }],
        predicate: { kind: "measurement", operation: "lt", value: 61 + i },
        conditionTarget: { durationBounded: true,
          condition: { kind: "not", condition: { kind: "measurement", value: 81 + i } } },
        schedule: { recurrence: { anchors: ["EVE"], courseLength: { value: i + 3 } } }
      });
      expect(row.syntax?.instructionGraph?.actions.some(action => action.args.some(arg =>
        arg.role === "duration" && arg.quantity?.unit === "d" && arg.quantity.value === i + 2))).toBe(true);
    }
    expect(nextDueDoses(dosage, { ...readings(84, 59), limit: 32 })).toHaveLength(18);
    expect(calculateTotalUnits({ ...readings(84, 59), dosage }).totalUnits).toBe(10);
    expect(() => nextDueDoses(dosage, { ...readings(83, 59), limit: 32 })).toThrow(/hold interval/);
    expect(nextDueDoses(dosage, readings(83, 64))).toHaveLength(0);
  }
});

it.each([
  ["en", "If SBP < 90, withhold for 7 days",
    "Take 1 capsule at 08:00 daily for 2 days", "If pulse < 60, take 2 tablets every evening for 3 days", " or "],
  ["th", "ถ้าความดันตัวบนต่ำกว่า 90 งดยา 7 วัน",
    "กิน 1 แคปซูล 08:00 วันละครั้ง 2 วัน", "ถ้าชีพจรต่ำกว่า 60 ครั้งต่อนาที ให้กิน 2 เม็ดทุกเย็น 3 วัน", " หรือ "]
])("keeps the authored %s alternative and both measured recipients beside a bounded warning", (locale, hold, morning, evening, or) => {
  for (const dosage of views(hold + "; " + morning + or + evening, locale)) {
    const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(2);
    expect(members.map(row => row.amounts?.[0]?.quantity)).toMatchObject([
      { value: 1, unit: "cap" }, { value: 2, unit: "tab" }
    ]);
    const [a, b] = members;
    expect(a.choice?.groupId).toBeDefined();
    expect(b.choice?.groupId).toBe(a.choice?.groupId);
    expect(b.choice?.branchId).not.toBe(a.choice?.branchId);
    expect(b.predicate).toMatchObject({ kind: "measurement", operation: "lt", value: 60 });
    // A finite scope remains unresolved and never adds an executable dose.
    // Either original association can retain it on the first branch alone or on the choice.
    expect(a.conditionTarget).toMatchObject({ durationBounded: true, allocationUnresolved: true });
    if (b.conditionTarget) expect(b.conditionTarget).toMatchObject({ durationBounded: true, allocationUnresolved: true });
    expect(() => nextDueDoses(dosage, readings(90, 59))).toThrow(/choice/i);
  }
});
