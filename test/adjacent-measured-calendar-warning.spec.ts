import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const monday = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 1 };
const friday = { ...monday, from: "2027-01-08T00:00:00Z" };

it.each([
  ["Take 1 tablet at 9 pm withhold 1 tablet before 8 pm to 10 pm on Friday.", 1, "tab", true],
  ["รับประทาน 1 เม็ด เวลา 21:00 งดยา 1 เม็ด ก่อน 20:00 ถึง 22:00 วันศุกร์", 1, "tab", true],
  ["Take 1 tablet at 9 pm for 10 days withhold 1 tablet before 8 pm to 10 pm on Friday.", 1, "tab", true],
  ["Take 2 tablets at 9 pm withhold 1 tablet before 8 pm to 10 pm on Friday.", 2, "tab", false],
  ["Apply 1 drop in the left eye at 9 pm withhold 1 tablet before 8 pm to 10 pm on Friday.", 1, "drop", false]
] as const)("keeps the administration and separately allocated signed calendar: %s", (text, value, unit, matches) => {
  const parsed = parseSig(text);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const wire = JSON.parse(JSON.stringify(input));
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity).toMatchObject({ value, unit });
    expect(rows[0].schedule?.recurrence?.clocks).toEqual(["21:00:00"]);
    expect(nextDueDoses(wire, monday)).toEqual(["2027-01-04T21:00:00+00:00"]);
    if (matches) {
      expect(rows[0].conditionTarget).toMatchObject({ dose: { value: 1, unit: "tab" }, excludedWeekdays: ["fri"],
        incompleteClockWindow: true, allocationUnresolved: true });
      expect(() => nextDueDoses(wire, friday)).toThrow(expect.objectContaining({ code: "condition-allocation-unresolved" }));
    } else {
      expect(rows[0].conditionTarget).toBeUndefined();
      expect(nextDueDoses(wire, friday)).toEqual(["2027-01-08T21:00:00+00:00"]);
    }
  }
});

it.each(["and", "or"])("preserves %s between positive clocks before the signed target", connector => {
  const text = "Take 1 tablet at 9 pm " + connector + " 10 pm withhold 1 tablet before 8 pm to 10 pm on Friday.";
  const parsed = parseSig(text);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages.flatMap(stage => stage.administrations);
    if (connector === "and") {
      expect(rows.map(row => row.schedule?.recurrence?.clocks)).toEqual([["21:00:00", "22:00:00"]]);
      expect(rows[0].choice).toBeUndefined();
    } else {
      expect(rows.map(row => row.schedule?.recurrence?.clocks)).toEqual([["21:00:00"], ["22:00:00"]]);
      expect(rows[0].choice?.groupId).toBeTruthy();
      expect(rows[1].choice?.groupId).toBe(rows[0].choice?.groupId);
      expect(rows[1].choice?.branchId).not.toBe(rows[0].choice?.branchId);
    }
  }
});

it.each([
  "Do not take 1 tablet on Fridays or take 2 tablets on Tuesdays if dizzy.",
  "Do not take 1 tablet Fridays or take 2 tablets Tuesdays if dizzy.",
  "ห้ามรับประทาน 1 เม็ด วันศุกร์ หรือรับประทาน 2 เม็ด วันอังคาร หากเวียนศีรษะ"
])("keeps each weekday on the original signed alternative, not a positive prescription: %s", source => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const wire = JSON.parse(JSON.stringify(input)), [row] = importCanonicalCourse(wire).stages[0].administrations;
    expect(row.amounts).toBeUndefined();
    expect(row.asNeeded).not.toBe(true);
    const graph = row.syntax!.instructionGraph!;
    expect(graph.actions.map(action => action.polarity)).toEqual(["negate", "negate"]);
    for (const [i, day] of ["fri", "tue"].entries()) {
      const args = graph.actions[i].args;
      expect(args.find(arg => arg.role === "time")?.normalized).toBe(day);
      expect(args.find(arg => arg.role === "amount")?.quantity).toMatchObject({ value: i + 1, unit: "tab" });
    }
    expect(graph.connectorSpans).toContainEqual(expect.objectContaining({
      coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
    }));
    expect(graph.relations?.map(link => [link.kind, link.toActionIndex])).toEqual([["if", 0], ["if", 1]]);
    expect(nextDueDoses(wire, monday)).toEqual([]);
  }
});

