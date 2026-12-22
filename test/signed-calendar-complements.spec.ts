import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const timing = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };

function views(p: ReturnType<typeof parseSig>) {
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)];
}

const query = { ...timing, frequencyDefaults: {
  byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] },
  byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] }
} };
const week = { durationUnit: FhirPeriodUnit.Day, durationValue: 7 };
const daily = ["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"];

type Input = ReturnType<typeof views>[number];

function onlyWarnings(input: Input) {
  const members = importCanonicalCourse(input).stages[0].administrations;
  expect(members).toHaveLength(1);
  expect(members[0].schedule).toBeUndefined();
  expect(nextDueDoses(input, query)).toEqual([]);
  expect(() => calculateTotalUnits({ dosage: input, ...query, ...week }))
    .toThrow(expect.objectContaining({ code: "missing-dose" }));
  return members[0].syntax!.instructionGraph!;
}

it("keeps the weekday on the prohibition carrying its own frequency", () => {
  for (const source of [
    "Do not take 1 tablet daily on Mondays.",
    "Do not crush or take 1 tablet daily on Mondays.",
    "Do not press patch on skin 10 seconds twice daily or take 1 tablet daily on Mondays."
  ]) for (const input of views(parseSig(source))) {
    const original = structuredClone(input);
    const actions = onlyWarnings(input).actions;
    const target = actions[actions.length - 1];
    expect(target).toMatchObject({
      predicate: { lemma: "take" }, polarity: "negate", args: [
        { role: "amount", quantity: { value: 1, unit: "tab" } },
        { role: "time", coding: { code: "QD" } },
        { role: "time", relation: "on", text: "Mondays" }
      ]
    });
    expect(input).toEqual(original);
  }
});

it("keeps a selected course boundary inside the timed warning", () => {
  for (const source of [
    "Do not take 1 tablet daily starting 2027-01-05.",
    "Do not crush or take 1 tablet daily starting 2027-01-05."
  ]) for (const input of views(parseSig(source))) {
    const actions = onlyWarnings(input).actions;
    expect(actions[actions.length - 1]).toMatchObject({
      predicate: { lemma: "take" }, polarity: "negate", args: [
        { role: "amount", quantity: { value: 1, unit: "tab" } },
        { role: "time", coding: { code: "QD" } },
        { role: "time", text: "starting 2027-01-05" }
      ]
    });
  }
});

it("retains all seven earlier daily tablets despite a separately timed prohibition", () => {
  for (const [source, restriction] of [
    ["Take 1 tablet daily. Do not crush or take 2 tablets twice daily on Mondays.", "Mondays"],
    ["Take 1 tablet daily. Do not crush or take 2 tablets twice daily starting 2027-01-05.", "starting 2027-01-05"]
  ]) for (const input of views(parseSig(source))) {
    const actions = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!.actions;
    expect(actions[actions.length - 1]).toMatchObject({
      predicate: { lemma: "take" }, polarity: "negate", args: [
        { role: "amount", quantity: { value: 2, unit: "tab" } },
        { role: "time", coding: { code: "BID" } },
        { role: "time", text: restriction }
      ]
    });
    expect(nextDueDoses(input, query)).toEqual(daily);
    expect(calculateTotalUnits({ dosage: input, ...query, ...week }))
      .toMatchObject({ totalUnits: 7, unit: "tab", quantityKind: "scheduled" });
  }
});

it("leaves a genuine positive medication calendar on the measured order", () => {
  for (const [source, totalUnits] of [
    ["Do not crush. Take 1 tablet daily on Mondays.", 1],
    ["Do not crush. Take 1 tablet daily starting 2027-01-05.", 6],
    ["Do not crush or take 1 tablet daily. Take 2 tablets once daily on Mondays.", 2]
  ] as const) for (const input of views(parseSig(source))) {
    expect(calculateTotalUnits({ dosage: input, ...query, ...week }))
      .toMatchObject({ totalUnits, unit: "tab", quantityKind: "scheduled" });
  }
});

it("keeps the entire dated course on a prohibition in place of a positive supply", () => {
  for (const source of [
    "Do not take 1 tablet twice daily starting 2027-01-05 for 3 days.",
    "Do not take 1 tablet twice daily starting 2027-01-05 for 3 days if dizzy."
  ]) for (const input of views(parseSig(source))) {
    const actions = onlyWarnings(input).actions;
    expect(actions).toMatchObject([{ predicate: { lemma: "take" }, polarity: "negate", args: [
      { role: "amount", quantity: { value: 1, unit: "tab" } },
      { role: "time", coding: { code: "BID" } },
      { role: "time", text: "starting 2027-01-05" },
      { role: "duration", quantity: { value: 3, unit: "d" } }
    ] }]);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/do not take/i);
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ห้าม");
  }
  for (const input of views(parseSig("Take 1 tablet twice daily starting 2027-01-05 for 3 days."))) {
    expect(calculateTotalUnits({ dosage: input, ...query, ...week })).toMatchObject({ totalUnits: 6, unit: "tab" });
  }
});

it("excludes only the matching measured dose and cadence on the selected weekday", () => {
  for (const [source, totalUnits] of [
    ["Take 1 tablet daily. Do not take 1 tablet on Mondays.", 6],
    ["Take 1 tablet daily. Do not take 1 tablet daily on Mondays.", 6],
    ["Take 1 tablet daily. Do not crush or take 1 tablet daily on Mondays.", 6],
    ["Take 1 tablet twice daily. Do not take 1 tablet twice daily on Mondays.", 12],
    ["Take 1 tablet twice daily. Do not crush or take 1 tablet twice daily on Mondays.", 12],
    ["Take 1 tablet daily. Do not take 2 tablets daily on Mondays.", 7],
    ["Take 1 tablet daily. Do not crush or take 1 tablet twice daily on Mondays.", 7]
  ] as const) for (const input of views(parseSig(source))) {
    const original = structuredClone(input);
    expect(calculateTotalUnits({ dosage: input, ...query, ...week }))
      .toMatchObject({ totalUnits, unit: "tab", quantityKind: "scheduled" });
    expect(nextDueDoses(input, query)[0]).toBe(totalUnits === 7 ? daily[0] : daily[1]);
    expect(input).toEqual(original);
  }
});

it("binds the actual clock with the weekday and leaves a different dosing clock alone", () => {
  for (const input of views(parseSig("Do not take 1 tablet twice daily on Mondays at 08:00 and 20:00."))) {
    const graph = onlyWarnings(input);
    expect(graph.actions[0].args.map(argument => argument.text)).toEqual([
      "1 tablet", "twice daily", "Mondays", "08:00", "20:00"
    ]);
  }
  for (const [source, totalUnits, first] of [
    ["Take 1 tablet at 08:00 daily. Do not take 1 tablet daily on Mondays at 08:00.", 6, daily[1]],
    ["Take 1 tablet at 20:00 daily. Do not take 1 tablet daily on Mondays at 08:00.", 7, "2027-01-04T20:00:00+00:00"]
  ] as const) for (const input of views(parseSig(source))) {
    expect(calculateTotalUnits({ dosage: input, ...query, ...week })).toMatchObject({ totalUnits, unit: "tab" });
    expect(nextDueDoses(input, query)[0]).toBe(first);
  }
});

it("retains the weekday and both actual condition endpoints on the guarded warnings", () => {
  for (const source of [
    "If dizzy, do not crush or take 1 tablet daily on Mondays.",
    "Do not crush or take 1 tablet daily on Mondays if dizzy."
  ]) for (const input of views(parseSig(source))) {
    const graph = onlyWarnings(input);
    expect(graph.relations).toMatchObject([{ kind: "if", toActionIndex: 0 }, { kind: "if", toActionIndex: 1 }]);
    for (const action of graph.actions) {
      expect(action.polarity).toBe("negate");
      expect(action.args.some(arg => arg.role === "time" && arg.text === "Mondays")).toBe(true);
    }
  }
});

it("matches the measured member of a shared weekday prohibition to its dose and cadence", () => {
  const twice = "Take 1 tablet twice daily.";
  const warning = "No alcohol or taking 1 tablet twice daily on Mondays.";
  for (const [source, units, first] of [
    ["Take 1 tablet daily. No alcohol or taking 1 tablet daily on Mondays.", 6, daily[1]],
    [twice + " " + warning, 12, daily[1]],
    [warning + " " + twice, 12, daily[1]],
    [twice + " No alcohol or taking 1 tablet daily on Mondays.", 14, daily[0]],
    ["Take 1 tablet daily. No alcohol or taking 2 tablets daily on Mondays.", 7, daily[0]]
  ] as const) for (const input of views(parseSig(source))) {
    expect(calculateTotalUnits({ ...query, ...week, dosage: input }))
      .toMatchObject({ totalUnits: units, unit: "tab", quantityKind: "scheduled" });
    const due = nextDueDoses(input, query);
    expect(due[0]).toBe(first);
    if (units === 12 || units === 14) expect(due[1]).toBe(first.replace("08:00", "20:00"));
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("do not take");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toContain("ห้ามรับประทาน");
  }
});

it("keeps joined weekdays on the shared prohibition beside a separate daily dose", () => {
  const dailyDose = "รับประทาน 1 เม็ด วันละครั้ง ห้ามดื่มสุราหรือรับประทาน 1 เม็ด วันละครั้ง ";
  for (const [source, days, units, first] of [
    [dailyDose + "ทุกวันจันทร์", "ทุกวันจันทร์", 6, daily[1]],
    ["รับประทาน 1 เม็ด วันละ 2 ครั้ง ห้ามดื่มสุราหรือรับประทาน 1 เม็ด วันละ 2 ครั้ง ทุกวันจันทร์", "ทุกวันจันทร์", 12, daily[1]],
    [dailyDose + "ทุกวันจันทร์และวันพุธ", "ทุกวันจันทร์และวันพุธ", 5, daily[1]],
    [dailyDose + "ทุกวันจันทร์หรือวันพุธ", "ทุกวันจันทร์หรือวันพุธ", 7, daily[0]],
    ["Take 1 tablet daily no alcohol or taking 1 tablet daily on Mondays or Wednesdays.", "on Mondays or Wednesdays", 7, daily[0]]
  ] as const) for (const input of views(parseSig(source))) {
    expect(calculateTotalUnits({ ...query, ...week, dosage: input }))
      .toMatchObject({ totalUnits: units, unit: "tab", quantityKind: "scheduled" });
    const due = nextDueDoses(input, query);
    expect(due[0]).toBe(first);
    if (units === 12) expect(due[1]).toBe(first.replace("08:00", "20:00"));
    const actions = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!.actions;
    const warning = actions[actions.length - 1];
    expect(warning).toMatchObject({ predicate: { lemma: "take" }, polarity: "negate" });
    expect(warning.args[warning.args.length - 1]).toMatchObject({ role: "time", text: days });
  }
  const opaque = "No Zorbix or taking 1 tablet daily on Mondays or Wednesdays.";
  for (const input of views(parseSig(opaque))) {
    expect(nextDueDoses(input, query)).toEqual([]);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain(opaque);
  }
});

