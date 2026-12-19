import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", eventClock: { NOON: "12:10", HS: "22:15" },
  limit: 12, durationValue: 4, durationUnit: FhirPeriodUnit.Day };

function views(source: string) {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, p.fhir, p.fhirNext,
    toFhirR5Dosages(p.fhir, p.course), toFhirR5Dosages(p.fhirNext)].map(x => structuredClone(x));
}

it.each([
  ["Instill 1 drop in the right eye twice daily instill 2 drops in the left eye at noon.", "right eye", "left eye"],
  ["หยอดตาขวา 1 หยดวันละ 2 ครั้ง หยอดตาซ้าย 2 หยดตอนเที่ยง", "right eye", "left eye"],
  ["Apply 1 g to the arm twice daily apply 2 g to the leg at noon.", "arm", "leg"],
  ["ทา 1 กรัมที่แขนวันละ 2 ครั้ง ทา 2 กรัมที่ขาตอนเที่ยง", "arm", "leg"],
  ["Apply 1 g to the wound twice daily apply 2 g to the arm at noon.", "wound", "arm"]
])("retains the measured targets on either side of the amount in %s", (source, first, second) => {
  for (const input of views(source)) {
    const rows = importCanonicalCourse(input).stages[0].administrations;
    expect(rows.map(r => [r.target?.text, r.amounts?.[0]?.quantity?.value,
      r.schedule?.recurrence?.frequency, r.schedule?.recurrence?.anchors]))
      .toEqual([[first, 1, 2, undefined], [second, 2, undefined, ["NOON"]]]);
    const due = nextDueDosesDetailed(input, query).filter(d => d.time < "2027-01-05");
    expect(due.map(d => [d.time.slice(11, 16), d.administration.target?.text,
      d.administration.amounts?.[0]?.quantity?.value]))
      .toEqual([["08:00", first, 1], ["12:10", second, 2], ["20:00", first, 1]]);
    expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(16);
  }
});

it.each([
  ["Instill 1 drop in the right eye twice daily instill 2 drops in the left eye three times daily.", 32],
  ["Instill 1 drop in the right eye twice daily instill 2 drops in both eyes at noon.", 24],
  ["Instill 1 drop in each eye twice daily instill 1 drop in the left eye at bedtime.", 20],
  ["Apply 1 g to the arm every 8 hours apply 2 g to the leg at noon.", 20]
] as const)("keeps the selected frequency and site multiplicity for %s", (source, total) => {
  for (const input of views(source)) {
    expect(importCanonicalCourse(input).stages[0].administrations).toHaveLength(2);
    expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(total);
  }
});

it("does not move the first action’s eight-hour interval onto the next site", () => {
  for (const input of views("Apply 2 g to the wound every 8 hours apply 3 g to the arm at bedtime.")) {
    const daily = nextDueDosesDetailed(input, query).filter(d => d.time < "2027-01-05");
    expect(daily.map(d => [d.time.slice(11, 16), d.administration.target?.text,
      d.administration.amounts?.[0]?.quantity?.value])).toEqual([
      ["00:00", "wound", 2], ["08:00", "wound", 2], ["16:00", "wound", 2], ["22:15", "arm", 3]
    ]);
    expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(36);
  }
});

it("retains an explicit choice between measured sites", () => {
  for (const input of views("Apply 1 g to the arm twice daily or apply 2 g to the leg at noon.")) {
    const rows = importCanonicalCourse(input).stages[0].administrations;
    expect(rows[0].choice?.groupId).toBeDefined();
    expect(rows[1].choice?.groupId).toBe(rows[0].choice?.groupId);
    expect(rows[1].choice?.branchId).not.toBe(rows[0].choice?.branchId);
    expect(() => nextDueDosesDetailed(input, query))
      .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
  }
});

it("does not turn a negated second administration into a prescribed dose", () => {
  const p = parseSig("Instill 1 drop in the right eye twice daily do not instill 2 drops in the left eye at noon.");
  expect(p.fhir.map(r => r.site?.text)).toEqual(["right eye"]);
});

it.each([
  "หยอดตาขวา ครั้งละ 1 หยด วันละ 4 ครั้ง; หยอดตาซ้าย ครั้งละ 2 หยด วันละ 2 ครั้ง",
  "Instill 1 drop into the right eye 4 times daily; instill 2 drops into the left eye 2 times daily"
])("keeps each frequency count distinct from its measured dose in %s", source => {
  for (const input of views(source)) {
    const course = importCanonicalCourse(input);
    expect(course.instruction).toBe(source);
    expect(course.stages.flatMap(stage => stage.administrations).map(a =>
      [a.target?.text, a.amounts?.[0]?.quantity?.value, a.schedule?.recurrence?.frequency]))
      .toEqual([["right eye", 1, 4], ["left eye", 2, 2]]);
    const due = nextDueDosesDetailed(input, query).filter(d => d.time < "2027-01-05");
    expect(due.map(d => [d.time.slice(11, 16), d.administration.target?.text]))
      .toEqual([["08:00", "right eye"], ["08:00", "left eye"], ["12:00", "right eye"],
        ["16:00", "right eye"], ["20:00", "right eye"], ["20:00", "left eye"]]);
    expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(32);
  }
});
