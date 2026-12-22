import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const from = "2027-01-04T00:00:00Z";
const query = {
  orderedAt: from, from, timeZone: "UTC", limit: 2, durationValue: 3, durationUnit: FhirPeriodUnit.Day,
  frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } }
};

it.each([
  "หยอดตาซ้าย 1 หยด วันละครั้ง หรือ ตาขวา 2 หยด วันละ 2 ครั้ง",
  "หยอดตาซ้าย 1 หยด วันละ 1 ครั้ง หรือ ตาขวา 2 หยด วันละ 2 ครั้ง",
  "หยอดตาซ้าย 1 หยด วันละครั้ง หรือ ตาขวา 2 หยด วันละ 2 ครั้ง.",
])("keeps each Thai ocular alternative behind its own required selection: %s", (source) => {
  const p = parseSig(source, { locale: "th" });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => [
      row.target?.text, row.amounts?.[0]?.quantity.value, row.schedule?.recurrence?.frequency
    ])).toEqual([["left eye", 1, 1], ["right eye", 2, 2]]);
    expect(rows[0].choice?.groupId).toBeTruthy();
    expect(rows[1].choice?.groupId).toBe(rows[0].choice?.groupId);
    expect(rows[1].choice?.branchId).not.toBe(rows[0].choice?.branchId);
    const required = expect.objectContaining({ code: "alternative-choice-required" });
    expect(() => nextDueDosesDetailed(dosage, query)).toThrow(required);
    expect(() => calculateTotalUnits({ dosage, ...query })).toThrow(required);
    for (const [i, row] of rows.entries()) {
      const choice = row.choice!;
      const supplied = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
      const visits = nextDueDosesDetailed(dosage, supplied);
      expect(visits.map(d => [d.administration.target?.text, d.administration.amounts?.[0]?.quantity.value]))
        .toEqual(i ? [["right eye", 2], ["right eye", 2]] : [["left eye", 1], ["left eye", 1]]);
      expect(Date.parse(visits[1].time) - Date.parse(visits[0].time)).toBe((i ? 12 : 24) * 60 * 60 * 1000);
      expect(calculateTotalUnits({ dosage, ...supplied }).totalUnits).toBe(i ? 12 : 3);
    }
  }
});
