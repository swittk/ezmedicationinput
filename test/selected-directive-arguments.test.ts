import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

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
    expect(member.amounts![0].quantity).toMatchObject({ value: 3, unit: "mL" });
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
  const start = "2027-01-04T00:00:00Z";
  const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 14,
    eventClock: { MORN: "07:15", EVE: "18:20" }, durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  const expected = Array.from({ length: 7 }, (_, day) => ["07:15", "18:20"].map(time =>
    "2027-01-" + String(day + 4).padStart(2, "0") + "T" + time + ":00+00:00")).flat();
  function requireOwners(view: ReturnType<typeof views>[number]) {
    const wire = JSON.parse(JSON.stringify(view));
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    const measured = rows.filter(row => row.amounts?.length);
    expect(measured.map(row => row.amounts![0].quantity)).toMatchObject([{ value: 2, unit: "mL" }]);
    expect(measured[0].target?.text).toBe("wound");
    const actions = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    const pour = actions.find(action => action.predicate.lemma === "pour");
    expect(pour?.args).toContainEqual(expect.objectContaining({ role: "destination", conceptId: "palm" }));
    const apply = actions.find(action => action.predicate.lemma === "apply");
    expect(apply?.args.some(arg => arg.role === "site" && (arg.conceptId === "wound" || arg.text === "wound"))).toBe(true);
    expect(nextDueDosesDetailed(wire, query).map(visit => visit.time)).toEqual(expected);
    expect(calculateTotalUnits({ ...query, dosage: wire })).toMatchObject({ totalUnits: 28, unit: "mL" });
  }
  const origins = views(source);
  for (const origin of origins) requireOwners(origin);
  for (const locale of ["en", "th"] as const) {
    const labels = new Set(origins.map(view => formatSig(view, "long", { locale, realizationMode: "normalized" })));
    for (const label of labels) for (const fresh of views(label)) requireOwners(fresh);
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
    const members = [];
    for (const stage of importCanonicalCourse(dosage).stages) members.push(...stage.administrations);
    expect(members).toHaveLength(2);
    expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
    expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
    expect(() => calculateTotalUnits({ ...week, dosage }))
      .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    for (const [index, member] of members.entries()) {
      expect(member.amounts![0].quantity).toMatchObject({ value: 2, unit: "mL" });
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

it.each([
  ["arm", "in the morning on Monday and at bedtime on Friday", ["04T08:00", "08T22:00"], false],
  ["wound", "at 08:00 on Monday and at 20:00 on Friday", ["04T08:00", "08T20:00"], false],
  ["wound", "in the morning on Monday or at bedtime on Friday", ["04T08:00", "08T22:00"], true],
  ["wound", "in the morning on Monday and at bedtime on Friday and in the evening on Sunday",
    ["04T08:00", "08T22:00", "10T18:00"], false]
] as const)("projects a shared preparation to the %s for %s", (site, tail, due, exclusive) => {
  const source = "Shake well. Pour 2 mL into the palm. Rub hands together, then apply to the " + site + " " + tail + ".";
  const from = "2027-01-04T00:00:00Z";
  const week = { from, orderedAt: from, timeZone: "UTC", eventClock: { MORN: "08:00", HS: "22:00", EVE: "18:00" },
    durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  const times = due.map(t => "2027-01-" + t + ":00+00:00");
  for (const view of views(source)) {
    const dosage = JSON.parse(JSON.stringify(view));
    const members = [];
    for (const stage of importCanonicalCourse(dosage).stages) members.push(...stage.administrations);
    expect(members).toHaveLength(due.length);
    if (exclusive) {
      expect(() => calculateTotalUnits({ ...week, dosage }))
        .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
      expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
      expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
    } else {
      expect(nextDueDoses(dosage, { ...week, limit: times.length })).toEqual(times);
      expect(calculateTotalUnits({ ...week, dosage })).toMatchObject({ totalUnits: times.length * 2, unit: "mL" });
    }
    for (const [index, member] of members.entries()) {
      expect(member.amounts![0].quantity).toMatchObject({ value: 2, unit: "mL" });
      expect(member.syntax?.site?.text).toBe(site);
      const actions = member.syntax!.instructionGraph!.actions;
      expect(actions.map(a => a.predicate.lemma)).toEqual(["shake", "pour", "rub", "apply"]);
      expect(actions[1].args[0]).toMatchObject({ role: "destination", text: "the palm" });
      expect(actions[2].args[0]).toMatchObject({ role: "site", text: "hands" });
      expect(actions[3].args[0]).toMatchObject({ role: "site", text: "the " + site });
      if (!exclusive) continue;
      const choice = member.choice!;
      const query = { ...week, alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(nextDueDoses(dosage, { ...query, limit: 1 })).toEqual([times[index]]);
      expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 2, unit: "mL" });
    }
  }
});

it.each(["2 g to the arm", "to the arm 2 g"])("keeps a final cadence with its own application amount in %s", phrase => {
  const source = "Pour 1 mL into the palm, rub hands together, then apply " + phrase + " twice daily.";
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  for (const view of views(source)) {
    const dosage = JSON.parse(JSON.stringify(view));
    const members = [];
    for (const stage of importCanonicalCourse(dosage).stages) members.push(...stage.administrations);
    expect(members).toHaveLength(1);
    const member = members[0];
    expect(member.amounts![0].quantity).toMatchObject({ value: 2, unit: "g" });
    expect(member.syntax?.site?.text).toBe("arm");
    const actions = member.syntax!.instructionGraph!.actions;
    expect(actions.map(a => a.predicate.lemma)).toEqual(["pour", "rub"]);
    const transfer = actions[0].args.find(a => a.role === "amount")!;
    expect(source.slice(transfer.span!.start, transfer.span!.end)).toBe("1 mL");
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 28, unit: "g" });
    expect(nextDueDoses(dosage, { ...query, limit: 2 })).toEqual([
      "2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"
    ]);
  }
});

