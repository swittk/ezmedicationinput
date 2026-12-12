import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

function views(source: string) {
  const result = parseSig(source);
  expect(result.meta.leftoverText).toBeFalsy();
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)];
}

it("selects the prepared amount at both events and excludes only the authored morning", () => {
  const source = "Shake well. Pour 2 mL into the palm. Rub hands together, then apply to the wound " +
    "in the morning and at bedtime on Tuesdays and Thursdays, hold the morning dose on Tuesday.";
  const from = "2027-01-04T00:00:00Z";
  const week = { from, orderedAt: from, timeZone: "UTC", eventClock: { MORN: "08:00", HS: "22:00" },
    durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  for (const view of views(source)) {
    const input = JSON.parse(JSON.stringify(view));
    const stages = importCanonicalCourse(input).stages;
    expect(stages).toHaveLength(1);
    const members = stages[0].administrations;
    expect(members.map(m => m.excludedWeekdays)).toEqual([["tue"], undefined]);
    for (const member of members) {
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mL" });
      const actions = member.syntax?.instructionGraph?.actions;
      expect(actions?.slice(0, 4).map(a => a.predicate.lemma)).toEqual(["shake", "pour", "rub", "apply"]);
      expect(actions?.[1].args.some(a => a.text === "the palm")).toBe(true);
      expect(actions?.[3].args.some(a => a.text === "the wound")).toBe(true);
    }
    expect(nextDueDoses(input, { ...week, limit: 3 })).toEqual([
      "2027-01-05T22:00:00+00:00", "2027-01-07T08:00:00+00:00", "2027-01-07T22:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...week, dosage: input })).toMatchObject({ totalUnits: 6, unit: "mL" });
  }
});

it("retains both clocks on both days after an independent rinse", () => {
  const source = "Rinse the wound, then apply to the wound at 08:00 and 20:00 on Tuesdays and Thursdays.";
  for (const input of views(source)) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.schedule?.recurrence).toMatchObject({
      clocks: ["08:00:00", "20:00:00"], dayOfWeek: ["tue", "thu"]
    });
    expect(member.syntax?.instructionGraph?.actions[0].predicate.lemma).toBe("rinse");
  }
});

it("keeps the authored local Thai preparation actions in order", () => {
  const source = "เขย่าขวด แล้วเทลงฝ่ามือ แล้วถูให้เกิดฟอง";
  for (const input of views(source)) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.syntax?.instructionGraph?.actions.map(a => a.sourceText)).toEqual([
      "เขย่าขวด", "เทลงฝ่ามือ", "ถูให้เกิดฟอง"
    ]);
    expect(member.schedule).toBeUndefined();
  }
});

it.each([
  "Use 3 mL twice daily in the morning and in the evening.",
  "ใช้ครั้งละ 3 มล. วันละ 2 ครั้ง ตอนเช้าและตอนเย็น"
])("selects the Activity and all further directives after %s", lead => {
  const source = lead + " เขย่าขวดก่อนใช้ เทลงฝ่ามือ แล้วล้างออกด้วยน้ำสะอาด.";
  const from = "2027-01-04T00:00:00Z";
  const week = { from, orderedAt: from, timeZone: "UTC", eventClock: { MORN: "08:00", EVE: "18:00" },
    durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  for (const view of views(source)) {
    const input = JSON.parse(JSON.stringify(view));
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(1);
    const member = members[0];
    expect(member.amounts[0].quantity).toMatchObject({ value: 3, unit: "mL" });
    expect(member.schedule?.recurrence?.anchors).toEqual(["MORN", "EVE"]);
    const actions = member.syntax!.instructionGraph!.actions;
    expect(actions).toMatchObject([
      { predicate: { lemma: "shake" }, args: [{ role: "container" }, { role: "activity", relation: "before", text: "ใช้" }] },
      { predicate: { lemma: "pour" }, args: [{ role: "destination", text: "ฝ่ามือ" }] },
      { predicate: { lemma: "rinse" }, args: [{ role: "substance", text: "น้ำสะอาด" }] }
    ]);
    for (const action of actions) for (const arg of action.args) {
      expect(source.slice(arg.span!.start, arg.span!.end)).toEqual(arg.text);
    }
    expect(nextDueDoses(input, { ...week, limit: 2 })).toEqual([
      "2027-01-04T08:00:00+00:00", "2027-01-04T18:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...week, dosage: input })).toMatchObject({ totalUnits: 42, unit: "mL" });
  }
});

it("retains the measured morning and evening use before a distinct wound application", () => {
  const source = "ใช้ครั้งละ 2 มล. เช้าเย็น เขย่าขวดก่อนใช้ เทลงฝ่ามือ แล้วทาที่แผล";
  for (const view of views(source)) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(view)));
    const member = course.stages[0].administrations[0];
    expect(member.amounts[0].quantity).toMatchObject({ value: 2, unit: "mL" });
    expect(member.schedule?.recurrence?.anchors).toEqual(["MORN", "EVE"]);
    expect(member.syntax?.instructionGraph?.actions[1].args[0]).toMatchObject({ role: "destination", text: "ฝ่ามือ" });
  }
});

