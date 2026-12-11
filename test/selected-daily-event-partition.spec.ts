import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", durationValue: 7,
  durationUnit: FhirPeriodUnit.Day, limit: 24 };
const eventClock = { MORN: "07:45", NOON: "12:10", EVE: "18:15", HS: "21:40" };
const exception = " for 7 days; hold the bedtime dose on Monday and Wednesday";
const thai = " เป็นเวลา 7 วัน งดยามื้อก่อนนอนวันจันทร์และวันพุธ";

function forms(source: string) {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  { source: "Take 1 tablet BID in the morning and at bedtime" + exception, others: ["MORN"] },
  { source: "รับประทาน 1 เม็ด วันละ 2 ครั้ง เช้า และ ก่อนนอน" + thai, others: ["MORN"] },
  { source: "Take 1 tablet TID in the morning and in the evening and at bedtime" + exception, others: ["MORN", "EVE"] },
  { source: "รับประทาน 1 เม็ด วันละ 3 ครั้ง เช้า กลางวัน และ ก่อนนอน" + thai, others: ["MORN", "NOON"] }
])("divides the exact daily count once among selected positions for $source", ({ source, others }) => {
  for (const input of forms(source)) {
    const before = JSON.stringify(input);
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(2);
    expect(members[0].schedule?.recurrence).toMatchObject({
      anchors: others, frequency: others.length, period: 1, periodUnit: "d"
    });
    expect(members[0].excludedWeekdays).toBeUndefined();
    expect(members[1].schedule?.recurrence).toMatchObject({ anchors: ["HS"], frequency: 1, period: 1, periodUnit: "d" });
    expect(members[1].excludedWeekdays).toEqual(["mon", "wed"]);
    const total = others.length * 7 + 5;
    const due = nextDueDoses(input, { ...query, eventClock });
    expect(due).toHaveLength(total);
    expect(due.filter(time => time.includes("T21:40:00")).map(time => time.slice(0, 10)))
      .toEqual(["2027-01-05", "2027-01-07", "2027-01-08", "2027-01-09", "2027-01-10"]);
    expect(calculateTotalUnits({ ...query, eventClock, dosage: input }).totalUnits).toBe(total);
    if (others.length === 1) {
      expect(nextDueDoses(input, query)).toHaveLength(total);
      expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(total);
    }
    expect(JSON.stringify(input)).toBe(before);
  }
});

it.each([
  ["Take 1 tablet TID in the morning and at bedtime", "timing-required"],
  ["Take 1 tablet BID in the morning or at bedtime", "alternative-choice-required"]
])("keeps incomplete and alternative positions unresolved for %s", (source, code) => {
  for (const input of forms(source + exception)) {
    expect(() => calculateTotalUnits({ ...query, eventClock, dosage: input }))
      .toThrowError(expect.objectContaining({ code }));
  }
});
