import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 1 };
const warning = "At 08:00, do not crush or chew. ";
const abbreviated = "Take 2 tablets at 22:00 or at 23:00.";
const restated = "Take 1 tablet at 22:00 or take 2 tablets at 23:00.";
const multiple = "Take 1 tablet at 20:00 or take 2 tablets at 21:00 or take 3 tablets at 22:00.";
const provider = { instructionActionMap: { lavage: { code: "clinic-lavage", display: "Lavage",
  semanticClass: "rinse", procedural: true, argumentParser: "object-time", realizer: "object-time" } } } as const;

const cases = [
  { text: warning + restated, amounts: [1, 2] },
  { text: warning + abbreviated, amounts: [2, 2] },
  { text: "เวลา 08:00, ห้ามบดหรือเคี้ยว. รับประทาน 2 เม็ดเวลา 22:00 หรือเวลา 23:00", amounts: [2, 2] },
  { text: warning + "Take 2 tablets at 14:00 or at 15:00 or at 16:00 or at 17:00.", amounts: [2, 2, 2, 2], hours: [14, 15, 16, 17] },
  { text: warning + multiple, amounts: [1, 2, 3], hours: [20,21,22] },
  { text: "At 08:00 and at 20:00, do not crush or chew. " + abbreviated, amounts: [2, 2], times: ["08:00:00","20:00:00"] },
  { text: "At 08:00, do not lavage or chew. " + abbreviated, amounts: [2, 2], provider: true },
  { text: "At 08:00, do not crush and do not chew. " + restated, amounts: [1, 2], separate: true },
  { text: "At 08:00. Do not crush or chew. " + abbreviated, amounts: [2, 2], orphan: "At 08:00" },
  { text: warning + "Take 1 tablet at 22:00 or take 2 tablets at 23:00 on Mondays.", amounts: [1, 2], weekday: true },
  { text: warning + "Take 1 tablet at 22:00 if in pain or take 2 tablets at 23:00.", amounts: [1, 2], prn: true },
];
it.each(cases)("keeps warning time off every executable alternative: $text", c => {
  const parsed = parseSig(c.text, c.provider ? provider : undefined), hours = c.hours ?? [22, 23];
  expect(parsed.meta.leftoverText).toBe(c.orphan);
  for (const projection of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const wire = JSON.parse(JSON.stringify(projection));
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(c.amounts.length);
    const group = rows[0].choice?.groupId;
    expect(group).toBeTruthy();
    expect(new Set(rows.map(row => row.choice?.branchId)).size).toBe(rows.length);
    expect(() => nextDueDoses(wire, query)).toThrowError(expect.objectContaining({code: "alternative-choice-required"}));
    for (const [i, row] of rows.entries()) {
      const time = hours[i] + ":00:00", choice = row.choice!, graph = row.syntax?.instructionGraph;
      expect(choice.groupId).toBe(group);
      expect(row.amounts?.map(amount => amount.quantity?.value)).toEqual([c.amounts[i]]);
      expect(row.schedule?.recurrence?.clocks).toEqual([time]);
      expect(row.schedule?.recurrence?.dayOfWeek ?? []).toEqual(c.weekday && i === 1 ? ["mon"] : []);
      expect(Boolean(row.asNeeded)).toBe(Boolean(c.prn && i === 0));
      const points = c.orphan ? [] : c.times ?? ["08:00:00"];
      expect(graph?.actions.map(a => [a.predicate.lemma, a.polarity,
        a.args.filter(x => x.role === "time").map(x => x.normalized)])).toEqual([
        [c.provider ? "clinic-lavage" : "crush", "negate", points], ["chew", "negate", c.separate ? [] : points],
      ]);
      const links = graph?.connectorSpans ?? [];
      // Coordination inside a fronted Time list is not coordination of Actions.
      const actionLinks = c.times ? links.filter(link => link.actionEndpoints) : links;
      expect(new Set(actionLinks.map(link => link.coordination))).toEqual(new Set([c.separate ? "conjunction" : "disjunction"]));
      if (c.times) {
        const and = c.text.indexOf("and");
        expect(links.some(link => link.start === and && link.coordination === "conjunction" && !link.actionEndpoints)).toBe(true);
      }
      if (!c.separate) expect(links.filter(link => link.actionEndpoints).map(link => link.actionEndpoints))
        .toEqual([{ leftActionIndex: 0, rightActionIndex: 1 }]);
      expect(nextDueDoses(wire, { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } }))
        .toEqual(["2027-01-04T" + time + "+00:00"]);
    }
  }
});

