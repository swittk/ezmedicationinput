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
