import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const before = "Take 3 tablets at 21:00. At 08:00, do not crush or chew. ";
const after = " Take 4 tablets at 12:00.";
const registered: ParseOptions = {
  instructionActionMap: {
    redose: { code: "redose", display: "Redose", semanticClass: "administration", procedural: false,
      acceptsAmount: true, definesDose: true, primaryAdministrationHead: true,
      administrationMethod: { system: "urn:clinic:method", code: "local-redose", display: "Redose" } }
  }
};
const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 3 };

const cases = [
  { source: before + "Take 1 tablet at 22:00 if in pain or take 2 tablets at 23:00." + after,
    need: 1, reason: "in pain" },
  { source: before + "Take 1 tablet at 22:00 if in pain and nauseated or take 2 tablets at 23:00." + after,
    need: 1, reason: "in pain and nauseated" },
  { source: before + "Take 1 tablet at 22:00 if in pain or nauseated or take 2 tablets at 23:00." + after,
    need: 1, reason: "in pain or nauseated" },
  { source: before + "Take 1 tablet at 22:00 or take 2 tablets at 23:00 if nauseated." + after,
    need: 2, reason: "nauseated" },
  { source: before + "Take 1 tablet at 22:00 if in pain or redose 2 tablets at 23:00." + after,
    need: 1, reason: "in pain", custom: true },
  { source: "รับประทาน 3 เม็ดเวลา 21:00. เวลา 08:00, ห้ามบดหรือเคี้ยว. " +
      "รับประทาน 1 เม็ดเวลา 22:00 เมื่อจำเป็น หรือรับประทาน 2 เม็ดเวลา 23:00. รับประทาน 4 เม็ดเวลา 12:00.",
    need: 1, reason: "" }
];
it.each(cases)("retains a branch’s compound predicate without absorbing its peer: $source", config => {
  const parsed = parseSig(config.source, config.custom ? registered : undefined);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const projection of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const wire = JSON.parse(JSON.stringify(projection));
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0].quantity.value)).toEqual([3, 1, 2, 4]);
    expect(rows.map(row => row.amounts?.[0].quantity.unit)).toEqual(["tab", "tab", "tab", "tab"]);
    expect(rows.map(row => row.schedule?.recurrence?.clocks)).toEqual([["21:00:00"], ["22:00:00"], ["23:00:00"], ["12:00:00"]]);
    expect(rows.map(row => Boolean(row.asNeeded))).toEqual([false, config.need === 1, config.need === 2, false]);
    expect(rows[0].choice).toBeUndefined();
    expect(rows[3].choice).toBeUndefined();
    expect(rows[0].syntax?.instructionGraph?.actions).toBeFalsy();
    expect(rows[3].syntax?.instructionGraph?.actions).toBeFalsy();
    if (config.reason) {
      expect(rows[config.need].text).toContain(config.reason);
      expect(rows[3 - config.need].text).not.toContain(config.reason);
    }
    if (config.custom) expect(rows[2].method?.coding?.[0].code).toBe("local-redose");
    const group = rows[1].choice!.groupId;
    expect(rows[2].choice!.groupId).toBe(group);
    expect(rows[1].choice!.branchId).not.toBe(rows[2].choice!.branchId);
    for (const index of [1, 2]) {
      const row = rows[index];
      expect(row.syntax?.instructionGraph?.actions.map(action => [action.predicate.lemma, action.polarity,
        action.args.filter(arg => arg.role === "time").map(arg => arg.normalized)])).toEqual([
        ["crush", "negate", ["08:00:00"]], ["chew", "negate", ["08:00:00"]]
      ]);
      expect(nextDueDoses(wire, { ...query, alternativeChoices: { [group]: row.choice!.branchId } }))
        .toEqual(["12:00:00", "21:00:00", row.schedule!.recurrence!.clocks![0]].map(clock => from.slice(0, 11) + clock + "+00:00"));
    }
  }
});

it.each([
  { text: before + "Take 1 tablet at 22:00 on Wednesdays or take 2 tablets at 23:00 on Mondays." + after },
  { text: before + "Take 1 tablet at 22:00 or take 2 tablets at 23:00 on Mondays." + after, open: true },
  { text: before + "Take 1 tablet at 22:00 on Wednesdays or take 2 tablets before dinner on Mondays." + after, meal: true },
  { text: "รับประทาน 3 เม็ดเวลา 21:00. เวลา 08:00, ห้ามบดหรือเคี้ยว. " +
      "รับประทาน 1 เม็ดเวลา 22:00 วันพุธ หรือรับประทาน 2 เม็ดเวลา 23:00 วันจันทร์. รับประทาน 4 เม็ดเวลา 12:00." },
  { text: "Take 3 tablets at 21:00. Take 1 tablet at 22:00 on Wednesdays or take 2 tablets at 23:00 on Mondays." + after,
    noWarning: true }
])("keeps the actual calendar and time together on the selected alternative: $text", config => {
  const parsed = parseSig(config.text);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const projection of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const wire = JSON.parse(JSON.stringify(projection));
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0].quantity.value)).toEqual([3, 1, 2, 4]);
    expect(rows.map(row => row.schedule?.recurrence?.dayOfWeek ?? [])).toEqual([[], config.open ? [] : ["wed"], ["mon"], []]);
    expect(rows.map(row => row.schedule?.recurrence?.clocks ?? []))
      .toEqual([["21:00:00"], ["22:00:00"], config.meal ? [] : ["23:00:00"], ["12:00:00"]]);
    expect(rows.map(row => row.schedule?.recurrence?.anchors ?? [])).toEqual([[], [], config.meal ? ["ACV"] : [], []]);
    expect(rows[0].choice).toBeUndefined();
    expect(rows[3].choice).toBeUndefined();
    expect(rows[0].syntax?.instructionGraph?.actions).toBeFalsy();
    expect(rows[3].syntax?.instructionGraph?.actions).toBeFalsy();
    const group = rows[1].choice!.groupId;
    expect(rows[2].choice!.groupId).toBe(group);
    expect(rows[1].choice!.branchId).not.toBe(rows[2].choice!.branchId);
    const clocks = ["22:00:00", config.meal ? "17:00:00" : "23:00:00"];
    for (const i of [1, 2]) {
      const row = rows[i];
      expect(row.syntax?.instructionGraph?.actions?.map(action => [action.predicate.lemma, action.polarity,
        action.args.filter(arg => arg.role === "time").map(arg => arg.normalized)]) ?? []).toEqual(config.noWarning ? [] : [
        ["crush", "negate", ["08:00:00"]], ["chew", "negate", ["08:00:00"]]
      ]);
      const due = nextDueDoses(wire, { ...query, limit: 8, eventClock: { ACV: "17:00" },
        alternativeChoices: { [group]: row.choice!.branchId } });
      const day = i === 1 && !config.open ? "2027-01-06" : "2027-01-04";
      expect(due.filter(time => time.endsWith(clocks[i - 1] + "+00:00"))[0])
        .toBe(day + "T" + clocks[i - 1] + "+00:00");
      expect(due.some(time => time.endsWith(clocks[2 - i] + "+00:00"))).toBe(false);
      expect(due).toContain("2027-01-04T12:00:00+00:00");
      expect(due).toContain("2027-01-04T21:00:00+00:00");
    }
  }
});