it("keeps coordinated clocks inside a prohibition without creating an alternative tablet dose", () => {
  const lead = "Take 1 tablet daily. No alcohol or taking 1 tablet daily ";
  for (const [source, point, call] of [
    [lead + "at 8 am or 8 pm.", "at 8 am or 8 pm"],
    [lead + "before 8 am or 8 pm.", "before 8 am or 8 pm"],
    [lead + "at 8 am or 8 pm. Call your doctor.", "at 8 am or 8 pm", true],
    [lead + "at 8 am or 8 pm. Do not call the clinic.", "at 8 am or 8 pm", false],
    ["รับประทาน 1 เม็ด วันละครั้ง ห้ามดื่มสุราหรือรับประทาน 1 เม็ด วันละครั้ง เวลา 08:00 หรือ 20:00", "เวลา 08:00 หรือ 20:00"]
  ] as const) for (const input of views(parseSig(source))) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].choice).toBeUndefined();
    const actions = members[0].syntax!.instructionGraph!.actions;
    expect(actions[1]).toMatchObject({ predicate: { lemma: "take" }, polarity: "negate" });
    expect(actions[1].args).toContainEqual(expect.objectContaining({ role: "time", text: point }));
    if (call !== undefined) {
      expect(actions[2].predicate.lemma).toBe("call");
      expect(actions[2].polarity === "negate").toBe(!call);
    }
    expect(nextDueDoses(input, query)).toEqual(daily);
    expect(calculateTotalUnits({ ...query, ...week, dosage: input }))
      .toMatchObject({ totalUnits: 7, unit: "tab", quantityKind: "scheduled" });
  }
});

it("excludes Monday only for a definite matching prohibited clock", () => {
  for (const [clock, restriction, count] of [
    ["12:00", "at 8 am on Mondays", 7],
    ["08:00", "at 8 am on Mondays", 6],
    ["20:00", "at 8 am on Mondays", 7],
    ["12:00", "at 8 am or 8 pm on Mondays", 7],
    ["08:00", "on Mondays at 8 am or 8 pm", 7]
  ] as const) {
    const source = "Take 1 tablet at " + clock + " daily. No alcohol or taking 1 tablet daily " + restriction + ".";
    for (const input of views(parseSig(source))) {
      expect(nextDueDoses(input, query)[0]).toBe(daily[count === 6 ? 1 : 0].replace("08:00", clock));
      expect(calculateTotalUnits({ ...query, ...week, dosage: input }))
        .toMatchObject({ totalUnits: count, unit: "tab", quantityKind: "scheduled" });
    }
  }
});

it("keeps a meal with the prohibited clock alternatives and the standing dose at its own event", () => {
  const warning = "No alcohol or taking 1 tablet daily at 8 am or 8 pm ";
  const after = warning + "before breakfast.";
  const clock = { ...query, eventClock: { CM: "08:00", CV: "18:00", HS: "22:00" } };
  for (const [source, anchor, event, time] of [
    ["Take 1 tablet daily. " + warning + "before meals.", undefined, "C", "08:00"],
    ["Take 1 tablet after dinner daily. " + after, "PCV", "CM", "18:00"],
    ["Take 1 tablet at bedtime daily. " + after, "HS", "CM", "22:00"],
    ["Take 1 tablet daily. " + warning + "before breakfast on Monday.", undefined, "CM", "08:00"],
    ["รับประทาน 1 เม็ด วันละครั้ง ห้ามดื่มสุราหรือรับประทาน 1 เม็ด วันละครั้ง เวลา 08:00 หรือ 20:00 ก่อนอาหารเช้า", undefined, "CM", "08:00"]
  ] as const) for (const input of views(parseSig(source))) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].choice).toBeUndefined();
    expect(members[0].schedule?.recurrence?.anchors).toEqual(anchor ? [anchor] : undefined);
    const target = members[0].syntax!.instructionGraph!.actions[1];
    expect(target).toMatchObject({ predicate: { lemma: "take" }, polarity: "negate" });
    expect(target.args).toContainEqual(expect.objectContaining({ role: "time", relation: "before", normalized: event }));
    expect(nextDueDoses(input, clock)).toEqual(daily.map(d => d.replace("08:00", time)));
    expect(calculateTotalUnits({ ...clock, ...week, dosage: input }))
      .toMatchObject({ totalUnits: 7, unit: "tab", quantityKind: "scheduled" });
  }
  for (const input of views(parseSig(after))) {
    expect(onlyWarnings(input).actions[1]).toMatchObject({ predicate: { lemma: "take" }, polarity: "negate" });
  }
});

it("keeps the course on the signed clock choice and preserves the open standing dose", () => {
  const lead = "Take 1 tablet daily. No alcohol or taking 1 tablet daily at 8 am or 8 pm";
  for (const suffix of [" for 7 days.", " before breakfast for 7 days."]) {
    for (const input of views(parseSig(lead + suffix))) {
      const [member] = importCanonicalCourse(input).stages[0].administrations;
      expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
      const actions = member.syntax!.instructionGraph!.actions;
      expect(actions.map(action => action.predicate.lemma)).toEqual(["drink", "take"]);
      for (const action of actions) {
        expect(action.polarity).toBe("negate");
        expect(action.args).toContainEqual(expect.objectContaining({
          role: "duration", relation: "for", quantity: { value: 7, unit: "d" }
        }));
      }
      expect(actions[1].args).toContainEqual(expect.objectContaining({ role: "time", text: "at 8 am or 8 pm" }));
      const beyond = { ...query, from: "2027-01-12T00:00:00Z" };
      expect(nextDueDoses(input, beyond)[0]).toBe("2027-01-12T08:00:00+00:00");
      expect(calculateTotalUnits({ ...query, ...week, durationValue: 14, dosage: input }))
        .toMatchObject({ totalUnits: 14, unit: "tab", quantityKind: "scheduled" });
    }
  }
});

it("keeps a closed signed Clock warning on its original measured order across a later delimiter or Then", () => {
  const source = "Take 1 tablet daily. No alcohol or taking 1 tablet daily at 8 am or 8 pm";
  for (const [course, duration] of [["", false], [" for 7 days", true]] as const) {
    for (const [next, stages] of [[". Take 2 tablets at bedtime.", 1], [" then take 2 tablets at bedtime.", 2]] as const) {
      for (const wire of views(parseSig(source + course + next))) {
        const input = JSON.parse(JSON.stringify(wire));
        const model = importCanonicalCourse(input), members = model.stages.flatMap(stage => stage.administrations);
        const [earlier, later] = members;
        expect(model.stages).toHaveLength(stages);
        expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
        expect(earlier.schedule?.recurrence?.courseLength).toBeUndefined();
        const actions = earlier.syntax!.instructionGraph!.actions;
        expect(actions.map(action => [action.predicate.lemma, action.polarity]))
          .toEqual([["drink", "negate"], ["take", "negate"]]);
        expect(actions[1].args.find(arg => arg.text === "at 8 am or 8 pm")?.role).toBe("time");
        expect(actions.every(action => action.args.some(arg => arg.role === "duration") === duration)).toBe(true);
        expect(later.syntax?.instructionGraph?.actions.some(action => action.polarity === "negate")).not.toBe(true);
        const selected = { ...query, from: "2027-01-12T00:00:00Z", eventClock: { HS: "22:00" } };
        expect(nextDueDoses(input, selected)).toEqual(stages === 1
          ? ["2027-01-12T08:00:00+00:00", "2027-01-12T22:00:00+00:00"]
          : ["2027-01-12T08:00:00+00:00", "2027-01-13T08:00:00+00:00"]);
        expect(calculateTotalUnits({ ...selected, ...week, durationValue: 14, dosage: input }))
          .toMatchObject({ totalUnits: stages === 1 ? 42 : 14, unit: "tab", quantityKind: "scheduled" });
      }
    }
  }
});

it("keeps the full clock window on the measured prohibition after its own cadence", () => {
  const warning = "No alcohol or taking 1 tablet daily between 8 am and 8 pm.";
  for (const [source, window, prior] of [
    ["Take 1 tablet daily. " + warning, "between 8 am and 8 pm", undefined],
    ["Take 1 tablet between 06:30 and 07:45 daily. " + warning, "between 8 am and 8 pm", "06:30:00"],
    ["รับประทาน 1 เม็ด วันละครั้ง ห้ามดื่มสุราหรือรับประทาน 1 เม็ด วันละครั้ง ระหว่าง 08:00 และ 20:00", "ระหว่าง 08:00 และ 20:00", undefined]
  ] as const) for (const input of views(parseSig(source))) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].schedule?.recurrence?.clockWindow?.start).toBe(prior);
    const actions = members[0].syntax!.instructionGraph!.actions;
    expect(actions.map(action => action.polarity)).toEqual(["negate", "negate"]);
    expect(actions[1].args).toContainEqual(expect.objectContaining({ role: "time", text: window }));
    if (prior) {
      expect(nextDueDoses(input, query)).toEqual(daily.map(d => d.replace("08:00", "06:30")));
      expect(calculateTotalUnits({ ...query, ...week, dosage: input })).toMatchObject({ totalUnits: 7, unit: "tab" });
    }
  }
  for (const input of views(parseSig(warning))) {
    expect(onlyWarnings(input).actions[1].args)
      .toContainEqual(expect.objectContaining({ role: "time", text: "between 8 am and 8 pm" }));
  }
});

it("applies a weekday prohibition to precisely the stated clocks inside its interval", () => {
  const lead = "Take 1 tablet at 8 am and 9 pm daily. No alcohol or taking 1 tablet daily ";
  for (const suffix of ["between 8 am and 8 pm on Mondays.", "on Mondays between 8 am and 8 pm."]) {
    for (const input of views(parseSig(lead + suffix))) {
      expect(nextDueDoses(input, query)).toEqual(["2027-01-04T21:00:00+00:00", daily[1]]);
      expect(calculateTotalUnits({ ...query, ...week, dosage: input }))
        .toMatchObject({ totalUnits: 13, unit: "tab", quantityKind: "scheduled" });
    }
  }
});

it("retains the same measured conflict at either inclusive interval endpoint", () => {
  for (const time of ["8 am", "8 pm"]) {
    const source = "Take 1 tablet at " + time + " daily. No alcohol or taking 1 tablet daily between 8 am and 8 pm.";
    for (const input of views(parseSig(source))) {
      const error = expect.objectContaining({ code: "condition-allocation-unresolved" });
      expect(() => nextDueDoses(input, query)).toThrow(error);
      expect(() => calculateTotalUnits({ ...query, ...week, dosage: input })).toThrow(error);
    }
  }
});

