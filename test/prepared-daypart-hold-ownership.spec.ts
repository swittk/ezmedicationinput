import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";
import { FhirPeriodUnit } from "../src/types";

it.each([1, 2])("keeps the authored local Hold apart from the independent morning (%s tablet dose)", amount => {
  const source = `ละลาย ${amount} เม็ดในน้ำ แล้วดื่มตอนเช้าและก่อนนอน วันจันทร์และวันพุธ งดยามื้อก่อนนอนถ้าชีพจร < 60`;
  const p = parseSig(source, {locale: "th"});
  expect(p.meta.leftoverText).toBeFalsy();
  for (const form of [p.meta.canonical.course, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
    const input = JSON.parse(JSON.stringify(form));
    const course = importCanonicalCourse(input), rows = course.stages.flatMap(stage => stage.administrations);
    expect(course.instruction).toBe(source);
    expect(rows.map(x => [x.amounts?.[0].quantity?.value, x.schedule?.recurrence?.anchors,
      x.schedule?.recurrence?.dayOfWeek])).toEqual([
      [amount, ["MORN"], ["mon", "wed"]], [amount, ["HS"], ["mon", "wed"]]
    ]);
    expect(rows.map(x => x.syntax?.instructionGraph?.actions.map(a => a.predicate.lemma))).toEqual([
      ["dissolve", "drink"], ["dissolve", "drink", "withhold-administration"]
    ]);
    expect(rows[0].predicate).toBeUndefined();
    expect(rows[1].predicate).toMatchObject({
      kind: "not", condition: { kind: "measurement", name: "ชีพจร", operation: "lt", value: 60 }
    });
    for (const pulse of [50, 60, 80]) {
      const from = "2027-01-04T00:00:00Z", query = {from, orderedAt: from, timeZone: "UTC",
        durationValue: 7, durationUnit: FhirPeriodUnit.Day, eventClock: {MORN: "08:00", HS: "22:00"},
        evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, {"ชีพจร":pulse})};
      const times = pulse < 60 ? ["08:00"] : ["08:00", "22:00"];
      const expected = ["2027-01-04", "2027-01-06"].flatMap(day => times.map(time => day + "T" + time + ":00+00:00"));
      expect(nextDueDoses(input, {...query, limit: expected.length})).toEqual(expected);
      expect(calculateTotalUnits({...query, dosage: input}).totalUnits).toBe(expected.length * amount);
    }
  }
});

it.each([1, 2])("a selected morning Hold leaves the authored bedtime dose independent (%s tablets)", amount => {
  const source = `ละลาย ${amount} เม็ดในน้ำ แล้วดื่มตอนเช้าและก่อนนอน วันจันทร์และวันพุธ งดยามื้อเช้าถ้าชีพจร < 60`;
  const parsed = parseSig(source, { locale: "th" });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const form of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const value = JSON.parse(JSON.stringify(form));
    const course = importCanonicalCourse(value), rows = course.stages.flatMap(s => s.administrations);
    expect(course.instruction).toBe(source);
    expect(rows.map(x => [x.amounts?.[0].quantity?.value, x.schedule?.recurrence?.anchors,
      x.schedule?.recurrence?.dayOfWeek])).toEqual([
      [amount, ["MORN"], ["mon", "wed"]], [amount, ["HS"], ["mon", "wed"]]
    ]);
    expect(rows[0].predicate).toMatchObject({
      kind: "not", condition: { kind: "measurement", name: "ชีพจร", operation: "lt", value: 60 }
    });
    expect(rows[1].predicate).toBeUndefined();
    expect(rows.map(x => x.syntax?.instructionGraph?.actions.map(a => a.predicate.lemma))).toEqual([
      ["dissolve", "drink", "withhold-administration"], ["dissolve", "drink"]
    ]);
    for (const pulse of [50, 60, 80]) {
      const from = "2027-01-04T00:00:00Z";
      const q = { from, orderedAt: from, timeZone: "UTC", eventClock: { MORN: "08:00", HS: "22:00" },
        durationValue: 7, durationUnit: FhirPeriodUnit.Day,
        evaluateCondition: (c: Parameters<typeof evaluateMedicationCondition>[0]) => evaluateMedicationCondition(c, { "ชีพจร": pulse }) };
      const times = pulse < 60 ? ["22:00"] : ["08:00", "22:00"];
      const expected = ["2027-01-04", "2027-01-06"].flatMap(day => times.map(time => day + "T" + time + ":00+00:00"));
      expect(nextDueDoses(value, { ...q, limit: expected.length })).toEqual(expected);
      expect(calculateTotalUnits({ ...q, dosage: value }).totalUnits).toBe(expected.length * amount);
    }
  }
});