it.each([
  ["Use 3 mL morning and evening.", "มือ", 42],
  ["Use 3 mL morning and evening.", "แผล", 42],
  ["Apply 1 mL twice daily.", "แผล", 14],
  ["Apply 1 mL twice daily.", "ผิวหนัง", 14]
] as const)("keeps before-use on shake and the local Site on wash after %s", (lead, site, totalUnits) => {
  const source = lead + " เขย่าขวดก่อนใช้ เทลงฝ่ามือ ถูให้เกิดฟอง ล้าง" + site + " แล้วล้างออกด้วยน้ำสะอาด";
  const from = "2027-01-04T00:00:00Z";
  for (const view of views(source)) {
    const input = JSON.parse(JSON.stringify(view));
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    const graph = members[0].syntax!.instructionGraph!;
    expect(graph.sourceText).toBe(source);
    expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["shake", "pour", "rub", "wash", "rinse"]);
    expect(graph.actions[0].args[1]).toMatchObject({ role: "activity", relation: "before", text: "ใช้" });
    expect(graph.actions[3].args).toMatchObject([{ role: "site", text: site }]);
    for (const action of graph.actions) for (const arg of action.args)
      expect(source.slice(arg.span!.start, arg.span!.end)).toBe(arg.text);
    expect(calculateTotalUnits({ dosage: input, from, orderedAt: from, timeZone: "UTC",
      eventClock: { MORN: "08:00", EVE: "18:00" }, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits, unit: "mL", quantityKind: "scheduled" });
  }
});

it.each([
  ["in the morning or at bedtime on Tuesdays and Thursdays", ["MORN", "HS"], ["tue", "thu"], 4],
  ["at bedtime or in the morning on Wednesdays", ["HS", "MORN"], ["wed"], 2]
] as const)("keeps the prepared amount on each exclusive event in %s", (tail, events, weekdays, totalUnits) => {
  const source = "Shake well. Pour 2 mL into the palm. Rub hands together, then apply to the wound " + tail + ".";
  const from = "2027-01-04T00:00:00Z";
  const week = { from, orderedAt: from, timeZone: "UTC", eventClock: { MORN: "08:00", HS: "22:00" },
    durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  for (const view of views(source)) {
    const dosage = JSON.parse(JSON.stringify(view));
    const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(2);
    expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
    expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
    expect(() => calculateTotalUnits({ ...week, dosage }))
      .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    for (const [index, member] of members.entries()) {
      expect(member.amounts[0].quantity).toMatchObject({ value: 2, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ anchors: [events[index]], dayOfWeek: weekdays });
      const actions = member.syntax!.instructionGraph!.actions;
      expect(actions.map(a => a.predicate.lemma)).toEqual(["shake", "pour", "rub", "apply"]);
      expect(actions[1].args.some(a => a.text === "the palm")).toBe(true);
      expect(actions[3].args.some(a => a.text === "the wound")).toBe(true);
      const choice = member.choice!;
      const query = { ...week, alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits, unit: "mL" });
      const day = weekdays[0] === "wed" ? "06" : "05";
      const time = events[index] === "MORN" ? "08:00" : "22:00";
      expect(nextDueDoses(dosage, { ...query, limit: 1 })).toEqual([`2027-01-${day}T${time}:00+00:00`]);
    }
  }
});
