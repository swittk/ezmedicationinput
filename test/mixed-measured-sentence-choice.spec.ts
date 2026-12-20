import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const english = ["Take 6 tablets at 06:00. At 08:00, do not crush or chew. ", ". Take 7 tablets at 12:00."];
const thai = ["รับประทาน 6 เม็ดเวลา 06:00. เวลา 08:00, ห้ามบดหรือเคี้ยว. ", ". รับประทาน 7 เม็ดเวลา 12:00."];
const local: ParseOptions = { instructionActionMap: {
  redose: { code: "redose", display: "Redose", semanticClass: "administration", procedural: false,
    acceptsAmount: true, definesDose: true, primaryAdministrationHead: true,
    administrationMethod: { system: "urn:clinic:method", code: "local-redose", display: "Redose" } }
} };

const cases = [
  { body: "Take 1 tablet at 20:00 and take 2 tablets at 21:00 or take 3 tablets at 22:00",
    branches: [0, 0, 1], times: ["20:00", "21:00", "22:00"] },
  { body: "Take 1 tablet at 20:00 or take 2 tablets at 21:00 and take 3 tablets at 22:00",
    branches: [0, 1, -1], times: ["20:00", "21:00", "22:00"] },
  { body: "Take 1 tablet at 20:00 and take 2 tablets at 21:00 or take 3 tablets at 22:00 and take 4 tablets at 23:00",
    branches: [0, 0, 1, -1], times: ["20:00", "21:00", "22:00", "23:00"] },
  { body: "Take 1 tablet at 20:00 and take 2 tablets at 21:00 or take 3 tablets at 22:00 or take 4 tablets at 23:00",
    branches: [0, 0, 1, 2], times: ["20:00", "21:00", "22:00", "23:00"] },
  { body: "Take 1 tablet at 20:00 and take 2 tablets at 21:00 only if dizzy or take 3 tablets at 22:00",
    branches: [0, 0, 1], times: ["20:00", "21:00", "22:00"], guarded: 1 },
  { body: "Take 1 tablet at 20:00 or take 2 tablets at 21:00 and take 3 tablets at 22:00 only if dizzy",
    branches: [0, 1, -1], times: ["20:00", "21:00", "22:00"], guarded: 2 },
  { body: "Take 1 tablet before breakfast and take 2 tablets at 21:00 or redose 3 tablets at 22:00",
    branches: [0, 0, 1], times: ["08:00", "21:00", "22:00"], config: local },
  { body: "รับประทาน 1 เม็ดเวลา 20:00 และรับประทาน 2 เม็ดเวลา 21:00 หรือรับประทาน 3 เม็ดเวลา 22:00",
    branches: [0, 0, 1], times: ["20:00", "21:00", "22:00"], thai: true }
];

it.each(cases)("preserves the native grouping and selected due times of $body within separate signed and dose scopes", c => {
  const [prefix, suffix] = c.thai ? thai : english;
  const standalone = parseSig(c.body, c.config);
  const parsed = parseSig(prefix + c.body + suffix, c.config);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const day = "2027-01-04", from = day + "T00:00:00Z";
  const original = importCanonicalCourse(standalone.meta.canonical.course!).stages.flatMap(stage => stage.administrations);
  for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const wire = JSON.parse(JSON.stringify(value));
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    const choice = rows.slice(1, -1);
    expect(rows.map(row => row.amounts[0].quantity)).toEqual([6, ...c.times.map((_, i) => i + 1), 7].map(value =>
      expect.objectContaining({ value, unit: "tab" })));
    expect(rows[0].choice ?? rows[rows.length - 1].choice).toBeUndefined();
    expect(rows[0].syntax?.instructionGraph?.actions ?? rows[rows.length - 1].syntax?.instructionGraph?.actions).toBeFalsy();
    const group = choice[0].choice!.groupId, ids = [...new Set(choice.flatMap(row => row.choice ? [row.choice.branchId] : []))];
    expect(choice.map(row => row.choice ? ids.indexOf(row.choice.branchId) : -1)).toEqual(c.branches);
    for (let i = 0; i < choice.length; i++) {
      const row = choice[i];
      expect(row.choice?.groupId ?? group).toBe(group);
      expect(row.schedule?.recurrence?.clocks).toEqual(original[i].schedule?.recurrence?.clocks);
      expect(row.schedule?.recurrence?.anchors).toEqual(original[i].schedule?.recurrence?.anchors);
      expect(row.predicate?.kind).toBe(c.guarded === i ? "state" : undefined);
      expect(row.syntax?.instructionGraph?.actions.map(action => [action.predicate.lemma, action.polarity,
        action.args.filter(arg => arg.role === "time").map(arg => arg.normalized)])).toEqual([
        ["crush", "negate", ["08:00:00"]], ["chew", "negate", ["08:00:00"]]
      ]);
    }
    if (c.config) expect(choice[2].method?.coding?.[0].code).toBe("local-redose");
    for (let branch = 0; branch < ids.length; branch++) for (const admitted of [true, false]) {
      const expected = ["06:00", "12:00"];
      for (let i = 0; i < c.times.length; i++)
        if ((c.branches[i] === branch || c.branches[i] === -1) && (admitted || c.guarded !== i)) expected.push(c.times[i]);
      const due = nextDueDoses(wire, { from, orderedAt: from, timeZone: "UTC", limit: 12, eventClock: { ACM: "08:00" },
        alternativeChoices: { [group]: ids[branch] }, evaluateCondition: () => admitted });
      expect(due.filter(time => time.startsWith(day))).toEqual(expected.sort().map(clock => day + "T" + clock + ":00+00:00"));
    }
  }
});
