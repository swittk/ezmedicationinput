import { expect, it } from "vitest";
import {
  calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";
import { FhirPeriodUnit } from "../src/types";

const week = {
  from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC",
  limit: 16, durationValue: 7, durationUnit: FhirPeriodUnit.Day, eventClock: { MORN: "08:00", HS: "22:00" }
};
function views(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]
    .map(x => JSON.parse(JSON.stringify(x)) as typeof x);
}

type Input = ReturnType<typeof views>[number];

function alternatives(dosage: Input, count = 2) {
  const members = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
  const choices = members.flatMap(m => m.choice ? [m.choice] : []);
  expect(new Set(choices.map(c => c.groupId)).size).toBe(1);
  const branches = Array.from(new Set(choices.map(c => c.branchId)));
  expect(branches).toHaveLength(count);
  for (const read of [
    () => nextDueDoses(dosage, week), () => nextDueDosesDetailed(dosage, week),
    () => calculateTotalUnits({ dosage, ...week })
  ]) expect(read).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
  const selected = branches.map(id => ({ ...week, alternativeChoices: { [choices[0].groupId]: id } }));
  const due = selected.map(q => nextDueDosesDetailed(dosage, q)
    .filter(r => r.time < "2027-01-11").map(r => r.time.slice(8, 16)));
  const totals = () => selected.map(q => calculateTotalUnits({ dosage, ...q }).totalUnits);
  return { members, selected, due, totals };
}

const direction = "Take 2 capsules twice daily on Tuesdays or Thursdays, hold both doses on ";
it("applies a whole daily pair only to the selected intersecting weekday", () => {
  for (const [day, position] of [["Tuesday", 0], ["Thursday", 1]] as const) {
    for (const input of views(parseSig(direction + day + "."))) {
      const retained = JSON.stringify(input);
      const { members, selected, due, totals } = alternatives(input);
      expect(members.map(m => m.schedule?.recurrence?.frequency)).toEqual([2, 2]);
      expect(members[position].excludedWeekdays).toEqual([position === 0 ? "tue" : "thu"]);
      expect(members[1 - position].excludedWeekdays ?? []).toEqual([]);
      expect(due[position]).toEqual([]);
      expect(due[1 - position]).toHaveLength(2);
      expect(totals()).toEqual(position === 0 ? [0, 4] : [4, 0]);
      const grid = { byCode: { BID: ["06:30", "19:30"] } };
      const perMember = selected.map(q => ({ ...q, frequencyDefaults: grid }));
      expect(nextDueDoses(input, perMember[position])).toEqual([]);
      expect(nextDueDoses(input, perMember[1 - position]).slice(0, 2).map(s => s.slice(11, 16)))
        .toEqual(["06:30", "19:30"]);
      expect(calculateTotalUnits({ dosage: input, ...perMember[position] }).totalUnits).toBe(0);
      expect(JSON.stringify(input)).toBe(retained);
    }
  }
});

it("keeps independent daily and inclusive weekday schedules local to their own pair", () => {
  for (const [source, expected] of [
    ["Take 2 capsules twice daily on Tuesdays and Thursdays, hold both doses on Tuesday.", 4],
    ["Take 2 capsules twice daily, hold both doses on Tuesday.", 24]
  ] as const) for (const input of views(parseSig(source))) {
    expect(calculateTotalUnits({ dosage: input, ...week }).totalUnits).toBe(expected);
    const active = nextDueDoses(input, week).filter(time => time < "2027-01-11");
    expect(active.some(time => time.slice(0, 10) === "2027-01-05")).toBe(false);
    expect(active.filter(time => time.slice(0, 10) === "2027-01-07")).toHaveLength(2);
  }
});

it("retains a nonmatching weekday and the actual Thursday quantity in a mixed choice", () => {
  for (const input of views(parseSig(direction + "Friday."))) {
    const { totals } = alternatives(input);
    expect(totals()).toEqual([4, 4]);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("Friday");
  }
  const source = "Take 1 tablet twice daily on Tuesday or take 2 tablets daily on Thursday, hold both doses on Tuesday.";
  for (const input of views(parseSig(source))) expect(alternatives(input).totals()).toEqual([0, 2]);
});

