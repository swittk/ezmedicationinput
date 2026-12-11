import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, formatSig,
  importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { orderedAt: start, from: start, timeZone: "UTC",
  eventClock: { NIGHT: "21:00", HS: "22:00", CV: "18:00", PCV: "19:00" },
  durationUnit: FhirPeriodUnit.Day, durationValue: 7, limit: 4 };

function inputs(tail: string) {
  const p = parseSig("รับประทาน 1 เม็ด " + tail, { locale: "th" });
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]
    .map(value => structuredClone(value));
}

it.each([
  ["ตอนกลางคืนก่อนนอน", "at bedtime", "ก่อนนอน", ["22:00"]],
  ["ก่อนนอนตอนกลางคืน", "at bedtime", "ก่อนนอน", ["22:00"]],
  ["ตอนกลางคืนและก่อนนอน", "at night and at bedtime", "ตอนกลางคืน และ ก่อนนอน", ["21:00", "22:00"]],
  ["ก่อนนอนและตอนกลางคืน", "at night and at bedtime", "ตอนกลางคืน และ ก่อนนอน", ["21:00", "22:00"]],
  ["ตอนกลางคืนหลังอาหารเย็น", "after dinner", "หลังอาหารเย็น", ["19:00"]],
  ["หลังมื้อเย็นตอนกลางคืน", "after dinner", "หลังอาหารเย็น", ["19:00"]],
  ["หลังอาหารตอนกลางคืน", "once daily after dinner", "วันละครั้ง หลังอาหารเย็น", ["19:00"]],
  ["หลังมื้อเย็นและตอนกลางคืน", "after dinner and at night", "หลังอาหารเย็น และ ตอนกลางคืน", ["19:00", "21:00"]],
  ["พร้อมอาหารเย็นและตอนกลางคืน", "with dinner and at night", "พร้อมอาหารเย็น และ ตอนกลางคืน", ["18:00", "21:00"]]
] as const)("distinguishes a night qualifier from a separate event in %s", (tail, en, th, times) => {
  for (const input of inputs(tail)) {
    const label = (locale: string) => formatSig(input, "long", { locale, realizationMode: "normalized" });
    expect(label("en")).toBe("Take 1 tablet orally " + en + ".");
    expect(label("th")).toBe("รับประทานครั้งละ 1 เม็ด " + th + ".");
    const due = nextDueDoses(input, query);
    expect(due).toHaveLength(4);
    expect(due.filter(s => s.startsWith("2027-01-04")).map(s => s.slice(11, 16))).toEqual(times);
    expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: 7 * times.length, unit: "tab" });
  }
});

it("retains two independent choices for night or bedtime", () => {
  for (const input of inputs("ตอนกลางคืนหรือก่อนนอน")) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(2);
    const clocks: string[] = [];
    for (const member of members) {
      const choice = member.choice!;
      const opts = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
      clocks.push(nextDueDoses(input, opts)[0].slice(11, 16));
      expect(calculateTotalUnits({ ...opts, dosage: input }).totalUnits).toBe(7);
    }
    expect(clocks).toEqual(["21:00", "22:00"]);
  }
});

it.each([["มื้อตอนกลางคืน", "22:00"], ["มื้อก่อนนอน", "21:00"]])(
  "withholds just the selected dose %s", (slot, kept) => {
    for (const input of inputs("ตอนกลางคืนและก่อนนอน นาน 2 วัน. หากชีพจร < 60 งดยา" + slot)) {
      for (const pulse of [50, 80]) {
        const evaluateCondition = (p: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(p, { pulse, ชีพจร: pulse });
        const opts = { ...query, evaluateCondition };
        expect(nextDueDoses(input, opts).map(s => s.slice(11, 16))).toEqual(
          pulse < 60 ? [kept, kept] : ["21:00", "22:00", "21:00", "22:00"]);
        expect(calculateTotalUnits({ ...opts, dosage: input }).totalUnits).toBe(pulse < 60 ? 2 : 4);
      }
    }
  });

it("retains the independent amount at bedtime", () => {
  for (const input of inputs("ตอนกลางคืน และ 2 เม็ด ก่อนนอน")) {
    expect(importCanonicalCourse(input).stages[0].administrations.map(a => a.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
    expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(21);
  }
});