it("checks the complete prohibition against the clinic clock only when it falls inside", () => {
  for (const warning of [
    "Do not take 1 tablet between 8:15 am and 8:45 am.",
    "No alcohol or taking 1 tablet daily between 8:15 am and 8:45 am."
  ]) for (const input of views(parseSig("Take 1 tablet daily. " + warning))) {
    const [row] = importCanonicalCourse(input).stages[0].administrations;
    expect(row.conditionTarget?.clockWindow).toEqual({ start: "08:15:00", end: "08:45:00", endInclusive: true });
    expect(row.schedule?.recurrence?.clockWindow).toBeUndefined();
    for (const clock of ["08:15", "08:30", "08:45"]) {
      const options = { ...timing, frequencyDefaults: { byFrequency: { "freq:1/d": [clock] } } };
      const error = expect.objectContaining({ code: "condition-allocation-unresolved" });
      expect(() => nextDueDoses(input, options)).toThrow(error);
      expect(() => calculateTotalUnits({ ...options, ...week, dosage: input })).toThrow(error);
    }
    expect(nextDueDoses(input, query)).toEqual(daily);
    expect(calculateTotalUnits({ ...query, ...week, dosage: input }).totalUnits).toBe(7);
  }
});

it("uses the clinic positions on a weekday without excluding another position", () => {
  const source = "Take 1 tablet twice daily. Do not take 1 tablet between 8 am and 8 pm on Mondays.";
  const clinic = { ...timing, frequencyDefaults: { byCode: { BID: ["08:00", "21:00"] } } };
  for (const input of views(parseSig(source))) {
    expect(nextDueDoses(input, clinic)).toEqual(["2027-01-04T21:00:00+00:00", daily[1]]);
    expect(calculateTotalUnits({ ...clinic, ...week, dosage: input }).totalUnits).toBe(13);
  }
});

it("requests the measured guard only for occurrences inside the signed window", () => {
  const source = "Take 1 tablet daily. No alcohol or taking 1 tablet daily between 8 am and 8 pm if dizzy.";
  for (const input of views(parseSig(source))) {
    const check = { ...query, ...week, dosage: input };
    const error = expect.objectContaining({ code: "condition-allocation-unresolved" });
    expect(() => nextDueDoses(input, query)).toThrow(error);
    expect(() => calculateTotalUnits(check)).toThrow(error);
    const days: string[] = [];
    const active = (_condition: unknown, at: string) => {
      days.push(at);
      return at !== daily[0];
    };
    expect(calculateTotalUnits({ ...check, evaluateCondition: active }).totalUnits).toBe(6);
    expect(days).toHaveLength(7);
    expect(days[0]).toBe(daily[0]);
    expect(nextDueDoses(input, { ...query, evaluateCondition: () => true })).toEqual(daily);
    const outside = { ...timing, frequencyDefaults: { byFrequency: { "freq:1/d": ["07:00"] } },
      evaluateCondition: () => { throw new Error("unrelated occurrence"); } };
    expect(nextDueDoses(input, outside)).toEqual(daily.map(d => d.replace("08:00", "07:00")));
  }
});

it("retains the measured weekday and full interval through a separate follow-up instruction", () => {
  for (const warning of [
    "Do not take 1 tablet on Mondays between 8 am and 8 pm.",
    "Do not take 1 tablet daily between 8 am and 8 pm on Mondays."
  ]) for (const tail of [" Call the clinic if dizzy.", " Wash your hands."]) {
    for (const input of views(parseSig("Take 1 tablet daily. " + warning + tail))) {
      const [row] = importCanonicalCourse(input).stages[0].administrations;
      expect(row.conditionTarget).toMatchObject({
        dose: { value: 1, unit: "tab" }, excludedWeekdays: ["mon"],
        clockWindow: { start: "08:00:00", end: "20:00:00", endInclusive: true }
      });
      expect(row.conditionTarget?.condition).toBeUndefined();
      expect(row.schedule?.recurrence?.clockWindow).toBeUndefined();
      expect(nextDueDoses(input, query)).toEqual([daily[1], "2027-01-06T08:00:00+00:00"]);
      expect(calculateTotalUnits({ ...query, ...week, dosage: input }).totalUnits).toBe(6);
    }
  }
});

it("keeps each measured weekday paired with its own complete interval", () => {
  const monday = "Do not take 1 tablet on Mondays between 8 am and 10 am.";
  const tuesday = "Do not take 1 tablet between 6 pm and 8 pm on Tuesdays.";
  for (const warnings of [[monday, tuesday], [tuesday, monday]]) {
    for (const input of views(parseSig("Take 1 tablet twice daily. " + warnings.join(" ")))) {
      const [row] = importCanonicalCourse(input).stages[0].administrations;
      expect(row.conditionTarget?.members).toEqual((warnings[0] === monday ? ["mon", "tue"] : ["tue", "mon"]).map(day =>
        expect.objectContaining({
          dose: { value: 1, unit: "tab" }, excludedWeekdays: [day],
          clockWindow: day === "mon"
            ? { start: "08:00:00", end: "10:00:00", endInclusive: true }
            : { start: "18:00:00", end: "20:00:00", endInclusive: true }
        })));
      expect(row.schedule?.recurrence?.frequency).toBe(2);
      expect(row.schedule?.recurrence?.clockWindow).toBeUndefined();
      expect(nextDueDoses(input, query)).toEqual(["2027-01-04T20:00:00+00:00", daily[1]]);
      expect(calculateTotalUnits({ ...query, ...week, dosage: input }).totalUnits).toBe(12);
    }
  }
});

it("keeps a bare weekday before the measured warning's framed clock window in both languages", () => {
  const english = "Take 1 tablet twice daily. Do not take 1 tablet ";
  const thai = "รับประทาน 1 เม็ด วันละ 2 ครั้ง. ห้ามรับประทาน 1 เม็ด ";
  for (const [source, locale, amount, weekday, range] of [
    [english + "Mondays between 8 am and 10 am.", "en", "1 tablet", "Mondays", "between 8 am and 10 am"],
    [english + "every Monday between 8 am and 10 am.", "en", "1 tablet", "every Monday", "between 8 am and 10 am"],
    [english + "on Mondays between 8 am and 10 am.", "en", "1 tablet", "Mondays", "between 8 am and 10 am"],
    [thai + "วันจันทร์ ระหว่าง 08:00 และ 10:00", "th", "1 เม็ด", "วันจันทร์", "ระหว่าง 08:00 และ 10:00"],
    [thai + "ทุกวันจันทร์ ระหว่าง 08:00 และ 10:00", "th", "1 เม็ด", "ทุกวันจันทร์", "ระหว่าง 08:00 และ 10:00"],
    [thai + "เวลาวันจันทร์ ระหว่าง 08:00 และ 10:00", "th", "1 เม็ด", "วันจันทร์", "ระหว่าง 08:00 และ 10:00"],
    [thai + "ระหว่าง 08:00 และ 10:00 ทุกวันจันทร์", "th", "1 เม็ด", "ทุกวันจันทร์", "ระหว่าง 08:00 และ 10:00"]
  ] as const) {
    const parsed = parseSig(source, { locale });
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const input of views(parsed).map(view => JSON.parse(JSON.stringify(view)) as Input)) {
      const [row] = importCanonicalCourse(input).stages[0].administrations;
      expect(row.conditionTarget).toMatchObject({
        dose: { value: 1, unit: "tab" }, excludedWeekdays: ["mon"],
        clockWindow: { start: "08:00:00", end: "10:00:00", endInclusive: true }
      });
      expect(row.schedule?.recurrence?.frequency).toBe(2);
      expect(row.schedule?.recurrence?.clockWindow).toBeUndefined();
      expect(row.syntax?.instructionGraph?.actions).toMatchObject([{
        polarity: "negate", args: [
          { role: "amount", text: amount, quantity: { value: 1, unit: "tab" } },
          { role: "time", relation: "on", text: weekday, normalized: "mon" },
          { role: "time", text: range, normalized: "08:00–10:00" }
        ]
      }]);
      expect(nextDueDoses(input, query)).toEqual(["2027-01-04T20:00:00+00:00", daily[1]]);
      expect(calculateTotalUnits({ ...query, ...week, dosage: input }).totalUnits).toBe(13);
    }
  }
});

it("binds the explicit In governor to its own weekday window in either order", () => {
  const start = "รับประทาน 1 เม็ด วันละ 2 ครั้ง. ";
  const warning = "ห้ามรับประทาน 1 เม็ด ";
  const monday = { days: ["mon"], start: "08:00:00", end: "10:00:00",
    text: warning + "ในวันจันทร์ ระหว่าง 08:00 และ 10:00." };
  const tuesday = { days: ["tue"], start: "18:00:00", end: "20:00:00",
    text: warning + "ระหว่าง 18:00 และ 20:00 ในวันอังคาร." };
  const both = { days: ["mon", "wed"], start: "08:00:00", end: "10:00:00",
    text: warning + "ระหว่าง 08:00 และ 10:00 ในวันจันทร์และวันพุธ." };
  for (const [restrictions, total] of [
    [[monday], 13], [[tuesday], 13], [[monday, tuesday], 12],
    [[tuesday, monday], 12], [[both], 12]
  ] as const) {
    const parsed = parseSig(start + restrictions.map(r => r.text).join(" "), { locale: "th" });
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const input of views(parsed).map(view => JSON.parse(JSON.stringify(view)) as Input)) {
      const [row] = importCanonicalCourse(input).stages[0].administrations;
      const target = row.conditionTarget!;
      const members = target?.members ?? [target];
      expect(members).toEqual(restrictions.map(r => expect.objectContaining({
        excludedWeekdays: r.days, dose: { value: 1, unit: "tab" },
        clockWindow: { start: r.start, end: r.end, endInclusive: true }
      })));
      expect(row.schedule?.recurrence?.frequency).toBe(2);
      expect(row.schedule?.recurrence?.clockWindow).toBeUndefined();
      expect(row.syntax?.instructionGraph?.actions).toHaveLength(restrictions.length);
      for (const action of row.syntax!.instructionGraph!.actions) {
        expect(action.polarity).toBe("negate");
        expect(action.args).toEqual(expect.arrayContaining([
          expect.objectContaining({ role: "time", relation: "in" })
        ]));
      }
      expect(calculateTotalUnits({ ...query, ...week, dosage: input }).totalUnits).toBe(total);
      expect(nextDueDoses(input, query)).toEqual(restrictions[0] === tuesday && restrictions.length === 1
        ? [daily[0], "2027-01-04T20:00:00+00:00"] : ["2027-01-04T20:00:00+00:00", daily[1]]);
    }
  }
  // A different amount, a day alternative, and an elapsed In do not select the standing dose.
  for (const tail of [
    monday.text.replace("1 เม็ด", "2 เม็ด"),
    warning + "ระหว่าง 08:00 และ 10:00 ในวันจันทร์หรือวันพุธ.",
    warning + "ใน 6 ชั่วโมง"
  ]) for (const input of views(parseSig(start + tail, { locale: "th" })).map(view => JSON.parse(JSON.stringify(view)) as Input)) {
    expect(importCanonicalCourse(input).stages[0].administrations[0].conditionTarget?.excludedWeekdays).toBeUndefined();
    expect(calculateTotalUnits({ ...query, ...week, dosage: input }).totalUnits).toBe(14);
  }
});

