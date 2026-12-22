import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 8,
  durationValue: 10, durationUnit: FhirPeriodUnit.Day };
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
it.each([
  ["Take 1 tablet on 2 or 3 January if vomiting. Take 2 tablets on 4 or 5 January if eye pain.", "vomiting", "eye pain"],
  ["กิน 1 เม็ด วันที่ 2 หรือ 3 มกราคม หากอาเจียน. กิน 2 เม็ด วันที่ 4 หรือ 5 มกราคม หากปวดตา.", "อาเจียน", "ปวดตา"]
] as const)("keeps the authored choice, amount and condition within each date program: %s", (source, first, second) => {
  const parsed = parseSig(source, { datePolicy: { referenceDate: "2027-01-01" } });
  expect(parsed.meta.leftoverText).toBeFalsy();
  const r6 = fresh(parsed.fhirNext);
  for (const dosage of [parsed.meta.canonical.course!, fresh(parsed.meta.canonical.course!),
      fresh(parsed.fhir), r6, fresh(toFhirR5Dosages(r6))]) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 1, 2, 2]);
    expect(rows.map(row => row.schedule?.explicitEvents)).toEqual([["2027-01-02"], ["2027-01-03"], ["2027-01-04"], ["2027-01-05"]]);
    expect(rows.map(row => row.syntax?.prn?.reason?.text)).toEqual([first, first, second, second]);
    const [a, b, c, d] = rows.map(row => row.choice!);
    expect(c.groupId).not.toBe(a.groupId);
    expect(b.groupId).toBe(a.groupId);
    expect(d.groupId).toBe(c.groupId);
    expect(b.branchId).not.toBe(a.branchId);
    expect(d.branchId).not.toBe(c.branchId);
    expect(() => nextDueDoses(dosage, query)).toThrow(expect.objectContaining({ code: "alternative-choice-required" }));
    expect(calculateTotalUnits({ ...query, dosage,
      alternativeChoices: { [a.groupId]: b.branchId, [c.groupId]: c.branchId } }).totalUnits).toBe(3);
  }
});

it.each([
  "Take 2 tablets on 2 or 3 or 4 January at 08:00. Take 5 tablets on 5 or 6 or 7 January at 20:00.",
  "กิน 2 เม็ด วันที่ 2 หรือ 3 หรือ 4 มกราคม เวลา 08:00. กิน 5 เม็ด วันที่ 5 หรือ 6 หรือ 7 มกราคม เวลา 20:00."
])("keeps the shared clock within each chosen date list: %s", source => {
  const parsed = parseSig(source, { datePolicy: { referenceDate: "2027-01-01" } });
  expect(parsed.meta.leftoverText).toBeFalsy();
  const r6 = fresh(parsed.fhirNext);
  for (const dosage of [parsed.meta.canonical.course!, fresh(parsed.meta.canonical.course!),
      fresh(parsed.fhir), r6, fresh(toFhirR5Dosages(r6))]) {
    const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([2, 2, 2, 5, 5, 5]);
    expect(members.map(member => member.schedule?.recurrence?.clocks?.[0])).toEqual([
      "08:00:00", "08:00:00", "08:00:00", "20:00:00", "20:00:00", "20:00:00"
    ]);
    const a = members[1].choice!, b = members[5].choice!;
    expect(a.groupId).not.toBe(b.groupId);
    const selected = { ...query, alternativeChoices: { [a.groupId]: a.branchId, [b.groupId]: b.branchId } };
    expect(nextDueDoses(dosage, selected)).toEqual(["2027-01-03T08:00:00+00:00", "2027-01-07T20:00:00+00:00"]);
    expect(calculateTotalUnits({ ...selected, dosage }).totalUnits).toBe(7);
  }
});