it.each([
  ["Take 1 tablet at 8 pm. Do not take 1 tablet on Fridays.", true],
  ["Take 1 tablet at 8 pm. Do not take 2 tablets on Fridays.", false],
  ["กิน 1 เม็ด เวลา 20:00. ห้ามรับประทาน 1 เม็ด วันศุกร์", true],
  ["กิน 1 เม็ด เวลา 20:00. ห้ามรับประทาน 2 เม็ด วันศุกร์", false]
] as const)("applies only the matching signed Amount to the standing dose: %s", (source, matches) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const wire = JSON.parse(JSON.stringify(input));
    const rows = importCanonicalCourse(wire).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(rows[0].schedule?.recurrence?.clocks).toEqual(["20:00:00"]);
    expect(rows[0].syntax?.instructionGraph?.actions).toMatchObject([{ polarity: "negate" }]);
    expect(nextDueDoses(wire, monday)).toEqual(["2027-01-04T20:00:00+00:00"]);
    expect(nextDueDoses(wire, friday)).toEqual([matches ? "2027-01-09T20:00:00+00:00" : "2027-01-08T20:00:00+00:00"]);
  }
});

it.each([
  ["Take 1 tablet at 9 pm do not take 1 tablet before 8 pm to 10 pm on Fridays or take 2 tablets daily.", 1, "before 8 pm to 10 pm", "QD"],
  ["รับประทาน 1 เม็ด เวลา 21:00 ห้ามรับประทาน 1 เม็ด ก่อน 20:00 ถึง 22:00 วันศุกร์ หรือรับประทาน 2 เม็ด ตอนเที่ยง", 1, "ก่อน 20:00 ถึง 22:00", "noon"],
  ["Take 3 tablets at 9 pm do not take 1 tablet before 8 pm to 10 pm on Fridays or take 2 tablets daily.", 3, "before 8 pm to 10 pm", "QD"]
] as const)("retains the standing dose and both signed alternatives across the unresolved local window: %s", (text, amount, window, peerTime) => {
  const parsed = parseSig(text);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const wire = JSON.parse(JSON.stringify(input));
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const row = rows[0], graph = row.syntax!.instructionGraph!;
    expect(row.amounts?.[0].quantity).toMatchObject({ value: amount, unit: "tab" });
    expect(row.schedule?.recurrence?.clocks).toEqual(["21:00:00"]);
    expect(graph.actions.map(action => action.polarity)).toEqual(["negate", "negate"]);
    expect(graph.connectorSpans).toContainEqual(expect.objectContaining({
      coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
    }));
    const [first, second] = graph.actions;
    expect(first.args.find(arg => arg.role === "amount")?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(first.args.filter(arg => arg.role === "time")).toEqual(expect.arrayContaining([
      expect.objectContaining({ normalized: "fri" }), expect.objectContaining({ text: window })
    ]));
    expect(second.args.find(arg => arg.role === "amount")?.quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(second.args.filter(arg => arg.role === "time").map(arg => arg.normalized)).toEqual([peerTime]);
    expect(nextDueDoses(wire, monday)).toEqual(["2027-01-04T21:00:00+00:00"]);
    if (amount === 1) {
      expect(row.conditionTarget).toMatchObject({ dose: { value: 1, unit: "tab" }, excludedWeekdays: ["fri"],
        incompleteClockWindow: true, allocationUnresolved: true });
      expect(() => nextDueDoses(wire, friday)).toThrow(expect.objectContaining({ code: "condition-allocation-unresolved" }));
    } else {
      expect(row.conditionTarget).toBeUndefined();
      expect(nextDueDoses(wire, friday)).toEqual(["2027-01-08T21:00:00+00:00"]);
    }
  }
});