it("continues through each independently selected weekday window regardless of warning order", () => {
  const restrictions = [
    { day: "mon", start: "08:00:00", end: "10:00:00", text: "Do not take 1 tablet on Mondays between 8 am and 10 am." },
    { day: "tue", start: "18:00:00", end: "20:00:00", text: "Do not take 1 tablet between 6 pm and 8 pm on Tuesdays." },
    { day: "wed", start: "08:00:00", end: "10:00:00", text: "Do not take 1 tablet on Wednesdays between 8 am and 10 am." },
    { day: "thu", start: "18:00:00", end: "20:00:00", text: "Do not take 1 tablet between 6 pm and 8 pm on Thursdays." }
  ];
  for (const ordering of [restrictions, [...restrictions].reverse()]) {
    const p = parseSig("Take 1 tablet twice daily. " + ordering.map(r => r.text).join(" "));
    expect(p.meta.leftoverText).toBeUndefined();
    for (const input of views(p).map(input => JSON.parse(JSON.stringify(input)) as Input)) {
      const [row] = importCanonicalCourse(input).stages[0].administrations;
      expect(row.conditionTarget?.members).toEqual(ordering.map(({ day, start, end }) =>
        expect.objectContaining({
          dose: { value: 1, unit: "tab" }, excludedWeekdays: [day],
          clockWindow: { start, end, endInclusive: true }
        })));
      expect(row.schedule?.recurrence?.frequency).toBe(2);
      expect(row.schedule?.recurrence?.clockWindow).toBeUndefined();
      expect(nextDueDoses(input, query)).toEqual(["2027-01-04T20:00:00+00:00", daily[1]]);
      expect(calculateTotalUnits({ ...query, ...week, dosage: input }).totalUnits).toBe(10);
    }
  }
});

it("requests the signed condition only inside both its selected weekday and interval", () => {
  const source = "Take 1 tablet daily. No alcohol or taking 1 tablet daily between 8 am and 8 pm on Mondays if dizzy.";
  for (const input of views(parseSig(source))) {
    const days: string[] = [];
    const check = { ...query, ...week, dosage: input };
    const error = expect.objectContaining({ code: "condition-allocation-unresolved" });
    expect(() => nextDueDoses(input, query)).toThrow(error);
    expect(() => calculateTotalUnits(check)).toThrow(error);
    const active = (_condition: unknown, at: string) => {
      days.push(at);
      return false;
    };
    expect(calculateTotalUnits({ ...check, evaluateCondition: active }).totalUnits).toBe(6);
    expect(days).toEqual([daily[0]]);
    expect(nextDueDoses(input, { ...query, evaluateCondition: () => true })).toEqual(daily);
    const outside = { ...timing, frequencyDefaults: { byFrequency: { "freq:1/d": ["07:00"] } },
      evaluateCondition: () => { throw new Error("unrelated occurrence"); } };
    expect(calculateTotalUnits({ ...outside, ...week, dosage: input }).totalUnits).toBe(7);
  }
});

it("keeps guarded driving times off a separate daily medication", () => {
  const warning = "No alcohol or driving daily between 8 am and 8 pm on Mondays if dizzy.";
  for (const input of views(parseSig("Take 1 tablet daily. " + warning))) {
    const [row] = importCanonicalCourse(input).stages[0].administrations;
    expect(row.conditionTarget).toBeUndefined();
    expect(row.schedule?.recurrence?.dayOfWeek).toBeUndefined();
    expect(row.schedule?.recurrence?.clockWindow).toBeUndefined();
    const check = { ...query, evaluateCondition: () => { throw new Error("unrelated medication"); } };
    expect(nextDueDoses(input, check)).toEqual(daily);
    expect(calculateTotalUnits({ ...check, dosage: input, ...week }).totalUnits).toBe(7);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("if dizzy");
  }
  for (const input of views(parseSig(warning))) {
    const actions = onlyWarnings(input).actions;
    expect(actions).toHaveLength(2);
    expect(actions[1]).toMatchObject({ predicate: { lemma: "drive" }, polarity: "negate", args: [
      { role: "time", coding: { code: "QD" } },
      { role: "time", text: "between 8 am and 8 pm" },
      { role: "time", relation: "on", text: "Mondays" }
    ] });
  }
});

it("preserves a measured temporal relation on the shared Activity warning", () => {
  const source = "Take 1 tablet daily. No alcohol or driving daily 15 minutes after 8 am on Mondays if dizzy.";
  for (const input of views(parseSig(source))) {
    const [row] = importCanonicalCourse(input).stages[0].administrations;
    const actions = row.syntax!.instructionGraph!.actions;
    expect(actions).toHaveLength(2);
    for (const action of actions) {
      expect(action).toMatchObject({ polarity: "negate" });
      expect(action.args).toContainEqual(expect.objectContaining({
        role: "time", relation: "after", normalized: "08:00:00", quantity: { value: 15, unit: "min" }
      }));
    }
    expect(nextDueDoses(input, query)).toEqual(daily);
    expect(calculateTotalUnits({ ...query, dosage: input, ...week }).totalUnits).toBe(7);
  }
});

