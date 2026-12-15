import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const week = {
  from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC",
  limit: 4, durationValue: 7, durationUnit: FhirPeriodUnit.Day, eventClock: { MORN: "07:15", HS: "22:00" }
};
function forms(source: string) {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course), toFhirR5Dosages(p.fhirNext)]
    .map(v => JSON.parse(JSON.stringify(v)) as typeof v);
}
function selected(dosage: ReturnType<typeof forms>[number]) {
  const members = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
  expect(members.map(m => m.schedule?.recurrence?.dayOfWeek)).toEqual([["mon"], ["thu"]]);
  expect(new Set(members.map(m => m.choice?.groupId)).size).toBe(1);
  expect(new Set(members.map(m => m.choice?.branchId)).size).toBe(2);
  for (const read of [
    () => nextDueDoses(dosage, week), () => nextDueDosesDetailed(dosage, week),
    () => calculateTotalUnits({ ...week, dosage })
  ]) expect(read).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
  return members.map(m => ({ ...week, alternativeChoices: { [m.choice!.groupId]: m.choice!.branchId } }));
}

it("keeps a named position with its own untimed weekday and declines an unallocated hold", () => {
  for (const [index, source] of [
    [0, "Take 1 tablet Monday or Thursday, hold the morning dose on Monday."],
    [0, "Take 1 tablet Monday or Thursday, hold the 08:00 dose on Monday."],
    [1, "Take 1 tablet Monday or Thursday, hold the bedtime dose on Thursday."],
    [0, "Take 1 tablet Monday or Thursday, hold the bedtime dose on Monday if dizzy."],
    [1, "รับประทาน 1 เม็ด วันจันทร์หรือวันพฤหัสบดี งดยามื้อเช้าวันพฤหัสบดี"],
    [0, "รับประทาน 1 เม็ด วันจันทร์หรือวันพฤหัสบดี งดยามื้อก่อนนอนวันจันทร์"]
  ] as const) {
    for (const dosage of forms(source)) {
      const options = selected(dosage);
      let calls = 0;
      const guard = () => { calls++; return true; };
      const held = { ...options[index], evaluateCondition: guard };
      for (const read of [
        () => nextDueDoses(dosage, held), () => nextDueDosesDetailed(dosage, held),
        () => calculateTotalUnits({ ...held, dosage })
      ]) expect(read).toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
      const other = { ...options[1 - index], evaluateCondition: guard };
      expect(nextDueDoses(dosage, other)[0].slice(0, 10)).toBe(index === 0 ? "2027-01-07" : "2027-01-04");
      expect(nextDueDosesDetailed(dosage, other).map(d => d.time)).toEqual(nextDueDoses(dosage, other));
      expect(calculateTotalUnits({ ...other, dosage }).totalUnits).toBe(1);
      expect(calls).toBe(0);
      const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }).split(" or ");
      const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }).split("หรือ");
      expect(en[index]).toMatch(/hold/);
      // The clock nominal now has native Thai realization. Keep the
      // withholding action, its exact time and weekday on the same branch.
      if (source.includes("08:00")) expect(th[index]).toMatch(/งด[^.]*มื้อ\s*08:00\s*น\.\s*เมื่อวันจันทร์/u);
      else expect(th[index]).toMatch(/งด/u);
      expect(en[1 - index]).not.toMatch(/hold/);
      expect(th[1 - index]).not.toMatch(/งด|hold/iu);
    }
  }
});

it("uses a matching selected time and leaves an unrelated time or weekday alone", () => {
  for (const [source, monday] of [
    ["Take 1 tablet in the morning Monday or Thursday, hold the morning dose on Monday.", 0],
    ["Take 1 tablet at bedtime Monday or Thursday, hold the bedtime dose on Monday.", 0],
    ["Take 1 tablet at 08:00 Monday or Thursday, hold the morning dose on Monday.", 0],
    ["Take 1 tablet at 20:00 Monday or Thursday, hold the morning dose on Monday.", 1],
    ["Take 1 tablet Monday or Thursday, hold the bedtime dose on Friday.", 1]
  ] as const) {
    for (const dosage of forms(source))
      expect(selected(dosage).map(o => calculateTotalUnits({ ...o, dosage }).totalUnits)).toEqual([monday, 1]);
  }
});

const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

it.each(weekdays)("resolves weekday positions when the hold names %s", held => {
  const other = weekdays[(weekdays.indexOf(held) + 3) % weekdays.length];
  for (const days of [[held, other], [other, held]]) {
    for (const [time, position, quantity] of [
      ["", "morning", undefined],
      ["in the morning ", "morning", 0],
      ["at bedtime ", "bedtime", 0],
      ["at 08:00 ", "morning", 0],
      ["at 20:00 ", "morning", 1]
    ] as const) {
      const source = `Take 1 tablet ${time}${days.join(" or ")}, hold the ${position} dose on ${held}.`;
      for (const dosage of forms(source)) {
        const members = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
        expect(members, source).toHaveLength(2);
        for (let i = 0; i < days.length; i++) {
          const choice = members[i].choice!;
          expect(members[i].schedule?.recurrence?.dayOfWeek, source).toEqual([days[i].slice(0, 3).toLowerCase()]);
          const options = { ...week, alternativeChoices: { [choice.groupId]: choice.branchId } };
          const total = () => calculateTotalUnits({ ...options, dosage }).totalUnits;
          if (days[i] === held && quantity === undefined)
            expect(total, source).toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
          else expect(total(), source).toBe(days[i] === held ? quantity : 1);
        }
      }
    }
  }
}, 30000);

it.each(weekdays)("keeps a bare hold on %s once across a choice", held => {
  const i = weekdays.indexOf(held);
  const other = weekdays[(i + 2) % 7], third = weekdays[(i + 5) % 7];
  for (const days of [[held, other], [other, held], [other, third]]) {
    const source = `Take 2 capsules at bedtime on ${days.join("s or ")}s, hold on ${held}.`;
    for (const dosage of forms(source)) {
      const members = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
      expect(members, source).toHaveLength(2);
      const actions = members.flatMap(m => m.syntax?.instructionGraph?.actions ?? []);
      expect(actions.filter(a => a.predicate.lemma === "hold"), source).toHaveLength(1);
      for (let j = 0; j < days.length; j++) {
        const choice = members[j].choice!;
        const options = { ...week, alternativeChoices: { [choice.groupId]: choice.branchId } };
        expect(calculateTotalUnits({ ...options, dosage }).totalUnits, source).toBe(days[j] === held ? 0 : 2);
      }
    }
  }
}, 30000);
