import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 1, durationUnit: FhirPeriodUnit.Day,
  eventClock: { ACM: "07:15", HS: "21:00" }, limit: 4 };

function views(source: string) {
  const p = parseSig(source, { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  expect(p.meta.canonical.course?.instruction).toBe(source);
  return [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]
    .map(value => JSON.parse(JSON.stringify(value)));
}

it.each([
  ["Take 1 tablet with water before breakfast and 1 tablet with milk at bedtime.", "water", "milk"],
  ["Take 1 tablet before breakfast with milk and 1 tablet at bedtime with water.", "milk", "water"],
  ["กิน 1 เม็ดพร้อมน้ำก่อนอาหารเช้า และ 1 เม็ดพร้อมนมก่อนนอน", "water", "milk"]
])("keeps the accompaniment of each equal amount in %s", (source, first, second) => {
  for (const dosage of views(source)) {
    const [stage] = importCanonicalCourse(dosage).stages;
    expect(stage.administrations.map(row => row.schedule?.recurrence?.anchors)).toEqual([["ACM"], ["HS"]]);
    expect(stage.administrations.map(row => row.additionalInstructions?.map(item => item.text)))
      .toEqual([["Take with " + first], ["Take with " + second]]);
    expect(nextDueDoses(dosage, query).slice(0, 2).map(time => time.slice(11, 16))).toEqual(["07:15", "21:00"]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(2);
  }
});

it("keeps a coordinated quantity outside the preceding material nominal", () => {
  for (const dosage of views("Take 1 tablet at 08:00 with water and 2 tablets at 20:00 with milk.")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    expect(rows.map(row => row.additionalInstructions?.map(item => item.text)))
      .toEqual([["Take with water"], ["Take with milk"]]);
    expect(nextDueDoses(dosage, query).slice(0, 2).map(time => time.slice(11, 16))).toEqual(["08:00", "20:00"]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(3);
  }
});

it.each(["milk", "chamomile tea", "food or milk"])("keeps the bedtime indication and %s on the later dose", material => {
  const source = "Take 5 mL before meals and 10 mL at bedtime with " + material + " if nauseated.";
  for (const dosage of views(source)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([5, 10]);
    expect(rows.map(row => row.schedule?.recurrence?.anchors)).toEqual([["AC"], ["HS"]]);
    expect(rows.map(row => !!row.asNeeded)).toEqual([false, true]);
    expect(rows.map(row => row.additionalInstructions?.map(item => item.text) ?? []))
      .toEqual([[], ["Take with " + material]]);
    expect(rows[0].syntax?.instructionGraph?.actions.some(action =>
      action.args.some(arg => arg.span && arg.span.start >= source.indexOf("10 mL")))).toBeFalsy();
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 25, quantityKind: "maximum" });
  }
});

it("keeps a single shared dose with a genuine material alternative", () => {
  for (const dosage of views("Take 1 tablet with food or milk in the morning and at bedtime as needed for pain.")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].additionalInstructions?.map(item => item.text)).toEqual(["Take with food or milk"]);
    expect(rows[0].asNeeded).toBe(true);
  }
});

it.each([
  { source: "Take 1 tablet before breakfast and 2 tablets before lunch and 1 tablet after dinner for 1 week.",
    anchors: ["ACM", "ACD", "PCV"] },
  { source: "Take 1 tablet in the morning, 2 tablets before lunch and 1 tablet at bedtime.",
    anchors: ["MORN", "ACD", "HS"] },
  { source: "กิน 1 เม็ดก่อนอาหารเช้า และ 2 เม็ดหลังอาหารเย็น และ 1 เม็ดก่อนนอน",
    anchors: ["ACM", "PCV", "HS"] }
])("keeps later times outside the first Action in $source", ({ source, anchors }) => {
  for (const dosage of views(source)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([1, 2, 1]);
    expect(rows.map(row => row.schedule?.recurrence?.anchors)).toEqual(anchors.map(anchor => [anchor]));
    expect(rows[0].syntax?.instructionGraph?.actions.some(action =>
      action.args.some(arg => arg.span && arg.span.end > source.indexOf("2 ")))).toBeFalsy();
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(4);
  }
});

it.each([
  "Take 2 tablets with food in the morning and 1 tablet with food at bedtime for 7 days",
  "กิน 2 เม็ดพร้อมอาหาร ตอนเช้า และ 1 เม็ดพร้อมอาหารก่อนนอน 7 วัน"
])("uses only the two authored times while keeping food on each dose in %s", source => {
  const week = { ...query, durationValue: 7, eventClock: { MORN: "08:00", HS: "21:00" } };
  for (const dosage of views(source)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([2, 1]);
    expect(rows.map(row => row.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["HS"]]);
    expect(rows.map(row => row.additionalInstructions?.map(item => item.text)))
      .toEqual([["Take with food"], ["Take with food"]]);
    expect(nextDueDoses(dosage, week).map(time => time.slice(11, 16)))
      .toEqual(["08:00", "21:00", "08:00", "21:00"]);
    expect(calculateTotalUnits({ ...week, dosage }).totalUnits).toBe(21);
  }
});

it.each([
  { source: "Take 1 tablet at bedtime with food for 7 days.", anchors: ["HS"], total: 7 },
  { source: "Take 1 tablet with food in the morning and at bedtime for 7 days.", anchors: ["MORN", "HS"], total: 14 },
  { source: "Take 1 tablet with meals and at bedtime for 7 days.", anchors: ["C", "HS"], total: 28 },
  { source: "กิน 1 เม็ดพร้อมอาหารและก่อนนอน 7 วัน", anchors: ["C", "HS"], total: 28 }
])("distinguishes an accompaniment from an explicit list of times in $source", ({ source, anchors, total }) => {
  for (const dosage of views(source)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(row => row.schedule?.recurrence?.anchors)).toEqual([anchors]);
    expect(calculateTotalUnits({ ...query, durationValue: 7, dosage }).totalUnits).toBe(total);
  }
});

it.each([
  "Take 2 tablets after breakfast and 1 tablet after dinner, and at bedtime for 7 days",
  "กิน 2 เม็ดหลังอาหารเช้า และ 1 เม็ดหลังอาหารเย็น และก่อนนอน 7 วัน"
])("keeps both final times on the smaller dose and ends the entire course after one week in %s", source => {
  const eventClock = { PCM: "08:00", PCV: "19:00", HS: "22:00" };
  for (const dosage of views(source)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([2, 1]);
    expect(rows.map(row => row.schedule?.recurrence?.anchors)).toEqual([["PCM"], ["PCV", "HS"]]);
    const course = { ...query, dosage, eventClock, durationValue: 10 };
    expect(nextDueDoses(dosage, course).map(time => time.slice(11, 16))).toEqual(["08:00", "19:00", "22:00", "08:00"]);
    expect(calculateTotalUnits(course).totalUnits).toBe(28);
  }
});