it("keeps a preceding administration window when the driving restriction follows it", () => {
  const source = "Take 1 tablet between 8 am and 8 pm on Mondays. No driving if dizzy.";
  for (const input of views(parseSig(source))) {
    const [row] = importCanonicalCourse(input).stages[0].administrations;
    expect(row.schedule?.recurrence).toMatchObject({
      dayOfWeek: ["mon"], clockWindow: { start: "08:00:00", end: "20:00:00", endInclusive: true }
    });
    expect(nextDueDoses(input, query)).toEqual([daily[0], "2027-01-11T08:00:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage: input, ...week }).totalUnits).toBe(1);
  }
});

it("applies a measured conditional prohibition only to the Monday doses strictly after its limit", () => {
  const source = "Take 1 tablet daily. No alcohol or taking 1 tablet daily after 8 am on Mondays if dizzy.";
  for (const input of views(parseSig(source))) {
    const [row] = importCanonicalCourse(input).stages[0].administrations;
    expect(row.conditionTarget).toMatchObject({
      dose: { value: 1, unit: "tab" }, excludedWeekdays: ["mon"],
      clockLimit: { relation: "after", time: "08:00:00" }, condition: { kind: "not" }
    });
    expect(row.schedule?.recurrence?.dayOfWeek).toBeUndefined();
    for (const [clock, inside] of [["07:59", false], ["08:00", false], ["08:01", true]] as const) {
      const times = { ...timing, frequencyDefaults: { byFrequency: { "freq:1/d": [clock] } } };
      const guarded = { ...times, evaluateCondition: () => {
        if (!inside) throw new Error("unrelated dose");
        return false;
      } };
      expect(nextDueDoses(input, guarded)[0]).toBe("2027-01-0" + (inside ? 5 : 4) + "T" + clock + ":00+00:00");
      expect(calculateTotalUnits({ ...guarded, dosage: input, ...week }).totalUnits).toBe(inside ? 6 : 7);
      if (inside) {
        expect(() => nextDueDoses(input, times)).toThrow(expect.objectContaining({
          code: "condition-allocation-unresolved"
        }));
        expect(calculateTotalUnits({ ...times, dosage: input, ...week, evaluateCondition: () => true }).totalUnits)
          .toBe(7);
      }
    }
  }
});

it("matches the exact offset of a negative measured action and keeps both adjacent slots available", () => {
  const source = "Take 1 tablet daily. Do not take 1 tablet daily 15 minutes before 08:00 on Mondays if dizzy.";
  for (const input of views(parseSig(source))) {
    const [row] = importCanonicalCourse(input).stages[0].administrations;
    expect(row.conditionTarget?.clockLimit).toMatchObject({
      relation: "before", time: "08:00:00", quantity: { value: 15, unit: "min" }
    });
    for (const clock of ["07:44", "07:45", "07:46"]) {
      const check = { ...timing, frequencyDefaults: { byFrequency: { "freq:1/d": [clock] } },
        evaluateCondition: () => false };
      expect(nextDueDoses(input, check)[0]).toBe("2027-01-0" + (clock === "07:45" ? 5 : 4) + "T" + clock + ":00+00:00");
      expect(calculateTotalUnits({ ...check, dosage: input, ...week }).totalUnits).toBe(clock === "07:45" ? 6 : 7);
    }
  }
});

it("preserves a strict midnight boundary without creating a clock on the daily dose", () => {
  for (const relation of ["before", "after"]) {
    const source = "Take 1 tablet daily. Do not take 1 tablet daily " + relation + " 00:00 on Mondays if dizzy.";
    for (const input of views(parseSig(source))) {
      const [row] = importCanonicalCourse(input).stages[0].administrations;
      expect(row.schedule?.recurrence?.clocks).toBeUndefined();
      expect(row.conditionTarget?.clockLimit).toMatchObject({ relation, time: "00:00:00" });
      for (const clock of ["00:00", "00:01", "23:59"]) {
        const check = { ...timing, frequencyDefaults: { byFrequency: { "freq:1/d": [clock] } },
          evaluateCondition: () => false };
        expect(calculateTotalUnits({ ...check, dosage: input, ...week }).totalUnits)
          .toBe(relation === "after" && clock !== "00:00" ? 6 : 7);
      }
    }
  }
});

it("keeps a different prohibition dose or cadence out of the selected daily dose", () => {
  for (const amount of ["2 tablets daily", "1 tablet twice daily"]) {
    const source = "Take 1 tablet daily. No alcohol or taking " + amount + " after 8 am on Mondays if dizzy.";
    for (const input of views(parseSig(source))) {
      const check = { ...timing,
        frequencyDefaults: { byFrequency: { "freq:1/d": ["09:00"] } },
        evaluateCondition: () => { throw new Error("different recipient"); } };
      expect(nextDueDoses(input, check)[0]).toBe("2027-01-04T09:00:00+00:00");
      expect(calculateTotalUnits({ dosage: input, ...check, ...week }).totalUnits).toBe(7);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("if dizzy");
    }
  }
});

it("retains the measure and cadence on a standalone negative occurrence", () => {
  for (const input of views(parseSig("No alcohol or taking 1 tablet daily 15 minutes after 8 am."))) {
    const { actions } = onlyWarnings(input);
    expect(actions).toHaveLength(2);
    expect(actions[1]).toMatchObject({
      polarity: "negate", args: [
        { role: "amount", quantity: { value: 1, unit: "tab" } },
        { role: "time", coding: { code: "QD" } },
        { role: "time", relation: "after", normalized: "08:00:00", quantity: { value: 15, unit: "min" } }
      ]
    });
  }
});

it("tests the exact Monday prohibition against the clinic clock without changing the daily schedule", () => {
  for (const warning of [
    "Do not take 1 tablet daily at 8 am on Mondays.",
    "No alcohol or taking 1 tablet daily on Mondays at 8 am."
  ]) for (const input of views(parseSig("Take 1 tablet daily. " + warning))) {
    const [row] = importCanonicalCourse(input).stages[0].administrations;
    expect(row.conditionTarget).toMatchObject({
      timeOfDay: ["08:00:00"], dose: { value: 1, unit: "tab" }, excludedWeekdays: ["mon"]
    });
    expect(row.schedule?.recurrence?.clocks).toBeUndefined();
    for (const clock of ["07:59", "08:00", "08:01"]) {
      const options = { ...timing, frequencyDefaults: { byFrequency: { "freq:1/d": [clock] } } };
      const held = clock === "08:00";
      expect(nextDueDoses(input, options)[0]).toBe("2027-01-0" + (held ? 5 : 4) + "T" + clock + ":00+00:00");
      expect(calculateTotalUnits({ dosage: input, ...options, ...week }).totalUnits).toBe(held ? 6 : 7);
    }
  }
});

it("keeps both positions of a measured daily order when the Monday morning prohibition is conditional", () => {
  const warning = " Do not take 1 tablet twice daily at 8 am on Mondays if dizzy.";
  for (const order of ["Take 1 tablet twice daily.", "Take 1 tablet at 8 am and 8 pm daily."])
    for (const input of views(parseSig(order + warning))) {
      const called: string[] = [];
      const guarded = { ...query, evaluateCondition: (_: unknown, at: string) => {
        called.push(at);
        return false;
      } };
      expect(nextDueDoses(input, guarded)).toEqual(["2027-01-04T20:00:00+00:00", daily[1]]);
      expect(calculateTotalUnits({ dosage: input, ...guarded, ...week }).totalUnits).toBe(13);
      expect(new Set(called)).toEqual(new Set([daily[0]]));
      expect(calculateTotalUnits({ dosage: input, ...query, ...week, evaluateCondition: () => true }).totalUnits)
        .toBe(14);
      expect(() => nextDueDoses(input, query)).toThrow(expect.objectContaining({
        code: "condition-allocation-unresolved"
      }));
    }
});

it("compares the signed amount and frequency before consulting a clock condition", () => {
  for (const measured of ["2 tablets daily", "1 tablet twice daily"]) {
    const source = "Take 1 tablet daily. Do not take " + measured + " at 8 am on Mondays if dizzy.";
    for (const input of views(parseSig(source))) {
      const check = { ...query, evaluateCondition: () => { throw new Error("different measured order"); } };
      expect(nextDueDoses(input, check)).toEqual(daily);
      expect(calculateTotalUnits({ dosage: input, ...check, ...week }).totalUnits).toBe(7);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("if dizzy");
    }
  }
});

it("keeps the governor of a signed Thai relative clock with a separate time particle", () => {
  const source = "รับประทาน 1 เม็ดทุกวัน ห้ามรับประทาน 1 เม็ดทุกวันหลังเวลา 08:00 น. วันจันทร์ หากเวียนศีรษะ";
  for (const input of views(parseSig(source))) {
    const [row] = importCanonicalCourse(input).stages[0].administrations;
    expect(row.conditionTarget?.clockLimit).toMatchObject({ relation: "after", time: "08:00:00" });
    const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(english).toContain("after 08:00");
    expect(english).toContain("Monday");
    expect(english).not.toMatch(/[ก-๙]/);
    for (const clock of ["08:00", "08:01"]) {
      const check = { ...timing, frequencyDefaults: { byFrequency: { "freq:1/d": [clock] } },
        evaluateCondition: () => false };
      expect(calculateTotalUnits({ dosage: input, ...check, ...week }).totalUnits).toBe(clock === "08:00" ? 7 : 6);
    }
  }
});

it("keeps the measured weekday prohibition local when a separate Call follows", () => {
  for (const [rate, total, first] of [
    ["daily", 6, daily[1]],
    ["twice daily", 13, "2027-01-04T20:00:00+00:00"]
  ] as const) {
    const source = "Take 1 tablet " + rate + ". Do not take 1 tablet " + rate + " at 8 am on Mondays. Call your doctor.";
    for (const input of views(parseSig(source))) {
      const [dose] = importCanonicalCourse(input).stages[0].administrations;
      expect(dose.schedule?.recurrence?.dayOfWeek).toBeUndefined();
      expect(dose.schedule?.recurrence?.clocks).toBeUndefined();
      expect(dose.conditionTarget).toMatchObject({ timeOfDay: ["08:00:00"], excludedWeekdays: ["mon"] });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/call your doctor/i);
      expect(nextDueDoses(input, query)[0]).toBe(first);
      expect(calculateTotalUnits({ dosage: input, ...query, ...week }).totalUnits).toBe(total);
    }
  }
});

it("keeps each prohibition clock with its own weekday across an explicit conjunction", () => {
  const prefix = "Take 1 tablet daily. Do not take 1 tablet daily at 8 am on Mondays and do not take 1 tablet daily at ";
  for (const hour of ["8", "9"]) for (const input of views(parseSig(prefix + hour + " am on Tuesdays."))) {
    const [member] = importCanonicalCourse(input).stages[0].administrations;
    expect(member.conditionTarget?.members).toMatchObject([
      { timeOfDay: ["08:00:00"], excludedWeekdays: ["mon"] },
      { timeOfDay: ["0" + hour + ":00:00"], excludedWeekdays: ["tue"] }
    ]);
    for (const clock of ["08:00", "09:00", "10:00"]) {
      const options = { ...timing, frequencyDefaults: { byFrequency: { "freq:1/d": [clock] } } };
      const total = 7 - Number(clock === "08:00") - Number(clock === "0" + hour + ":00");
      expect(calculateTotalUnits({ dosage: input, ...options, ...week }).totalUnits).toBe(total);
    }
  }
});

it("keeps the Thai clock particle and its relation on the signed instruction without a guard", () => {
  for (const [word, relation] of [["ก่อน", "before"], ["หลัง", "after"]]) {
    const source = "รับประทาน 1 เม็ดทุกวัน ห้ามรับประทาน 1 เม็ดทุกวัน" + word + "เวลา 08:00 น. วันจันทร์";
    for (const input of views(parseSig(source))) {
      const [member] = importCanonicalCourse(input).stages[0].administrations;
      expect(member.conditionTarget).toMatchObject({
        clockLimit: { relation, time: "08:00:00" }, excludedWeekdays: ["mon"]
      });
      for (const clock of ["07:59", "08:00", "08:01"]) {
        const options = { ...timing, frequencyDefaults: { byFrequency: { "freq:1/d": [clock] } } };
        const held = relation === "before" ? clock === "07:59" : clock === "08:01";
        expect(calculateTotalUnits({ dosage: input, ...options, ...week }).totalUnits).toBe(held ? 6 : 7);
      }
    }
  }
});

it("binds an intrinsic weekly selector and clock to the same signed occurrence", () => {
  for (const [word, excluded] of [["จันทร์", "mon"], ["พุธ", "wed"]]) {
    const source = "รับประทาน 1 เม็ด วันละครั้ง ห้ามรับประทาน 1 เม็ด วันละครั้ง เวลา 08:00 น. ทุกวัน" + word;
    for (const input of views(parseSig(source))) {
      const [dose] = importCanonicalCourse(input).stages[0].administrations;
      expect(dose.schedule?.recurrence?.dayOfWeek).toBeUndefined();
      expect(dose.conditionTarget).toMatchObject({ timeOfDay: ["08:00:00"], excludedWeekdays: [excluded] });
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(english).toContain(excluded === "mon" ? "Monday" : "Wednesday");
      expect(english).not.toMatch(/[ก-๙]/);
      expect(nextDueDoses(input, query)[0]).toBe(excluded === "mon" ? daily[1] : daily[0]);
      expect(calculateTotalUnits({ dosage: input, ...query, ...week }).totalUnits).toBe(6);
      const alternate = { ...timing, frequencyDefaults: { byFrequency: { "freq:1/d": ["08:01"] } } };
      expect(calculateTotalUnits({ dosage: input, ...alternate, ...week }).totalUnits).toBe(7);
    }
  }
});

it("preserves conditions on the measured recurring weekday position", () => {
  const source = "รับประทาน 1 เม็ด วันละครั้ง ห้ามรับประทาน 1 เม็ด วันละครั้ง เวลา 08:00 น. ทุกวันจันทร์ หากเวียนศีรษะ";
  for (const input of views(parseSig(source))) {
    for (const permitted of [true, false]) {
      const options = { ...query, evaluateCondition: () => permitted };
      expect(nextDueDoses(input, options)[0]).toBe(permitted ? daily[0] : daily[1]);
      expect(calculateTotalUnits({ dosage: input, ...options, ...week }).totalUnits).toBe(permitted ? 7 : 6);
    }
  }
});

it("tests the clock limit of a recurring weekday against each configured position", () => {
  const prefix = "รับประทาน 1 เม็ด วันละครั้ง ห้ามรับประทาน 1 เม็ด วันละครั้ง ";
  for (const [word, held] of [["ก่อน", "07:59"], ["หลัง", "08:01"]]) {
    for (const tail of [word + "เวลา 08:00 น. ทุกวันจันทร์", "ทุกวันจันทร์ " + word + "เวลา 08:00 น."]) {
      for (const input of views(parseSig(prefix + tail))) {
        for (const clock of ["07:59", "08:00", "08:01"]) {
          const options = { ...timing, frequencyDefaults: { byFrequency: { "freq:1/d": [clock] } } };
          expect(calculateTotalUnits({ dosage: input, ...options, ...week }).totalUnits).toBe(clock === held ? 6 : 7);
        }
      }
    }
  }
});

it("keeps a postfix finding attached across a selected clock unit in either weekday order", () => {
  const prefix = "รับประทาน 1 เม็ด วันละครั้ง ห้ามรับประทาน 1 เม็ด วันละครั้ง ";
  for (const when of [
    "ทุกวันจันทร์ เวลา 08:00 น.",
    "เวลา 08:00 น. ทุกวันจันทร์",
    "วันจันทร์ เวลา 8 น.",
    "วันจันทร์ เวลา 08:00"
  ]) {
    for (const input of views(parseSig(prefix + when + " หากเวียนศีรษะ"))) {
      const [dose] = importCanonicalCourse(input).stages[0].administrations;
      expect(dose.conditionTarget).toMatchObject({
        timeOfDay: ["08:00:00"], excludedWeekdays: ["mon"], condition: expect.anything()
      });
      for (const permitted of [true, false]) {
        const options = { ...query, evaluateCondition: () => permitted };
        expect(nextDueDoses(input, options)[0]).toBe(permitted ? daily[0] : daily[1]);
        expect(calculateTotalUnits({ dosage: input, ...options, ...week }).totalUnits).toBe(permitted ? 7 : 6);
      }
    }
  }
});

it("evaluates the signed finding at a matching relative clock with a dotted unit", () => {
  const prefix = "รับประทาน 1 เม็ด วันละครั้ง ห้ามรับประทาน 1 เม็ด วันละครั้ง ทุกวันจันทร์ ";
  for (const [word, matching] of [["ก่อน", "07:59"], ["หลัง", "08:01"]]) {
    for (const input of views(parseSig(prefix + word + "เวลา 08:00 น. หากเวียนศีรษะ"))) {
      for (const clock of ["07:59", "08:00", "08:01"]) {
        const options = { ...timing, frequencyDefaults: { byFrequency: { "freq:1/d": [clock] } } };
        for (const permitted of [true, false]) {
          const total = calculateTotalUnits({ dosage: input, ...options, ...week, evaluateCondition: () => permitted });
          expect(total.totalUnits).toBe(!permitted && matching === clock ? 6 : 7);
        }
      }
    }
  }
});

it("keeps separate stops and a following conditional Call outside the clock restriction", () => {
  const prefix = "Take 1 tablet daily. Do not take 1 tablet daily on Mondays at ";
  for (const when of ["08:00.", "08:00 น.", "8 am."]) {
    for (const input of views(parseSig(prefix + when + " If dizzy, call your doctor."))) {
      const [dose] = importCanonicalCourse(input).stages[0].administrations;
      expect(dose.conditionTarget?.condition).toBeUndefined();
      expect(nextDueDoses(input, query)[0]).toBe(daily[1]);
      expect(calculateTotalUnits({ dosage: input, ...query, ...week }).totalUnits).toBe(6);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/if dizz\w*, call your doctor/i);
    }
  }
});