it("keeps the clocks of two independently scoped warnings on their own recipients", () => {
  const parsed = parseSig(warning + "Take 1 tablet at 22:00. At 09:00, do not rub. Take 2 tablets at 23:00.");
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const projection of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const wire = JSON.parse(JSON.stringify(projection));
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => [row.amounts?.[0]?.quantity?.value, row.schedule?.recurrence?.clocks,
      row.syntax?.instructionGraph?.actions.map(a => [a.predicate.lemma,
        a.args.filter(x => x.role === "time").map(x => x.normalized)])])).toEqual([
      [1, ["22:00:00"], [["crush", ["08:00:00"]], ["chew", ["08:00:00"]]]],
      [2, ["23:00:00"], [["rub", ["09:00:00"]]]],
    ]);
    expect(nextDueDoses(wire, { ...query, limit: 2 })).toEqual(["2027-01-04T22:00:00+00:00", "2027-01-04T23:00:00+00:00"]);
  }
});

it.each([
  ["At 08:00, do not chew", "08:00:00"],
  ["Do not chew twice daily", "BID"]
] as const)("keeps %s with its own recipient and the next Clock with the next recipient", (first, time) => {
  const parsed = parseSig(first + ". Take 1 tablet at 22:00. At 09:00, do not rub. Take 2 tablets at 23:00.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const projection of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const wire = JSON.parse(JSON.stringify(projection));
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => [row.amounts?.[0]?.quantity.value, row.schedule?.recurrence?.clocks,
      row.syntax?.instructionGraph?.actions.map(action => [action.predicate.lemma, action.polarity,
        action.args.filter(arg => arg.role === "time").map(arg => arg.normalized)])])).toEqual([
      [1, ["22:00:00"], [["chew", "negate", [time]]]],
      [2, ["23:00:00"], [["rub", "negate", ["09:00:00"]]]]
    ]);
    expect(nextDueDoses(wire, { ...query, limit: 2 })).toEqual(["2027-01-04T22:00:00+00:00", "2027-01-04T23:00:00+00:00"]);
  }
});

it.each([2, 4, 8])("retains all %i independently timed warnings and their original doses", count => {
  const clauses: string[] = [], expected: unknown[] = [];
  for (let index = 0; index < count; index++) {
    const hour = String(8 + index).padStart(2, "0"), minute = String(index).padStart(2, "0");
    const lemma = index % 2 ? "rub" : "chew";
    clauses.push("At " + hour + ":00, do not " + lemma + ". Take " + (index + 1) + " tablets at 22:" + minute + ".");
    expected.push([index + 1, ["22:" + minute + ":00"], [[lemma, "negate", [hour + ":00:00"]]]]);
  }
  const parsed = parseSig(clauses.join(" "));
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const projection of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(projection))).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => [row.amounts?.[0]?.quantity.value, row.schedule?.recurrence?.clocks,
      row.syntax?.instructionGraph?.actions.map(action => [action.predicate.lemma, action.polarity,
        action.args.filter(arg => arg.role === "time").map(arg => arg.normalized)])])).toEqual(expected);
  }
});

it("retains the original timed warning and an independent untimed warning across a dose choice", () => {
  const parsed = parseSig(warning + "Do not chew. " + abbreviated);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const projection of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const wire = JSON.parse(JSON.stringify(projection));
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.schedule?.recurrence?.clocks)).toEqual([["22:00:00"], ["23:00:00"]]);
    expect(rows).toHaveLength(2);
    for (const [index, row] of rows.entries()) {
      expect(row.syntax?.instructionGraph?.actions.map(a => [a.predicate.lemma, a.polarity,
        a.args.filter(x => x.role === "time").map(x => x.normalized)])).toEqual([
        ["crush", "negate", ["08:00:00"]], ["chew", "negate", ["08:00:00"]], ["chew", "negate", []]
      ]);
      const choice = row.choice!;
      expect(nextDueDoses(wire, { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } }))
        .toEqual(["2027-01-04T" + (22 + index) + ":00:00+00:00"]);
    }
  }
});