it.each([
  ["Dissolve 1 tablet in water, then drink twice daily.", 14, "tab"],
  ["เขย่าขวด แล้วกิน 1 เม็ดวันละ 2 ครั้ง", 14, "tab"],
  ["Shake well. Pour 2 mL into the palm. Rub hands together, then apply to the wound every 8 hours.", 42, "mL"]
] as const)("retains the authored recurrence in %s", (source, totalUnits, unit) => {
  const from = "2027-01-04T00:00:00Z";
  for (const view of views(source)) {
    const dosage = JSON.parse(JSON.stringify(view));
    expect(calculateTotalUnits({ dosage, from, orderedAt: from, timeZone: "UTC",
      durationValue: 7, durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits, unit });
  }
});

it.each([
  ["in the morning or at bedtime, hold the morning dose on Tuesday", [12, 14],
    [["04T08:00", "06T08:00"], ["04T22:00", "05T22:00"]]],
  ["in the morning or at bedtime on Tuesdays and Thursdays, hold the morning dose on Tuesday", [2, 4],
    [["07T08:00", "14T08:00"], ["05T22:00", "07T22:00"]]],
  ["at bedtime or in the morning, hold the morning dose on Friday", [14, 12],
    [["04T22:00", "05T22:00"], ["04T08:00", "05T08:00"]]]
] as const)("keeps the prepared amount and withholds only the selected alternative for %s", (tail, totals, due) => {
  const source = "Shake well. Pour 2 mL into the palm. Rub hands together, then apply to the wound " + tail + ".";
  const from = "2027-01-04T00:00:00Z";
  const week = { from, orderedAt: from, timeZone: "UTC", eventClock: { MORN: "08:00", HS: "22:00" },
    durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  for (const view of views(source)) {
    const dosage = JSON.parse(JSON.stringify(view));
    const members = [];
    for (const stage of importCanonicalCourse(dosage).stages) members.push(...stage.administrations);
    expect(members).toHaveLength(2);
    expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
    expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
    expect(() => calculateTotalUnits({ ...week, dosage }))
      .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    for (const [index, member] of members.entries()) {
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mL" });
      const actions = member.syntax!.instructionGraph!.actions;
      expect(actions.slice(0, 4).map(a => a.predicate.lemma)).toEqual(["shake", "pour", "rub", "apply"]);
      expect(actions[1].args.some(a => a.text === "the palm")).toBe(true);
      expect(actions[3].args.some(a => a.text === "the wound")).toBe(true);
      const choice = member.choice!;
      const query = { ...week, alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: totals[index], unit: "mL" });
      expect(nextDueDoses(dosage, { ...query, limit: 2 })).toEqual(due[index].map(t => "2027-01-" + t + ":00+00:00"));
    }
  }
});

it.each([
  ["Shake well. Pour 2 mL into the palm. Rub hands together, then apply to the wound", "mL", 2, false],
  ["Shake well. Pour 2 mL into the palm. Rub hands together, then apply to the wound", "mL", 2, true],
  ["Dissolve 1 tablet in water, then drink", "tab", 1, false]
] as const)("keeps both weekday positions optional for %s with %s doses of %i and choice %s", (lead, unit, value, choice) => {
  const source = lead + " in the morning on Monday " + (choice ? "or" : "and") + " at bedtime on Friday as needed.";
  const from = "2027-01-04T00:00:00Z";
  const week = { from, orderedAt: from, timeZone: "UTC", eventClock: { MORN: "08:00", HS: "22:00" },
    durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  const times = ["2027-01-04T08:00:00+00:00", "2027-01-08T22:00:00+00:00"];
  for (const view of views(source)) {
    const dosage = JSON.parse(JSON.stringify(view));
    const members = [];
    for (const stage of importCanonicalCourse(dosage).stages) members.push(...stage.administrations);
    expect(members).toHaveLength(2);
    expect(members.map(m => m.asNeeded)).toEqual([true, true]);
    if (choice) {
      expect(() => calculateTotalUnits({ ...week, dosage }))
        .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
      expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
      expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
    }
    for (const [index, member] of members.entries()) {
      expect(member.amounts?.[0].quantity).toMatchObject({ unit, value });
      expect(member.syntax!.instructionGraph!.actions.map(a => a.predicate.lemma)).toEqual(
        unit === "mL" ? ["shake", "pour", "rub", "apply"] : ["dissolve", "drink"]);
      const branch = member.choice;
      const query = { ...week, alternativeChoices: branch ? { [branch.groupId]: branch.branchId } : undefined };
      const points = nextDueDosesDetailed(dosage, { ...query, limit: choice ? 1 : 2 });
      expect(points.map(p => p.time)).toEqual(choice ? [times[index]] : times);
      expect(points.every(p => p.asNeeded)).toBe(true);
      expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({
        totalUnits: choice ? value : value * 2, unit, quantityKind: "maximum"
      });
      if (!choice) break;
    }
  }
});

it.each([
  ["Dissolve 1 tablet in water, then drink", 1, "tab", "dissolve"],
  ["Dissolve 2 tablets in water and drink", 2, "tab", "dissolve"],
  ["Mix 1 packet with 10 mL of water, then drink", 1, "packet", "mix"]
] as const)("retains both the preparation and the selected consumer in %s", (lead, value, unit, action) => {
  const source = lead + " in the morning or at bedtime on Tuesdays and Thursdays, hold the morning dose on Tuesday.";
  const from = "2027-01-04T00:00:00Z";
  const week = { from, orderedAt: from, timeZone: "UTC", eventClock: { MORN: "08:00", HS: "22:00" },
    durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  for (const view of views(source)) {
    const dosage = JSON.parse(JSON.stringify(view));
    const members = [];
    for (const stage of importCanonicalCourse(dosage).stages) members.push(...stage.administrations);
    expect(members).toHaveLength(2);
    expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
    expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
    expect(() => calculateTotalUnits({ ...week, dosage }))
      .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    for (const [index, member] of members.entries()) {
      expect(member.amounts?.[0].quantity).toMatchObject({ unit, value });
      const graph = member.syntax!.instructionGraph!;
      expect(graph.actions.slice(0, 2).map(a => a.predicate.lemma)).toEqual([action, "drink"]);
      expect(graph.primaryOwnership).toMatchObject({ dose: { actionIndex: 0 }, administrationActionIndex: 1 });
      const branch = member.choice!;
      const query = { ...week, alternativeChoices: { [branch.groupId]: branch.branchId } };
      expect(nextDueDoses(dosage, { ...query, limit: 1 })).toEqual([
        index ? "2027-01-05T22:00:00+00:00" : "2027-01-07T08:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: value * (index + 1), unit });
    }
  }
});

it("applies a conditional hold to only its selected branch of a prepared drink", () => {
  const source = "Dissolve 2 tablets in water then drink in the morning or at bedtime, hold the morning dose if pulse < 60.";
  const from = "2027-01-04T00:00:00Z";
  const week = { from, orderedAt: from, timeZone: "UTC", eventClock: { MORN: "08:00", HS: "22:00" },
    durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  for (const view of views(source)) {
    const dosage = JSON.parse(JSON.stringify(view));
    const members = [];
    for (const stage of importCanonicalCourse(dosage).stages) members.push(...stage.administrations);
    expect(members).toHaveLength(2);
    for (const [index, member] of members.entries()) for (const pulse of [50, 60]) {
      const branch = member.choice!;
      const evaluateCondition = (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
        evaluateMedicationCondition(condition, { pulse });
      const query = { ...week, alternativeChoices: { [branch.groupId]: branch.branchId }, evaluateCondition };
      const held = !index && pulse < 60;
      expect(nextDueDoses(dosage, { ...query, limit: 1 })).toEqual(held ? [] :
        [index ? "2027-01-04T22:00:00+00:00" : "2027-01-04T08:00:00+00:00"]);
      expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(held ? 0 : 14);
    }
  }
});

it.each([
  ["Rinse mouth. Take 5 mL in the morning on Tuesday.", "en", 5],
  ["Shake well. Apply 2 mL to the wound in the morning on Tuesday.", "en", 2],
  ["เขย่าขวด แล้วรับประทาน 5 มล ตอนเช้าในวันอังคาร", "th", 5]
] as const)("preserves the measured recipient's day and event in %s", (source, locale, amount) => {
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  const from = "2027-01-04T00:00:00Z";
  const clock = { from, orderedAt: from, timeZone: "UTC", eventClock: { MORN: "08:00" } };
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const input = JSON.parse(JSON.stringify(view));
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].amounts?.[0].quantity).toMatchObject({ value: amount, unit: "mL" });
    expect(members[0].schedule?.recurrence).toMatchObject({ anchors: ["MORN"], dayOfWeek: ["tue"] });
    expect(nextDueDoses(input, { ...clock, limit: 2 })).toEqual([
      "2027-01-05T08:00:00+00:00", "2027-01-12T08:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...clock, durationValue: 7, durationUnit: FhirPeriodUnit.Day, dosage: input }))
      .toMatchObject({ totalUnits: amount, unit: "mL" });
  }
});