it.each(["between 8 pm and 10 pm", "at 9 pm"])("keeps the later prohibition separate from the guarded Friday dose %s", time => {
  const source = `Take 1 tablet at 9 pm. Do not take 1 tablet ${time} on Friday if dizzy. ` +
    "Do not take 2 tablets if rash.";
  const parsed = parseSig(source);
  expect(parsed.fhir[0].additionalInstruction).toHaveLength(2);
  for (const input of views(parsed)) {
    const [member] = importCanonicalCourse(input).stages[0].administrations;
    const graph = member.syntax!.instructionGraph!;
    expect(graph.actions).toHaveLength(2);
    for (const [index, action] of graph.actions.entries()) {
      expect(action.polarity).toBe("negate");
      expect(action.args).toContainEqual(expect.objectContaining({
        role: "amount", quantity: { value: index + 1, unit: "tab" }
      }));
    }
    expect(member.conditionTarget).toMatchObject({
      excludedWeekdays: ["fri"], timeOfDay: ["21:00:00"], dose: { value: 1, unit: "tab" }
    });
    const label = (locale: "en" | "th") => formatSig(input, "long", { locale, realizationMode: "normalized" });
    expect(label("en").toLowerCase()).toContain("do not take 2 tablets if rash");
    expect(label("th")).toContain("ห้ามรับประทาน 2 เม็ด");
    const plan = { ...query, ...week, dosage: input };
    expect(calculateTotalUnits({ ...plan, evaluateCondition: () => true }).totalUnits).toBe(7);
    expect(calculateTotalUnits({ ...plan, evaluateCondition: () => false }).totalUnits).toBe(6);
  }
});

it("keeps an interior measured prohibition attached when a subsequent restriction differs", () => {
  const cases = [
    ["รับประทาน 1 เม็ด วันละครั้ง ห้ามรับประทาน 1 เม็ด วันละครั้ง ทุกวันจันทร์ เวลา 08:00 น. หากเวียนศีรษะ ห้ามรับประทาน 2 เม็ด", "th", "ห้ามรับประทาน 2 เม็ด"],
    ["Take 1 tablet daily. Do not take 1 tablet daily on Mondays at 8 am. If dizzy, do not take 2 tablets.", "en", "do not take 2 tablets"]
  ] as const;
  for (const [source, locale, subsequent] of cases) for (const input of views(parseSig(source))) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(1);
    const dose = members[0];
    expect(dose.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(dose.conditionTarget).toMatchObject({ timeOfDay: ["08:00:00"], excludedWeekdays: ["mon"] });
    expect(dose.syntax!.instructionGraph!.actions[0]).toMatchObject({ predicate: { lemma: "take" }, polarity: "negate" });
    expect(nextDueDoses(input, query)[0]).toBe(daily[1]);
    expect(calculateTotalUnits({ dosage: input, ...query, ...week }).totalUnits).toBe(6);
    const other = { ...timing, frequencyDefaults: { byFrequency: { "freq:1/d": ["09:00"] } } };
    expect(calculateTotalUnits({ dosage: input, ...other, ...week }).totalUnits).toBe(7);
    expect(formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase()).toContain(subsequent);
  }
});

it("never detaches an unmeasured action from an overt prohibition in a partial reading", () => {
  for (const [source, lemma] of [
    ["Do not wash hands at 08:00 น. if dizzy.", "wash"],
    ["Do not drive at 8 am. if dizzy.", "drive"]
  ]) for (const input of views(parseSig(source))) {
    const [action] = onlyWarnings(input).actions;
    expect(action).toMatchObject({ predicate: { lemma }, polarity: "negate" });
    expect(action.args).toContainEqual(expect.objectContaining({ role: "time", normalized: "08:00:00" }));
  }
});

it("preserves a separate affirmative dose following a prohibition", () => {
  for (const input of views(parseSig("Do not wash hands. Take 1 tablet daily."))) {
    const [dose] = importCanonicalCourse(input).stages[0].administrations;
    expect(dose.syntax!.instructionGraph!.actions[0].polarity).toBe("negate");
    expect(nextDueDoses(input, query)).toEqual(daily);
    expect(calculateTotalUnits({ dosage: input, ...query, ...week }).totalUnits).toBe(7);
  }
});

it("keeps direct eye anatomy distinct from the governed clock on a prohibition", () => {
  for (const [source, eye, th] of [
    ["Do not rub the left eye at 8 am.", "1290031003", "ห้ามถูตาซ้าย"],
    ["ห้ามถูตาซ้าย เวลา 08:00 น.", "1290031003", "ห้ามถูตาซ้าย"],
    ["Do not rub the eye at 08:00 น. if dizzy.", "81745001", "ห้ามถูตา"],
    ["ห้ามขยี้ตา เวลา 08:00 น.", "81745001", "ห้ามขยี้ตา"]
  ]) for (const input of views(parseSig(source))) {
    const [rub] = onlyWarnings(input).actions;
    expect(rub).toMatchObject({ polarity: "negate", predicate: { lemma: "rub" }, args: [
      { role: "site", coding: { code: eye } }, { role: "time", relation: "on", normalized: "08:00:00" }
    ] });
    expect(rub.args[0].relation).toBeUndefined();
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain(eye === "81745001" ? "Do not rub the eye at" : "Do not rub the left eye at");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(th + " เวลา 08:00");
  }
});

it("keeps the actual local site and clock of each separately timed prohibition", () => {
  for (const input of views(parseSig("Do not rub the eye at 8 am or wash hands at noon."))) {
    expect(onlyWarnings(input).actions).toMatchObject([
      { polarity: "negate", predicate: { lemma: "rub" }, args: [
        { role: "site", coding: { code: "81745001" } }, { role: "time", normalized: "08:00:00" }
      ] },
      { polarity: "negate", predicate: { lemma: "wash" }, args: [
        { role: "site", coding: { code: "85562004" } }, { role: "time", conceptId: "noon" }
      ] }
    ]);
  }
});

it("separates the prohibited eye from a timed drop to the other eye", () => {
  for (const input of views(parseSig("Do not rub the left eye at 8 am. Use 1 drop in the right eye at 9 am."))) {
    const [member] = importCanonicalCourse(input).stages[0].administrations;
    expect(member.syntax!.instructionGraph!.actions[0].args).toMatchObject([
      { role: "site", coding: { code: "1290031003" } }, { role: "time", normalized: "08:00:00" }
    ]);
    expect(nextDueDoses(input, query)).toEqual(["2027-01-04T09:00:00+00:00", "2027-01-05T09:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: input, ...query, ...week })).toMatchObject({ totalUnits: 7, unit: "drop" });
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("right eye");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ตาขวา");
  }
});

it("retains the selected anatomical code from the clinic before a governed clock", () => {
  const coding = { system: "urn:clinic", code: "left-region", display: "left clinic region" };
  const p = parseSig("Do not rub the left eye at 8 am.", { locale: "en", siteCodeMap: { "left eye": { coding } } });
  for (const input of views(p)) {
    expect(onlyWarnings(input).actions[0].args).toMatchObject([
      { role: "site", coding: { system: coding.system, code: coding.code } }, { role: "time", normalized: "08:00:00" }
    ]);
  }
});

it("keeps a signed calendar with its dose before a separate prohibition", () => {
  for (const [source, locale, warning] of [
    ["Take 1 tablet daily. Do not take 1 tablet daily at 08:00 on Mondays. If dizzy, do not drive.", "en", "do not drive"],
    ["รับประทาน 1 เม็ด วันละครั้ง ห้ามรับประทาน 1 เม็ด วันละครั้ง ทุกวันจันทร์ เวลา 08:00 น. ห้ามรับประทาน 2 เม็ด", "th", "ห้ามรับประทาน 2 เม็ด"]
  ] as const) for (const input of views(parseSig(source))) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].conditionTarget).toMatchObject({
      dose: { value: 1, unit: "tab" }, excludedWeekdays: ["mon"], timeOfDay: ["08:00:00"]
    });
    expect(nextDueDoses(input, query)[0]).toBe(daily[1]);
    expect(calculateTotalUnits({ dosage: input, ...query, ...week }).totalUnits).toBe(6);
    const later = { ...timing, frequencyDefaults: { byFrequency: { "freq:1/d": ["09:00"] } } };
    expect(calculateTotalUnits({ dosage: input, ...later, ...week }).totalUnits).toBe(7);
    expect(formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase()).toContain(warning);
  }
});

it("leaves an independently timed or untimed guarded dose outside a preceding calendar", () => {
  for (const [scope, later] of [
    ["at 08:00 on Mondays", "at noon"],
    ["on Mondays at 8 am", ""]
  ]) {
    const source = "Take 1 tablet daily. Do not take 1 tablet daily " + scope + ". If dizzy, take 2 tablets" +
      (later ? " " + later : "") + ".";
    for (const input of views(parseSig(source))) {
      const [standing, followUp] = importCanonicalCourse(input).stages[0].administrations;
      expect(standing.conditionTarget).toMatchObject({ excludedWeekdays: ["mon"], timeOfDay: ["08:00:00"] });
      expect(followUp.asNeeded).toBe(true);
      expect(followUp.schedule?.recurrence?.dayOfWeek).toBeUndefined();
      expect(followUp.schedule?.recurrence?.clocks).toBeUndefined();
      expect(followUp.schedule?.recurrence?.anchors).toEqual(later ? ["NOON"] : undefined);
    }
  }
});

it("permits a genuine fronted clock in the next sentence", () => {
  const source = "Take 1 tablet daily. Do not take 1 tablet daily. At 08:00 on Mondays, take 2 tablets.";
  for (const input of views(parseSig(source))) {
    const [first, second] = importCanonicalCourse(input).stages[0].administrations;
    expect(first.conditionTarget).toBeUndefined();
    expect(second.schedule?.recurrence).toMatchObject({ dayOfWeek: ["mon"], clocks: ["08:00:00"] });
  }
});

