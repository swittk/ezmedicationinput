import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages } from "../src";
import type { MedicationConditionEvaluator } from "../src/types";

const from = "2027-01-04T00:00:00Z";
const week = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: "d", limit: 7 } as const;
const fullWeek = ["04", "05", "06", "07", "08", "09", "10"];
const otherDays = ["tue", "wed", "thu", "fri", "sat", "sun"];

it.each([
  ["Take 1 tablet on Monday and 2 tablets on Tuesday hold if dizzy.",
    "dizzy", [["mon"], ["tue"]], 3, ["04", "05"]],
  ["กินยา 1 เม็ดวันจันทร์ และ 2 เม็ดวันอังคาร งดยาถ้าเวียนศีรษะ",
    "เวียนศีรษะ", [["mon"], ["tue"]], 3, ["04", "05"]],
  ["Take 1 tablet on Monday, 2 tablets on Tuesday and 3 tablets on Friday, hold if dizzy.",
    "dizzy", [["mon"], ["tue"], ["fri"]], 6, ["04", "05", "08"]],
  ["Take 1 capsule on Monday and 2 capsules on other days, hold if dizzy.",
    "dizzy", [["mon"], otherDays], 13, fullWeek],
  ["กินยา 1 เม็ดวันจันทร์ และ 2 เม็ดวันอื่น งดยาถ้าเวียนศีรษะ",
    "เวียนศีรษะ", [["mon"], otherDays], 13, fullWeek],
  ["Take 1 tablet on Monday, 2 tablets on Tuesday and 3 tablets on the other days, hold if dizzy.",
    "dizzy", [["mon"], ["tue"], otherDays.slice(1)], 18, fullWeek],
  ["Take 1 tablet on Monday and 2 tablets on Tuesday, hold if fever.",
    "fever", [["mon"], ["tue"]], 3, ["04", "05"]]
] as const)("applies the shared hold to every measured weekday in %s", (source, finding, days, total, dates) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const dosage of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
    toFhirR5Dosages(p.fhirNext)]) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.map(r => r.amounts[0].quantity?.value)).toEqual(days.length === 3 ? [1, 2, 3] : [1, 2]);
    expect(rows.map(r => r.schedule?.recurrence?.dayOfWeek)).toEqual(days);
    for (const present of [false, true]) {
      const evaluateCondition: MedicationConditionEvaluator = condition =>
        evaluateMedicationCondition(condition, { dizzy: !present, fever: !present, [finding]: present });
      const options = { ...week, evaluateCondition };
      expect(calculateTotalUnits({ dosage, ...options }).totalUnits).toBe(present ? 0 : total);
      const due = nextDueDosesDetailed(dosage, options).filter(d => d.time < "2027-01-11");
      expect(due.map(d => d.time.slice(8, 10))).toEqual(present ? [] : dates);
    }
  }
});
