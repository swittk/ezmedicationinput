import { expect, it } from "vitest";
import {
  calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";
import { FhirPeriodUnit } from "../src/types";

const week = {
  from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC",
  limit: 60, durationValue: 7, durationUnit: FhirPeriodUnit.Day, eventClock: { MORN: "08:00", HS: "22:00" }
};
const instruction = "Take 2 capsules in the morning and at bedtime on Tuesdays or Thursdays";
const hold = ", hold the morning dose on Tuesday.";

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

it("keeps the selected daily recurrence on both sides of a weekday choice", () => {
  for (const input of views(parseSig("Take 1 tablet daily on Monday or Thursday."))) {
    const { members, totals } = alternatives(input);
    expect(members.map(m => m.schedule?.recurrence)).toMatchObject([
      { frequency: 1, dayOfWeek: ["mon"] }, { frequency: 1, dayOfWeek: ["thu"] }
    ]);
    expect(totals()).toEqual([1, 1]);
    for (const [locale, days] of [["en", ["Monday", " or ", "Thursday"]], ["th", ["วันจันทร์", "หรือ", "วันพฤหัสบดี"]]] as const) {
      const label = formatSig(input, "long", { locale, realizationMode: "normalized" });
      for (const part of days) expect(label).toContain(part);
    }
  }
});

it("selects one warning owner for a held weekday and the matching daypart or clock", () => {
  for (const [source, evening] of [
    [instruction + hold, "22:00"],
    ["Take 2 capsules at 08:00 and 20:00 on Tuesdays or Thursdays" + hold, "20:00"]
  ] as const) for (const input of views(parseSig(source))) {
    const { members, due, totals } = alternatives(input);
    expect(due).toEqual([["05T" + evening], ["07T08:00", "07T" + evening]]);
    expect(totals()).toEqual([2, 4]);
    const owners = members.filter(m => m.syntax?.instructionGraph?.actions.some(a => a.predicate.lemma === "hold"));
    expect(owners).toHaveLength(1);
    expect(owners[0].excludedWeekdays).toEqual(["tue"]);
    expect(owners[0].schedule?.recurrence?.dayOfWeek).toEqual(["tue"]);
    const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(text.toLowerCase().split("hold the morning dose on tuesday")).toHaveLength(2);
  }
});

it("retains the preceding rinse instruction separately from the selected capsule schedule", () => {
  const source = "Shake well. Pour 2 mL into the palm. Rub into the scalp, then rinse the scalp once daily as needed. " +
    instruction + hold;
  for (const dosage of views(parseSig(source, { locale: "en" }))) {
    const { members, selected, due } = alternatives(dosage);
    const prefix = members.filter(m => !m.choice);
    expect(prefix).toHaveLength(1);
    const actions = prefix[0].syntax!.instructionGraph!.actions;
    expect(actions.map(a => a.predicate.lemma)).toEqual(["shake", "pour", "rub", "rinse"]);
    const [site, time, need] = actions[3].args;
    expect(site).toMatchObject({ role: "site", text: "the scalp" });
    expect(time).toMatchObject({ role: "time", text: "once daily", coding: { code: "QD" } });
    expect(need).toMatchObject({ role: "manner", text: "as needed", asNeeded: true });
    expect(source.slice(time.span!.start, need.span!.end)).toBe("once daily as needed");
    expect(due).toEqual([["05T22:00"], ["07T08:00", "07T22:00"]]);
    for (const q of selected) expect(() => calculateTotalUnits({ dosage, ...q }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("binds the other weekday's bedtime restriction and leaves an unmatched warning without a deduction", () => {
  for (const dosage of views(parseSig(instruction + ", hold the bedtime dose on Thursday."))) {
    const { due, totals } = alternatives(dosage);
    expect(due).toEqual([["05T08:00", "05T22:00"], ["07T08:00"]]);
    expect(totals()).toEqual([4, 2]);
  }
  for (const dosage of views(parseSig(instruction + ", hold the morning dose on Friday."))) {
    const { due, totals } = alternatives(dosage);
    expect(due).toEqual([["05T08:00", "05T22:00"], ["07T08:00", "07T22:00"]]);
    expect(totals()).toEqual([4, 4]);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toContain("Friday");
  }
});

it("retains explicit unequal administrations and a third independently selectable weekday", () => {
  for (const dosage of views(parseSig("Take 1 tablet at 08:00 on Mondays or take 2 tablets at 20:00 on Thursdays."))) {
    const { due, totals } = alternatives(dosage);
    expect(due).toEqual([["04T08:00"], ["07T20:00"]]);
    expect(totals()).toEqual([1, 2]);
  }
  for (const dosage of views(parseSig("Take 1 tablet on Monday or Wednesday or Friday."))) {
    const { members, totals } = alternatives(dosage, 3);
    expect(members.map(m => m.schedule?.recurrence?.dayOfWeek)).toEqual([["mon"], ["wed"], ["fri"]]);
    expect(totals()).toEqual([1, 1, 1]);
  }
});

it("retains the conjunction and an independent prohibition without creating a choice", () => {
  const source = "Take 2 capsules in the morning and at bedtime on Tuesdays and Thursdays" + hold;
  for (const dosage of views(parseSig(source)))
    expect(calculateTotalUnits({ dosage, ...week }).totalUnits).toBe(6);
  for (const dosage of views(parseSig("Do not take 1 tablet daily on Monday or Thursday."))) {
    const member = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(member.choice).toBeUndefined();
    expect(member.syntax!.instructionGraph!.actions[0].polarity).toBe("negate");
    expect(nextDueDoses(dosage, week)).toEqual([]);
  }
});

it.each([
  ["Take 1 tablet Monday and Wednesday or Friday", "en"],
  ["Take 1 tablet on Monday and Wednesday or Friday", "en"],
  ["กิน 1 เม็ด วันจันทร์และวันพุธหรือวันศุกร์", "th"]
] as const)("requires a choice between the complete weekday list and its alternative in %s", (source, locale) => {
  const p = parseSig(source, { locale });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of views(p)) {
    const { members, due, totals } = alternatives(input);
    expect(members.map(m => m.schedule?.recurrence?.dayOfWeek)).toEqual([["mon", "wed"], ["fri"]]);
    expect(due.map(branch => branch.map(time => time.slice(0, 2)))).toEqual([["04", "06"], ["08"]]);
    expect(totals()).toEqual([2, 1]);
  }
});

it.each([
  ["Take 1 tablet Friday or Monday and Wednesday", "en", ["fri"], ["08"]],
  ["กิน 1 เม็ด วันศุกร์หรือวันจันทร์และวันพุธ", "th", ["fri"], ["08"]],
  ["Take 1 tablet Tuesday and Thursday or Monday and Wednesday", "en", ["tue", "thu"], ["05", "07"]]
] as const)("keeps the complete second weekday list under one choice in %s", (source, locale, first, dates) => {
  const p = parseSig(source, { locale });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of views(p)) {
    const { members, due, totals } = alternatives(input);
    expect(members.map(m => m.schedule?.recurrence?.dayOfWeek)).toEqual([first, ["mon", "wed"]]);
    expect(due.map(branch => branch.map(time => time.slice(0, 2)))).toEqual([dates, ["04", "06"]]);
    expect(totals()).toEqual([dates.length, 2]);
  }
});

it.each([
  ["Take 2 capsules at bedtime on Tuesdays or Thursdays, hold on Thursday", [["05T22:00"], []], [2, 0]],
  ["Take 2 capsules at bedtime on Tuesdays or Thursdays, hold on Tuesday.", [[], ["07T22:00"]], [0, 2]],
  ["Take 2 capsules at bedtime on Tuesdays or Thursdays, hold on Friday.", [["05T22:00"], ["07T22:00"]], [2, 2]]
] as const)("applies the weekday of a bare hold to the matching choice in %s", (source, dates, units) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of views(p)) {
    const { members, due, totals } = alternatives(input);
    expect(members.map(m => m.schedule?.recurrence?.dayOfWeek)).toEqual([["tue"], ["thu"]]);
    expect(due).toEqual(dates);
    expect(totals()).toEqual(units);
    const held = members.filter(m => m.syntax?.instructionGraph?.actions.some(a => a.predicate.lemma === "hold"));
    expect(held).toHaveLength(1);
  }
});
