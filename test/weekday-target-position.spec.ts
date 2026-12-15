import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const from = "2027-01-04T00:00:00Z";
const week = { orderedAt: from, from, timeZone: "UTC", limit: 16, durationValue: 7, durationUnit: FhirPeriodUnit.Day };
const capsule = "Take 2 capsules twice daily on Tuesdays or Thursdays, hold the morning dose on Tuesday.";
const thai = "รับประทาน 2 แคปซูล วันละ 2 ครั้ง วันอังคารหรือวันพฤหัสบดี งดยามื้อเช้าวันอังคาร";
const clinic = { frequencyDefaults: { byCode: { BID: ["07:15", "19:45"] } } };

function views(source: string) {
  const row = parseSig(source);
  return [row.meta.canonical.course!, row.fhir, row.fhirNext, toFhirR5Dosages(row.fhir, row.course)]
    .map(x => JSON.parse(JSON.stringify(x)) as typeof x);
}

type Input = ReturnType<typeof views>[number];
type Options = Parameters<typeof nextDueDoses>[1] & typeof week;

function refuses(dosage: Input, options: Options, code = "condition-allocation-unresolved") {
  for (const read of [
    () => nextDueDoses(dosage, options), () => nextDueDosesDetailed(dosage, options),
    () => calculateTotalUnits({ dosage, ...options })
  ]) expect(read).toThrowError(expect.objectContaining({ code }));
}

function selected(dosage: Input) {
  const rows = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
  expect(rows).toHaveLength(2);
  expect(rows.map(row => row.schedule?.recurrence?.dayOfWeek)).toEqual([["tue"], ["thu"]]);
  expect(rows[0].conditionTarget?.excludedWeekdays).toEqual(["tue"]);
  expect(rows[0].conditionAllocationUnresolved).toBe(true);
  expect(rows[1].conditionTarget).toBeUndefined();
  const choices = rows.map(row => row.choice!);
  expect(choices[0].groupId).toBe(choices[1].groupId);
  expect(choices[0].branchId).not.toBe(choices[1].branchId);
  return choices.map(choice => ({ ...week, alternativeChoices: { [choice.groupId]: choice.branchId } }));
}

function times(dosage: Input, q: Options) {
  const appointments = nextDueDoses(dosage, q);
  expect(nextDueDosesDetailed(dosage, q).map(v => v.time)).toEqual(appointments);
  return appointments.filter(t => t < "2027-01-11").map(t => t.slice(8, 16));
}

it("retains a weekday target on its own choice with no assumed morning time", () => {
  for (const source of [capsule, thai]) for (const dosage of views(source)) {
    const snapshot = JSON.stringify(dosage);
    const [tue, thu] = selected(dosage);
    refuses(dosage, { ...week, ...clinic }, "alternative-choice-required");
    refuses(dosage, tue);
    for (const BID of [["06:00", "10:00"], ["12:00", "20:00"], ["08:00"], ["08:00", "08:00"]]) {
      refuses(dosage, { ...tue, frequencyDefaults: { byCode: { BID } } });
    }
    expect(times(dosage, { ...tue, ...clinic })).toEqual(["05T19:45"]);
    expect(times(dosage, { ...thu, ...clinic })).toEqual(["07T07:15", "07T19:45"]);
    expect(calculateTotalUnits({ dosage, ...tue, ...clinic }).totalUnits).toBe(2);
    expect(calculateTotalUnits({ dosage, ...thu, ...clinic }).totalUnits).toBe(4);
    expect(calculateTotalUnits({ dosage, ...thu }).totalUnits).toBe(4);
    for (const [locale, target] of [["en", "morning dose on Tuesday"], ["th", "มื้อเช้า"]]) {
      const label = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
      expect(label.split(target)).toHaveLength(2);
    }
    expect(JSON.stringify(dosage)).toBe(snapshot);
  }
});

it("requires an exact match when the hold names an actual clock", () => {
  for (const dosage of views("Take 1 tablet twice daily on Tuesdays or Thursdays, hold the 08:00 dose on Tuesday.")) {
    const [tue, thu] = selected(dosage);
    refuses(dosage, tue);
    refuses(dosage, { ...tue, ...clinic });
    const exact = { ...tue, frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] } } };
    expect(times(dosage, exact)).toEqual(["05T20:00"]);
    expect(calculateTotalUnits({ dosage, ...exact }).totalUnits).toBe(1);
    expect(calculateTotalUnits({ dosage, ...thu, ...clinic }).totalUnits).toBe(2);
  }
});

it("removes only the matched Tuesday position in an inclusive weekday list or daily order", () => {
  for (const source of ["Take 2 capsules twice daily on Tuesdays and Thursdays, hold the morning dose on Tuesday.",
    "รับประทาน 2 แคปซูล วันละสองครั้ง วันอังคารและวันพฤหัสบดี งดยามื้อเช้าวันอังคาร"]) {
    for (const dosage of views(source)) {
      const q = { ...week, ...clinic };
      refuses(dosage, week);
      expect(times(dosage, q)).toEqual(["05T19:45", "07T07:15", "07T19:45"]);
      expect(calculateTotalUnits({ dosage, ...q }).totalUnits).toBe(6);
    }
  }
  for (const dosage of views("Take 1 tablet twice daily, hold the morning dose on Tuesday.")) {
    refuses(dosage, week);
    const q = { ...week, ...clinic };
    expect(times(dosage, q).filter(time => time.startsWith("05T"))).toEqual(["05T19:45"]);
    expect(calculateTotalUnits({ dosage, ...q }).totalUnits).toBe(13);
  }
});

it.each(["morning", "07:15"])("withholds only the %s dose on either branch of every ordered weekday pair", position => {
  const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  for (const first of days) for (const second of days) {
    if (first === second) continue;
    const pair = [first, second];
    for (const held of pair) {
      const source = `Take 2 capsules twice daily on ${first}s or ${second}s, hold the ${position} dose on ${held}.`;
      for (const dosage of views(source)) {
        const rows = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
        expect(rows, source).toHaveLength(2);
        for (let i = 0; i < pair.length; i++) {
          const day = pair[i];
          const date = String(days.indexOf(day) + 4).padStart(2, "0");
          const choice = rows[i].choice!;
          const q = { ...week, ...clinic, alternativeChoices: { [choice.groupId]: choice.branchId } };
          const expected = day === held ? [date + "T19:45"] : [date + "T07:15", date + "T19:45"];
          expect(times(dosage, q), source).toEqual(expected);
          expect(calculateTotalUnits({ dosage, ...q }).totalUnits, source).toBe(2 * expected.length);
        }
      }
    }
  }
}, 60000);