it.each([2, 4, 8])("retains all %i explicit timed warning groups on their own measured recipients", count => {
  const clauses: string[] = [], times: string[] = [], due: string[] = [];
  for (let i = 0; i < count; i++) {
    const warningHour = String(i + 7).padStart(2, "0") + ":00";
    const doseHour = String(i + 16) + ":00";
    const warning = i % 2 ? "rub or rinse" : "crush or chew or swallow";
    clauses.push("At " + warningHour + ", do not " + warning + ". Take " + (i + 1) + " tablet" +
      (i ? "s" : "") + " at " + doseHour + ".");
    times.push(warningHour + ":00");
    due.push("2027-01-04T" + doseHour + ":00+00:00");
  }
  const parsed = parseSig(clauses.join(" "));
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const projection of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const wire = JSON.parse(JSON.stringify(projection));
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(count);
    for (let i = 0; i < count; i++) {
      expect(rows[i].amounts?.[0].quantity.value).toBe(i + 1);
      expect(rows[i].schedule?.recurrence?.clocks).toEqual([String(i + 16) + ":00:00"]);
      const actions = rows[i].syntax?.instructionGraph?.actions;
      const expected = i % 2 ? ["rub", "rinse"] : ["crush", "chew", "swallow"];
      expect(actions?.map(action => [action.predicate.lemma, action.polarity,
        action.args.filter(arg => arg.role === "time").map(arg => arg.normalized)])).toEqual(
        expected.map(name => [name, "negate", [times[i]]])
      );
    }
    expect(nextDueDoses(wire, { ...query, limit: count })).toEqual(due);
  }
});

it.each([
  ["At 08:00, do not crush or chew. At 09:00, do not shake or dilute.", ["crush", "chew"], ["shake", "dilute"], false],
  ["At 08:00, do not crush or chew or swallow. At 09:00, do not shake or dilute.", ["crush", "chew", "swallow"], ["shake", "dilute"], false],
  ["เวลา 08:00, ห้ามบดหรือเคี้ยว. เวลา 09:00, ห้ามเขย่าหรือเจือจาง.", ["crush", "chew"], ["shake", "dilute"], false],
  ["At 08:00, do not lavage or chew. At 09:00, do not rub or rinse.", ["clinic-lavage", "chew"], ["rub", "rinse"], true]
] as const)("keeps independent groups without inventing a medication: %s", (source, first, second, custom) => {
  const parsed = parseSig(source, custom ? provider : undefined);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const projection of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const wire = JSON.parse(JSON.stringify(projection));
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    for (let i = 0; i < rows.length; i++) {
      expect(rows[i].amounts).toBeFalsy();
      expect(rows[i].schedule).toBeFalsy();
      expect(rows[i].syntax?.instructionGraph?.actions.map(action => [action.predicate.lemma, action.polarity,
        action.args.filter(arg => arg.role === "time").map(arg => arg.normalized)])).toEqual(
        (i ? second : first).map(name => [name, "negate", [i ? "09:00:00" : "08:00:00"]])
      );
    }
    expect(nextDueDoses(wire, query)).toEqual([]);
  }
});

