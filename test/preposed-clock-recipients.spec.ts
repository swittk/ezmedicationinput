import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdvicePolarity, FhirPeriodUnit, calculateTotalUnits, formatSig, importCanonicalCourse,
  nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages, getMedicationInstructionAction
} from "../src";

function orders(source: string) {
  const p = parseSig(source);
  const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  return [p.meta.canonical.course!, wire(p.fhir), wire(p.fhirNext), wire(toFhirR5Dosages(p.fhir, p.course))];
}

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 2, durationValue: 2, durationUnit: FhirPeriodUnit.Day };
const clock = ["08:00:00", "20:00:00"];

describe("preposed exact clocks and their recipients", () => {
  it.each([
    ["At 8 am or 8 pm, gargle 5 mL for 30 seconds.", 5, 5, "mL"],
    ["At 8 am or 8 pm, take 1 tablet daily.", 1, 1, "tab"],
    ["เวลา 08:00 หรือ 20:00 รับประทาน 1 เม็ด วันละครั้ง.", 1, 1, "tab"],
    ["At 8 am, take 1 tablet or at 8 pm, take 2 tablets.", 1, 2, "tab"],
    ["เวลา 08:00, รับประทาน 1 เม็ด หรือ เวลา 20:00, รับประทาน 2 เม็ด", 1, 2, "tab"],
    ["At 8 am or 8 pm, take 8 tablets.", 8, 8, "tab"]
  ] as const)("schedules only the selected administration in %s", (source, first, second, unit) => {
    for (const order of orders(source)) {
      const { stages } = importCanonicalCourse(order);
      expect(stages).toHaveLength(1);
      const members = stages[0].administrations;
      expect(members).toHaveLength(2);
      expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
      expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
      expect(() => calculateTotalUnits({ ...query, dosage: order }))
        .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
      for (const [index, member] of members.entries()) {
        const choice = member.choice!, amount = index ? second : first;
        expect(member.amounts?.[0].quantity).toMatchObject({ value: amount, unit });
        expect(member.schedule?.recurrence?.clocks).toEqual([clock[index]]);
        const selected = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
        expect(nextDueDosesDetailed(order, selected).map(row =>
          [row.time.slice(8, 16), row.administration.amounts?.[0].quantity?.value])).toEqual([
          ["04T" + clock[index].slice(0, 5), amount], ["05T" + clock[index].slice(0, 5), amount]
        ]);
        expect(calculateTotalUnits({ ...selected, dosage: order })).toMatchObject({ totalUnits: 2 * amount, unit });
      }
    }
  });

  it("keeps a separately measured instruction outside the preposed clock choice", () => {
    for (const order of orders("At 8 am or 8 pm, take 1 tablet daily. Take 2 tablets at 22:00.")) {
      const rows = importCanonicalCourse(order).stages.flatMap(stage => stage.administrations);
      expect(rows.map(row => row.schedule?.recurrence?.clocks)).toEqual([
        ["08:00:00"], ["20:00:00"], ["22:00:00"]]);
      expect(rows[2].choice).toBeUndefined();
      for (const member of rows.slice(0, 2)) {
        const choice = member.choice!;
        const selected = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
        expect(nextDueDoses(order, selected).map(time => time.slice(11, 16)))
          .toEqual([member.schedule!.recurrence!.clocks![0].slice(0, 5), "22:00"]);
        expect(calculateTotalUnits({ ...selected, dosage: order })).toMatchObject({ unit: "tab", totalUnits: 6 });
      }
    }
  });

  it("consumes only the localized heading of the clock choice before an independent instruction", () => {
    const source = orders("At 8 am or 8 pm, take 1 tablet daily. Take 2 tablets at 22:00.")[0];
    for (const locale of ["en", "th"] as const) {
      const label = formatSig(source, "long", { locale, realizationMode: "normalized" });
      const cold = parseSig(label);
      expect(cold.meta.leftoverText).toBeFalsy();
      const rows = cold.meta.canonical.course!.stages.flatMap(stage => stage.administrations);
      expect(rows.map(row => [row.amounts?.[0]?.quantity?.value, !!row.choice])).toEqual([[1, true], [1, true], [2, false]]);
    }
  });

  it("lets a registered custom Method select one of its authored clock branches", () => {
    const parsed = parseSig("At 8 am or 8 pm, rill 5 mL for 30 seconds.", {
      instructionActionMap: { rill: { ...getMedicationInstructionAction("gargle")!,
        code: "clinic-rill", display: "Rill", aliases: ["rill"] } }
    });
    for (const order of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
      toFhirR5Dosages(parsed.fhir, parsed.course)].map(value => JSON.parse(JSON.stringify(value)))) {
      const rows = importCanonicalCourse(order).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(2);
      expect(rows.map(row => row.schedule?.recurrence?.clocks)).toEqual(clock.map(value => [value]));
      const group = rows[0].choice?.groupId;
      expect(group).toBeDefined();
      expect(rows[1].choice?.groupId).toBe(group);
      expect(rows[1].choice?.branchId).not.toBe(rows[0].choice?.branchId);
      for (const row of rows) {
        expect(row.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
        const action = row.syntax?.instructionGraph?.actions.find(frame => frame.predicate.lemma === "clinic-rill");
        expect(action?.args.find(arg => arg.role === AdviceArgumentRole.Duration)?.quantity)
          .toMatchObject({ value: 30, unit: "s" });
      }
      expect(() => nextDueDoses(order, query))
        .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    }
  });

  it("keeps a conjunctive clock list on a single measured gargle", () => {
    for (const order of orders("At 8 am and 8 pm, gargle 5 mL for 30 seconds.")) {
      const members = importCanonicalCourse(order).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].choice).toBeUndefined();
      expect(members[0].schedule?.recurrence?.clocks).toEqual(clock);
      expect(calculateTotalUnits({ ...query, dosage: order })).toMatchObject({ totalUnits: 20, unit: "mL" });
    }
  });

  it.each([
    "At 8 am or 8 pm, do not take 1 tablet.",
    "At 8 am and 8 pm, do not take 1 tablet.",
    "เวลา 08:00 หรือ 20:00, ห้ามรับประทาน 1 เม็ด"
  ])("keeps the complete prohibition without a positive amount in %s", source => {
    for (const order of orders(source)) {
      const members = importCanonicalCourse(order).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.length ?? 0).toBe(0);
      expect(members[0].schedule?.recurrence?.clocks).toBeUndefined();
      const actions = members[0].syntax!.instructionGraph!.actions;
      expect(actions).toHaveLength(1);
      expect(actions[0].polarity).toBe(AdvicePolarity.Negate);
      expect(actions[0].args.find(a => a.role === AdviceArgumentRole.Amount)?.quantity?.value).toBe(1);
      const times = actions[0].args.filter(a => a.role === AdviceArgumentRole.Time);
      if (times.length === 1) expect(times[0].text).toBe(source.split(",")[0]);
      else expect(times.map(a => a.normalized)).toEqual(clock);
      expect(nextDueDoses(order, query)).toEqual([]);
    }
  });
});