it("retains both stated clocks on the unaffected weekday", () => {
  for (const source of ["Take 2 capsules at 08:00 and 20:00 on Tuesdays or Thursdays, hold both doses on Tuesday.",
    "Take 2 capsules in the morning and at bedtime on Tuesdays or Thursdays, hold both doses on Tuesday."]) {
    for (const input of views(parseSig(source))) {
      const { due, totals } = alternatives(input);
      expect(due[0]).toEqual([]);
      expect(due[1]).toHaveLength(2);
      expect(totals()).toEqual([0, 4]);
    }
  }
});

it("does not infer a fixed pair from tablet count, a frequency range or an interval", () => {
  for (const source of ["Take 2 capsules daily on Tuesdays or Thursdays, hold both doses on Tuesday.",
    "Take 1 tablet once or twice daily on Tuesdays or Thursdays, hold both doses on Tuesday.",
    "Take 2 capsules every 12 hours on Tuesdays or Thursdays, hold both doses on Tuesday."]) {
    for (const input of views(parseSig(source))) {
      expect(alternatives(input).members.every(m => !m.excludedWeekdays?.length)).toBe(true);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("both doses");
    }
  }
});

it("keeps an independently timed Friday dose outside the choice of untimed weekdays", () => {
  const parsed = parseSig("Take 1 tablet on Monday or on Tuesday and take 2 tablets at 19:00 on Friday.");
  const dosage = JSON.parse(JSON.stringify(parsed.fhirNext));
  const { due, totals } = alternatives(dosage);
  expect(due.map(times => times.map(time => time.slice(0, 2)))).toEqual([["04", "08"], ["05", "08"]]);
  expect(due.map(times => times[1])).toEqual(["08T19:00", "08T19:00"]);
  expect(totals()).toEqual([3, 3]);
});

it("keeps a final command's course local after a choice of days", () => {
  const parsed = parseSig("Take 1 tablet at 08:00 on Monday or at 09:00 on Tuesday and take 2 tablets on Thursday for 2 weeks.");
  const dosage = JSON.parse(JSON.stringify(parsed.fhirNext));
  const { selected } = alternatives(dosage);
  for (const [i, q] of selected.entries()) {
    const days = nextDueDosesDetailed(dosage, q)
      .filter(r => r.time < "2027-02-01").map(r => r.time.slice(8, 10));
    expect(days).toEqual(i ? ["05", "07", "12", "14", "19", "26"] : ["04", "07", "11", "14", "18", "25"]);
    expect(calculateTotalUnits({ dosage, ...q, durationValue: 28 }).totalUnits).toBe(8);
  }
});

it.each(["and", "or"])("applies both-dose holds to either weekday of every ordered %s pair", link => {
  const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  for (const first of days) for (const second of days) {
    if (first === second) continue;
    const pair = [first, second];
    for (const held of pair) {
      const source = `Take 2 capsules twice daily on ${first}s ${link} ${second}s, hold both doses on ${held}.`;
      const parsed = parseSig(source);
      expect(parsed.meta.leftoverText, source).toBeFalsy();
      const remaining = held === first ? second : first;
      const date = String(days.indexOf(remaining) + 4).padStart(2, "0");
      for (const dosage of views(parsed)) {
        if (link === "and") {
          expect(calculateTotalUnits({ dosage, ...week }).totalUnits, source).toBe(4);
          const due = nextDueDoses(dosage, week).filter(t => t < "2027-01-11");
          expect(due.map(t => t.slice(8, 10)), source).toEqual([date, date]);
        } else {
          const { due, totals } = alternatives(dosage);
          expect(totals(), source).toEqual(pair.map(day => day === held ? 0 : 4));
          expect(due.map(times => times.map(t => t.slice(0, 2))), source)
            .toEqual(pair.map(day => day === held ? [] : [date, date]));
        }
      }
    }
  }
}, 60000);