it.each([1, 2, 4, 8])("preserves the earlier dose when %i scoped warning delimiters attach later measured doses", groups => {
  const clauses = ["Take 3 tablets at 15:00."], expectedHours = ["15:00:00"];
  for (let i = 0; i < groups; i++) {
    const warnings = i % 2 ? "rub or rinse" : "crush or chew or swallow";
    const point = i % 2 ? "09:00" : "08:00";
    const hour = (16 + i) + ":00";
    clauses.push("At " + point + ", do not " + warnings + ". Take " + (i + 1) + " tablet" +
      (i ? "s" : "") + " at " + hour + ".");
    expectedHours.push(hour + ":00");
  }
  const parsed = parseSig(clauses.join(" "));
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const projection of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const wire = JSON.parse(JSON.stringify(projection));
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(groups + 1);
    expect(rows[0].amounts?.[0].quantity.value).toBe(3);
    expect(rows[0].syntax?.instructionGraph?.actions).toBeFalsy();
    for (let i = 1; i < rows.length; i++) {
      expect(rows[i].amounts?.[0].quantity.value).toBe(i);
      const first = i % 2 === 1, actions = first ? ["crush", "chew", "swallow"] : ["rub", "rinse"];
      expect(rows[i].syntax?.instructionGraph?.actions.map(action => [action.predicate.lemma, action.polarity,
        action.args.filter(arg => arg.role === "time").map(arg => arg.normalized)])).toEqual(
        actions.map(name => [name, "negate", [first ? "08:00:00" : "09:00:00"]])
      );
    }
    expect(rows.map(row => row.schedule?.recurrence?.clocks)).toEqual(expectedHours.map(time => [time]));
    expect(nextDueDoses(wire, { ...query, limit: groups + 1 })).toEqual(
      expectedHours.map(time => "2027-01-04T" + time + "+00:00")
    );
  }
});

it.each([
  ["Take 1 tablet at 22:00 or take 2 tablets at 23:00.", [1, 2], ["22:00:00", "23:00:00"], []],
  ["Take 1 tablet at 18:00 or take 2 tablets at 19:00 or take 3 tablets at 20:00.", [1, 2, 3],
    ["18:00:00", "19:00:00", "20:00:00"], []],
  ["Take 1 tablet before dinner or take 2 tablets after breakfast.", [1, 2], [], ["ACV", "PCM"]],
  ["รับประทาน 1 เม็ดเวลา 22:00 หรือรับประทาน 2 เม็ดเวลา 23:00.", [1, 2], ["22:00:00", "23:00:00"], []]
] as const)("keeps independent doses and warning scope around %s", (choiceText, amounts, clocks, anchors) => {
  const parsed = parseSig("Take 6 tablets at 05:00. " + warning + choiceText + " Take 7 tablets at 23:45.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const projection of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const wire = JSON.parse(JSON.stringify(projection));
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0].quantity.value)).toEqual([6, ...amounts, 7]);
    const first = rows[0], last = rows[rows.length - 1];
    for (const [row, clock] of [[first, "05:00:00"], [last, "23:45:00"]] as const) {
      expect(row.choice).toBeUndefined();
      expect(row.syntax?.instructionGraph?.actions).toBeFalsy();
      expect(row.schedule?.recurrence?.clocks).toEqual([clock]);
    }
    const group = rows[1].choice!.groupId, branches = new Set<string>();
    expect(() => nextDueDoses(wire, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    for (let i = 0; i < amounts.length; i++) {
      const row = rows[i + 1], branch = row.choice!;
      expect(branch.groupId).toBe(group);
      branches.add(branch.branchId);
      expect(row.schedule?.recurrence?.clocks ?? []).toEqual(clocks.length ? [clocks[i]] : []);
      expect(row.schedule?.recurrence?.anchors ?? []).toEqual(anchors.length ? [anchors[i]] : []);
      expect(row.syntax?.instructionGraph?.actions.map(action => [action.predicate.lemma, action.polarity,
        action.args.filter(arg => arg.role === "time").map(arg => arg.normalized)])).toEqual([
        ["crush", "negate", ["08:00:00"]], ["chew", "negate", ["08:00:00"]]
      ]);
      const local = clocks.length ? clocks[i] : i ? "07:00:00" : "17:00:00";
      expect(nextDueDoses(wire, { ...query, limit: 3, eventClock: { ACV: "17:00", PCM: "07:00" },
        alternativeChoices: { [group]: branch.branchId } })).toEqual(
        ["05:00:00", local, "23:45:00"].map(time => "2027-01-04T" + time + "+00:00")
      );
    }
    expect(branches.size).toBe(amounts.length);
  }
});

