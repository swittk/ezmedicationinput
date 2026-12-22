import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const orderedAt = "2026-11-02T00:00:00Z";
const query = { orderedAt, from: orderedAt, timeZone: "UTC", limit: 100,
  durationValue: 21, durationUnit: FhirPeriodUnit.Day };
const standing = "Take 1 tablet at 08:00 and 20:00 for 3 days";
function freshForms(text: string) {
  const result = parseSig(text);
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhirNext)]
    .map(form => JSON.parse(JSON.stringify(form)));
}

it.each([
  standing + ", then add 2 tablets at 14:00 and 15:00 for 5 days",
  "กิน 1 เม็ด เวลา 08:00 และ 20:00 เป็นเวลา 3 วัน จากนั้นเพิ่มอีก 2 เม็ด เวลา 14:00 และ 15:00 เป็นเวลา 5 วัน"
])("ends both the continued dose and the separately measured addition after five days: %s", text => {
  for (const dosage of freshForms(text)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.map(a => [a.amounts?.[0]?.quantity?.value,
      a.schedule?.recurrence?.clocks, a.schedule?.recurrence?.courseLength?.value]))).toEqual([
      [[1, ["08:00:00","20:00:00"], 3]],
      [[1, ["08:00:00","20:00:00"], 5], [2, ["14:00:00","15:00:00"], 5]]
    ]);
    const due = nextDueDosesDetailed(dosage, query).map(row => row.time.slice(8,16));
    const expected: string[] = [];
    for (let day = 2; day <= 9; day++) for (const clock of (day < 5 ? ["08:00","20:00"] : ["08:00","14:00","15:00","20:00"]))
      expected.push("0" + day + "T" + clock);
    expect(due).toEqual(expected);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(36);
  }
});

it("does not add a denied dose or turn an explicit replacement into an addition", () => {
  for (const [operation, count] of [["do not add",6],["take",16]] as const) {
    for (const dosage of freshForms(standing + ", then " + operation + " 2 tablets at 14:00 for 5 days"))
      expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(count);
  }
});

it("does not convert a separately measured added capsule into the standing tablets", () => {
  for (const dosage of freshForms(standing + ", then add 2 capsules at 14:00 for 5 days")) {
    expect(importCanonicalCourse(dosage).stages[1].administrations.map(row => row.amounts?.[0]?.quantity?.unit)).toEqual(["tab","cap"]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(expect.objectContaining({code: "incompatible-dose-units"}));
  }
});

it.each([
  [", then take", ["10T12:00", "11T12:00"]],
  [". Take", ["02T12:00", "03T12:00"]],
  ["; take", ["02T12:00", "03T12:00"]]
] as const)("keeps a later measured prescription on its own side of the actual %s boundary", (seam, noons) => {
  const input = standing + ", then add 2 tablets at 14:00 and 15:00 for 5 days" +
    seam + " 3 tablets at 12:00 for 2 days";
  for (const dosage of freshForms(input)) {
    const due = nextDueDosesDetailed(dosage, query);
    expect(due.map(d => d.time.slice(8,16)).filter(t => t.endsWith("12:00"))).toEqual(noons);
    expect(due.filter(d => d.time.slice(11,16) === "08:00").map(d => d.time.slice(8,10))).toEqual(["02","03","04","05","06","07","08","09"]);
    expect(due.filter(d => d.time.slice(11,16) === "15:00").map(d => d.time.slice(8,10))).toEqual(["05","06","07","08","09"]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(42);
  }
});