it("keeps a distinct prohibited administration method beside its actual guard", () => {
  for (const [source, method, thai] of [
    ["Rinse 10 mL twice daily. Do not swallow if dizzy.", "swallow", "ห้ามกลืน"],
    ["Gargle 5 mL daily. If dizzy, do not swallow.", "swallow", "ห้ามกลืน"],
    ["Take 1 tablet daily. If dizzy, do not inject.", "inject", "ห้ามฉีด"],
    ["รับประทาน 1 เม็ด วันละครั้ง หากเวียนศีรษะ ห้ามกลืน", "swallow", "ห้ามกลืน"]
  ] as const) {
    for (const input of views(parseSig(source))) {
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("unless dizziness");
      expect(en.toLowerCase().split("do not " + method)).toHaveLength(2);
      expect(en).toMatch(/if dizz(?:y|iness), do not (?:swallow|inject)|do not swallow if dizzy/i);
      expect(th.split(thai)).toHaveLength(2);
      expect(th).toMatch(/(?:ถ้า|หาก)เวียนศีรษะห้าม(?:กลืน|ฉีด)|ห้ามกลืนถ้าเวียนศีรษะ/);
    }
  }
});

it("retains a conditional ingestion warning after a separate signed weekday", () => {
  const source = "Take 1 tablet daily. Do not take 1 tablet daily at 08:00 on Mondays. If dizzy, do not swallow.";
  for (const input of views(parseSig(source))) {
    const [standing] = importCanonicalCourse(input).stages[0].administrations;
    expect(standing.conditionTarget).toMatchObject({ excludedWeekdays: ["mon"], timeOfDay: ["08:00:00"] });
    expect(standing.predicate).toMatchObject({ kind: "not", condition: { kind: "state" } });
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toMatch(/do not take 1 tablet daily at 08:00 on Mondays.*If dizzy, do not swallow/i);
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toMatch(/ห้ามรับประทาน.*จันทร์.*ถ้าเวียนศีรษะห้ามกลืน/);
    expect(calculateTotalUnits({ dosage: input, ...query, ...week }).totalUnits).toBe(6);
  }
});

it("expresses generic and matching medication prohibitions only once", () => {
  for (const source of [
    "Swallow 1 tablet daily. If dizzy, do not swallow.",
    "Take 1 tablet daily. If dizzy, do not take.",
    "Take 1 tablet daily. If dizzy, hold."
  ]) {
    for (const input of views(parseSig(source))) {
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en.split("unless dizziness")).toHaveLength(2);
      expect(en).not.toMatch(/do not|if dizzy/i);
    }
  }
});

it("prevents a weekday warning from becoming an anonymous timed administration", () => {
  const source = "Take 1 tablet daily. Do not take 1 tablet daily on Thursdays at 07:00. If dizzy, do not take 1 tablet at 10 am.";
  for (const input of views(parseSig(source))) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].conditionTarget?.members).toMatchObject([
      { excludedWeekdays: ["thu"], timeOfDay: ["07:00:00"] },
      { condition: { kind: "not" }, timeOfDay: ["10:00:00"] }
    ]);
    const options = { ...query, evaluateCondition: () => { throw new Error("unrelated clock"); } };
    expect(nextDueDoses(input, options)).toEqual(daily);
    expect(calculateTotalUnits({ dosage: input, ...options, ...week }).totalUnits).toBe(7);
  }
});

it("checks a second measured warning only at its own clock", () => {
  const source = "Take 1 tablet daily. Do not take 1 tablet daily on Thursdays at 07:00. If dizzy, do not take 1 tablet at 08:00.";
  for (const input of views(parseSig(source))) {
    expect(() => calculateTotalUnits({ dosage: input, ...query, ...week }))
      .toThrow(expect.objectContaining({ code: "condition-allocation-unresolved" }));
    const options = { ...query, evaluateCondition: (_: unknown, at: string) => at !== daily[0] };
    expect(nextDueDoses(input, options)).toEqual([daily[1], "2027-01-06T08:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: input, ...options, ...week }).totalUnits).toBe(6);
  }
});

it("applies a recurring weekday prohibition to its selected explicit daily position", () => {
  const source = "Take 1 tablet at 7 am. Do not take 1 tablet daily on Thursdays at 07:00. If dizzy, do not take 1 tablet at 10 am.";
  for (const input of views(parseSig(source))) {
    const options = { ...timing, limit: 4, evaluateCondition: () => { throw new Error("not at 10 am"); } };
    expect(nextDueDoses(input, options)).toEqual([
      "2027-01-04T07:00:00+00:00", "2027-01-05T07:00:00+00:00",
      "2027-01-06T07:00:00+00:00", "2027-01-08T07:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ dosage: input, ...options, ...week }).totalUnits).toBe(6);
  }
});

it("preserves the earlier guard and the next measured weekday in reverse order", () => {
  const source = "Take 1 tablet daily. If dizzy, do not take 1 tablet at 08:00. Do not take 1 tablet daily on Thursdays at 07:00.";
  for (const input of views(parseSig(source))) {
    const [member] = importCanonicalCourse(input).stages[0].administrations;
    expect(member.conditionTarget?.members).toMatchObject([
      { timeOfDay: ["08:00:00"], condition: { kind: "not", condition: { name: "dizzy" } } },
      { timeOfDay: ["07:00:00"], excludedWeekdays: ["thu"] }
    ]);
    const error = expect.objectContaining({ code: "condition-allocation-unresolved" });
    expect(() => nextDueDoses(input, query)).toThrow(error);
    expect(() => calculateTotalUnits({ dosage: input, ...query, ...week })).toThrow(error);
    const early = { ...timing, limit: 4, frequencyDefaults: { byFrequency: { "freq:1/d": ["07:00"] } },
      evaluateCondition: () => { throw new Error("unrelated clock"); } };
    expect(nextDueDoses(input, early)[3]).toBe("2027-01-08T07:00:00+00:00");
    expect(calculateTotalUnits({ dosage: input, ...early, ...week }).totalUnits).toBe(6);
  }
});

it("keeps each measured condition at its own position including the weekday qualifier", () => {
  const initial = "Take 1 tablet daily. ";
  const first = "If dizzy, do not take 1 tablet at 08:00.";
  const second = "Do not take 1 tablet daily on Thursdays at 07:00 if rash.";
  for (const sentence of [first + " " + second, second + " " + first]) {
    for (const input of views(parseSig(initial + sentence))) {
      const early = { ...timing, frequencyDefaults: { byFrequency: { "freq:1/d": ["07:00"] } } };
      const seen: string[] = [];
      const total = calculateTotalUnits({ dosage: input, ...early, ...week,
        evaluateCondition: (condition, at) => {
          expect(condition).toMatchObject({ kind: "not", condition: { name: "rash" } });
          seen.push(at);
          return false;
        } });
      expect(seen).toEqual(["2027-01-07T07:00:00+00:00"]);
      expect(total.totalUnits).toBe(6);
      expect(calculateTotalUnits({ dosage: input, ...early, ...week, evaluateCondition: () => true })
        .totalUnits).toBe(7);
      expect(calculateTotalUnits({ dosage: input, ...query, ...week, evaluateCondition: condition => {
        expect(condition).toMatchObject({ kind: "not", condition: { name: "dizzy" } });
        return true;
      } }).totalUnits).toBe(7);
    }
  }
});

it.each([
  "between 8 am and 10 am on Fridays",
  "on Fridays between 8 am and 10 am"
])("joins the measured interval and the signed weekday without withholding the other clock: %s", suffix => {
  const parsed = parseSig("Take 1 tablet at 8 am and 9 pm daily. No water or taking 1 tablet daily " + suffix + ".");
  expect(parsed.meta.leftoverText).toBeUndefined();
  const friday = { ...query, from: "2027-01-08T00:00:00Z", limit: 2 };
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const wire = JSON.parse(JSON.stringify(input));
    const graph = importCanonicalCourse(wire).stages[0].administrations[0].syntax!.instructionGraph!;
    expect(graph.connectorSpans).toContainEqual(expect.objectContaining({ coordination: "disjunction",
      actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 } }));
    const [first, second] = graph.actions;
    expect(first).toMatchObject({ polarity: "negate", predicate: { lemma: "drink" } });
    expect(first.args.map(arg => [arg.role, arg.normalized])).toEqual([["substance", "water"], ["time", "fri"]]);
    expect(second).toMatchObject({ polarity: "negate", predicate: { lemma: "take" } });
    expect(second.args).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: "amount", quantity: expect.objectContaining({ value: 1, unit: "tab" }) }),
      expect.objectContaining({ role: "time", normalized: "QD" }),
      expect.objectContaining({ role: "time", text: "between 8 am and 10 am" }),
      expect.objectContaining({ role: "time", normalized: "fri" })
    ]));
    expect(nextDueDoses(wire, friday)).toEqual(["2027-01-08T21:00:00+00:00", "2027-01-09T08:00:00+00:00"]);
    expect(calculateTotalUnits({ ...query, ...week, dosage: wire }).totalUnits).toBe(13);
  }
});

it.each([
  ["before 8 am on Fridays", "before", "07:59", "08:01"],
  ["on Fridays after 8 am", "after", "08:01", "07:59"]
])("uses a signed directional Clock and Day without creating an administration point: %s", (suffix, relation, inside, outside) => {
  const parsed = parseSig("Take 1 tablet daily. No water or taking 1 tablet daily " + suffix + " if dizzy.");
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const order of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const wire = JSON.parse(JSON.stringify(order));
    const rows = importCanonicalCourse(wire).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].schedule?.recurrence?.clocks).toBeUndefined();
    expect(rows[0].conditionTarget).toMatchObject({ dose: { value: 1, unit: "tab" }, excludedWeekdays: ["fri"],
      clockLimit: { relation, time: "08:00:00" }, condition: { kind: "not" } });
    const graph = rows[0].syntax!.instructionGraph!;
    expect(graph.connectorSpans).toContainEqual(expect.objectContaining({ coordination: "disjunction",
      actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 } }));
    expect(graph.actions.map(a => a.polarity)).toEqual(["negate", "negate"]);
    for (const t of [inside, "08:00", outside]) {
      let invoked = 0;
      const plan = { ...query, ...week, from: "2027-01-08T00:00:00Z", limit: 1,
        frequencyDefaults: { byFrequency: { "freq:1/d": [t] } },
        evaluateCondition: () => { invoked++; return false; } };
      expect(nextDueDoses(wire, plan)[0]).toBe("2027-01-" + (t === inside ? "09" : "08") + "T" + t + ":00+00:00");
      expect(calculateTotalUnits({ ...plan, dosage: wire }).totalUnits).toBe(t === inside ? 6 : 7);
      expect(invoked > 0).toBe(t === inside);
    }
  }
});