it.each([2, 4, 8])("preserves %i independent native disjunctions without crossing their warning scope", count => {
  const clauses = ["Take 6 tablets at 05:00."];
  for (let i = 0; i < count; i++) clauses.push(
    i % 2 ? "At 09:00, do not rub or rinse." : warning.trim(),
    "Take " + (2 * i + 1) + " tablets at 20:00 or take " + (2 * i + 2) + " tablets at 21:00."
  );
  const parsed = parseSig(clauses.join(" "));
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const projection of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(projection))).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(count * 2 + 1);
    const choices = new Set<string>();
    for (let i = 0; i < count; i++) {
      const start = 2 * i + 1, left = rows[start], right = rows[start + 1];
      expect(left.choice!.groupId).toBe(right.choice!.groupId);
      expect(left.choice!.branchId).not.toBe(right.choice!.branchId);
      expect(left.amounts?.[0].quantity.value).toBe(start);
      expect(right.amounts?.[0].quantity.value).toBe(start + 1);
      choices.add(left.choice!.groupId);
      for (const row of [left, right]) {
        expect(row.syntax?.instructionGraph?.actions.map(action => [action.predicate.lemma,
          action.args.filter(arg => arg.role === "time").map(arg => arg.normalized)])).toEqual(
          (i % 2 ? ["rub", "rinse"] : ["crush", "chew"]).map(lemma => [lemma, [i % 2 ? "09:00:00" : "08:00:00"]])
        );
      }
    }
    expect(choices.size).toBe(count);
  }
});

it.each([
  ["Take 1 tablet at 22:00 as needed or take 2 tablets at 23:00.", [true, false], ["", ""]],
  ["Take 1 tablet at 22:00 PRN or take 2 tablets at 23:00.", [true, false], ["", ""]],
  ["Take 1 tablet at 22:00 or take 2 tablets at 23:00 as needed.", [false, true], ["", ""]],
  ["Take 1 tablet at 22:00 as needed for pain or take 2 tablets at 23:00 as needed for nausea.",
    [true, true], ["pain", "nausea"]]
] as const)("retains the original need on its own measured option: %s", (options, needs, reasons) => {
  const parsed = parseSig("Take 3 tablets at 21:00. " + warning + options + " Take 4 tablets at 12:00.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const projection of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const wire = JSON.parse(JSON.stringify(projection));
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0].quantity.value)).toEqual([3, 1, 2, 4]);
    expect(rows.map(row => Boolean(row.asNeeded))).toEqual([false, ...needs, false]);
    expect(rows[0].choice).toBeUndefined();
    expect(rows[3].choice).toBeUndefined();
    expect(rows[0].syntax?.instructionGraph?.actions).toBeFalsy();
    expect(rows[3].syntax?.instructionGraph?.actions).toBeFalsy();
    const group = rows[1].choice!.groupId;
    expect(rows[2].choice!.groupId).toBe(group);
    expect(rows[1].choice!.branchId).not.toBe(rows[2].choice!.branchId);
    for (let i = 0; i < 2; i++) {
      const row = rows[i + 1], time = (22 + i) + ":00:00";
      if (reasons[i]) {
        expect(row.text).toContain("as needed for " + reasons[i]);
        expect(row.text).not.toContain(reasons[1 - i]);
      }
      expect(row.schedule?.recurrence?.clocks).toEqual([time]);
      expect(row.syntax?.instructionGraph?.actions.map(action => [action.predicate.lemma, action.polarity,
        action.args.filter(arg => arg.role === "time").map(arg => arg.normalized)])).toEqual([
        ["crush", "negate", ["08:00:00"]], ["chew", "negate", ["08:00:00"]]
      ]);
      expect(nextDueDoses(wire, { ...query, limit: 3, alternativeChoices: { [group]: row.choice!.branchId } }))
        .toEqual(["12:00:00", "21:00:00", time].map(clock => "2027-01-04T" + clock + "+00:00"));
    }
  }
});