it.each([
  ["", "at 7 am or 11 am or 9 pm"],
  ["Take 1 tablet at 10:00 daily. ", "at 7 am or 9 pm"]
])("keeps each clock choice local to the signed recipient: %s %s", (standing, clocks) => {
  const parsed = parseSig(standing + "No alcohol or taking 2 tablets twice daily " + clocks + ".");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const input = JSON.parse(JSON.stringify(value));
    const rows = importCanonicalCourse(input).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].choice).toBeUndefined();
    const acts = rows[0].syntax!.instructionGraph!.actions;
    expect(acts).toMatchObject([
      { predicate: { lemma: "drink" }, polarity: "negate", args: [{ role: "substance" }] },
      { predicate: { lemma: "take" }, polarity: "negate", args: [
        { role: "amount", quantity: { value: 2 } }, { role: "time", coding: { code: "BID" } },
        { role: "time", text: clocks }
      ] }
    ]);
    if (!standing) onlyWarnings(input);
    else {
      expect(nextDueDoses(input, query)).toEqual(["2027-01-04T10:00:00+00:00", "2027-01-05T10:00:00+00:00"]);
      expect(calculateTotalUnits({ ...query, ...week, dosage: input }).totalUnits).toBe(7);
    }
  }
});

it.each([
  ["before 8 am or 8 pm", ["before", "before"], ["08:00:00", "20:00:00"]],
  ["before 8 am or before 11 am or after 8 pm", ["before", "before", "after"], ["08:00:00", "11:00:00", "20:00:00"]]
] as const)("preserves each limit and alternatives inside the signed clock operand: %s", (clock, directions, times) => {
  const p = parseSig("Take 1 tablet at 10:00 daily. No alcohol or taking 2 tablets twice daily " + clock + ".");
  expect(p.meta.leftoverText).toBeFalsy();
  for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
    const data = JSON.parse(JSON.stringify(wire));
    const rows = importCanonicalCourse(data).stages[0].administrations;
    expect(rows).toHaveLength(1);
    const graph = rows[0].syntax!.instructionGraph!;
    expect(graph.actions).toMatchObject([
      { predicate: { lemma: "drink" }, polarity: "negate", args: [{ role: "substance" }] },
      { predicate: { lemma: "take" }, polarity: "negate", args: [
        { role: "amount", quantity: { value: 2 } }, { role: "time", coding: { code: "BID" } },
        { role: "time", text: clock, clockAlternatives: directions.map((relation, i) => ({ relation, time: times[i] })) }
      ] }
    ]);
    expect(nextDueDoses(data, query)).toEqual(["2027-01-04T10:00:00+00:00", "2027-01-05T10:00:00+00:00"]);
    expect(calculateTotalUnits({ ...week, ...query, dosage: data }).totalUnits).toBe(7);
  }
});

it.each([
  ["Do not take 1 tablet every week on Mondays at 8 am", ["every week", "Mondays", "8 am"]],
  ["Do not take 1 tablet daily Mondays at 8 am", ["daily", "Mondays", "8 am"]],
  ["ห้ามรับประทาน 1 เม็ด วันละครั้ง ทุกวันจันทร์ เวลา 08:00", ["วันละครั้ง", "ทุกวันจันทร์", "08:00"]],
  ["Do not drink 10 mL once daily at 9 pm", ["once daily", "9 pm"]],
  ["ห้ามรับประทาน 1 เม็ด วันละครั้ง เวลา 08:00", ["วันละครั้ง", "08:00"]]
] as const)("keeps cadence and separately governed positions on the original prohibition: %s", (source, selected) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const input of views(parsed)) {
    const copy = JSON.parse(JSON.stringify(input));
    const actions = onlyWarnings(copy).actions;
    expect(actions).toHaveLength(1);
    expect(actions[0].polarity).toBe("negate");
    const times = actions[0].args.filter(a => a.role === "time");
    expect(times).toHaveLength(selected.length);
    for (const text of selected) expect(times).toContainEqual(expect.objectContaining({ text }));
  }
});

it("does not let a signed weekday clock change a separate dose in either order", () => {
  const warning = "Do not take 1 tablet daily on Mondays at 8 am for 2 weeks", dose = "Take 2 tablets at 20:00";
  for (const source of [warning + "; " + dose, dose + "; " + warning]) {
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const input of views(parsed)) {
      const copy = JSON.parse(JSON.stringify(input));
      const members = importCanonicalCourse(copy).stages[0].administrations;
      expect(members.flatMap(m => m.amounts?.map(a => a.quantity?.value) ?? [])).toEqual([2]);
      const actions = members.flatMap(m => m.syntax?.instructionGraph?.actions ?? []);
      expect(actions).toContainEqual(expect.objectContaining({ polarity: "negate", args: expect.arrayContaining([
        expect.objectContaining({ role: "amount", quantity: expect.objectContaining({ value: 1 }) }),
        expect.objectContaining({ role: "time", text: "daily" }), expect.objectContaining({ role: "time", text: "Mondays" }),
        expect.objectContaining({ role: "time", text: "8 am" }),
        expect.objectContaining({ role: "duration", quantity: expect.objectContaining({ value: 2 }) })
      ]) }));
      expect(nextDueDoses(copy, query).map(t => t.slice(11, 16))).toEqual(["20:00", "20:00"]);
    }
  }
});


describe("separately governed nonmedication warnings", () => {
  const cases = [
    { locale: "en",
      window: "No alcohol or driving daily between 8 am and 8 pm on Wednesdays if dizzy.",
      displaced: "No alcohol or driving daily 15 minutes after 9 am on Thursdays if nauseous.",
      windowText: "between 8 am and 8 pm", windowDay: "wed", displacedDay: "thu",
      windowsCondition: "dizzy", displacedCondition: "nauseous", clock: "09:00:00",
      medicine: "Take 1 tablet daily. " },
    { locale: "th",
      window: "ห้ามดื่มแอลกอฮอล์หรือขับรถทุกวัน ระหว่าง 08:00 ถึง 20:00 ในวันจันทร์ ถ้าเวียนศีรษะ.",
      displaced: "ห้ามดื่มแอลกอฮอล์หรือขับรถทุกวัน 15 นาทีหลัง 08:00 ในวันอังคาร ถ้าคลื่นไส้.",
      windowText: "ระหว่าง 08:00 ถึง 20:00", windowDay: "mon", displacedDay: "tue",
      windowsCondition: "เวียนศีรษะ", displacedCondition: "คลื่นไส้", clock: "08:00:00",
      medicine: "กิน 1 เม็ด ทุกวัน. " }
  ] as const;
  for (const proof of cases) {
    it("retains two signed nonmedication owners and their own temporal conditions in " + proof.locale, () => {
      const parsed = parseSig(proof.window + " " + proof.displaced);
      expect(parsed.meta.leftoverText).toBeUndefined();
      for (const wire of views(parsed)) {
        const input = structuredClone(wire);
        const rows = [];
        for (const stage of importCanonicalCourse(input).stages)
          rows.push(...stage.administrations);
        expect(rows).toHaveLength(2);
        for (let i = 0; i < rows.length; i++) {
          const row = rows[i], graph = row.syntax?.instructionGraph;
          expect(row.schedule).toBeUndefined();
          expect(row.conditionTarget).toBeUndefined();
          expect(graph?.actions.map(action => [action.predicate.lemma, action.polarity])).toEqual([
            ["drink", "negate"], ["drive", "negate"]
          ]);
          expect(graph?.relations).toMatchObject([0, 1].map(toActionIndex => ({
            kind: "if", toActionIndex, condition: { text: i ? proof.displacedCondition : proof.windowsCondition }
          })));
          for (const action of graph!.actions) {
            expect(action.args).toContainEqual(expect.objectContaining({ role: "time", coding: expect.objectContaining({ code: "QD" }) }));
            expect(action.args).toContainEqual(expect.objectContaining({ role: "time", normalized: i ? proof.displacedDay : proof.windowDay }));
            expect(action.args).toContainEqual(expect.objectContaining(i
              ? { role: "time", relation: "after", normalized: proof.clock, quantity: { value: 15, unit: "min" } }
              : { role: "time", text: proof.windowText }));
          }
        }
        expect(nextDueDoses(input, query)).toEqual([]);
        expect(() => calculateTotalUnits({ dosage: input, ...query, ...week }))
          .toThrow(expect.objectContaining({ code: "timing-required" }));
      }
    });
    it("does not use a separate warning's weekday or finding to schedule medication in " + proof.locale, () => {
      const parsed = parseSig(proof.medicine + proof.window);
      expect(parsed.meta.leftoverText).toBeUndefined();
      for (const wire of views(parsed)) {
        const input = structuredClone(wire);
        const [row] = importCanonicalCourse(input).stages[0].administrations;
        expect(row.conditionTarget).toBeUndefined();
        expect(row.schedule?.recurrence?.dayOfWeek).toBeUndefined();
        expect(row.schedule?.recurrence?.clockWindow).toBeUndefined();
        expect(row.syntax?.instructionGraph?.actions.map(action => action.predicate.lemma)).toEqual(["drink", "drive"]);
        const check = { ...query, evaluateCondition: () => { throw new Error("unrelated medication"); } };
        expect(nextDueDoses(input, check)).toEqual(daily);
        expect(calculateTotalUnits({ ...check, dosage: input, ...week }).totalUnits).toBe(7);
      }
    });
  }
});

it.each([
  ["en", "Take 1 tablet daily. Do not take 1 tablet daily at 08:00 on Mondays if dizzy. " +
    "Take 2 tablets daily. Do not take 2 tablets daily at 09:00 on Thursdays if dizzy."],
  ["th", "รับประทาน 1 เม็ด วันละครั้ง ห้ามรับประทาน 1 เม็ด วันละครั้ง เวลา 08:00 น. ทุกวันจันทร์ หากเวียนศีรษะ. " +
    "รับประทาน 2 เม็ด วันละครั้ง ห้ามรับประทาน 2 เม็ด วันละครั้ง ทุกวันพฤหัสบดี เวลา 09:00 น. หากเวียนศีรษะ."]
] as const)("keeps separately authored weekday clock findings on their own measured order (%s)", (locale, source) => {
  const result = parseSig(source, { locale });
  expect(result.meta.leftoverText).toBeFalsy();
  for (const input of [result.meta.canonical.course!, structuredClone(result.fhir), structuredClone(result.fhirNext),
    structuredClone(toFhirR5Dosages(result.fhirNext))]) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
    expect(rows.map(row => row.conditionTarget)).toMatchObject([
      { dose: { value: 1, unit: "tab" }, timeOfDay: ["08:00:00"], excludedWeekdays: ["mon"], condition: { kind: "not" } },
      { dose: { value: 2, unit: "tab" }, timeOfDay: ["09:00:00"], excludedWeekdays: ["thu"], condition: { kind: "not" } }
    ]);
    for (const [clock, total, day] of [["08:00", 20, "04"], ["09:00", 19, "07"]] as const) {
      const options = { ...timing, frequencyDefaults: { byFrequency: { "freq:1/d": [clock] } } };
      const at = "2027-01-" + day + "T" + clock + ":00+00:00";
      for (const cleared of [true, false]) {
        const check = { ...options, evaluateCondition: (_: unknown, time: string) => {
          expect(time).toBe(at);
          return cleared;
        } };
        expect(calculateTotalUnits({ dosage: input, ...check, ...week }).totalUnits).toBe(cleared ? 21 : total);
      }
    }
  }
});
