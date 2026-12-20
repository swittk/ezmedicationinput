import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const before = "Take 3 tablets at 19:00. At 08:00, do not crush or chew. ";
const after = ". Take 4 tablets at 12:00.";
const beforeThai = "รับประทาน 3 เม็ดเวลา 19:00. เวลา 08:00, ห้ามบดหรือเคี้ยว. ";
const afterThai = ". รับประทาน 4 เม็ดเวลา 12:00.";
const registered: ParseOptions = {
  instructionActionMap: {
    redose: { code: "redose", display: "Redose", semanticClass: "administration", procedural: false,
      acceptsAmount: true, definesDose: true, primaryAdministrationHead: true,
      administrationMethod: { system: "urn:clinic:method", code: "local-redose", display: "Redose" } }
  }
};
const cases = [
  { text: "Take 1 tablet at 20:00 on Mondays and Wednesdays or take 2 tablets at 21:00", days: [["mon", "wed"], []] },
  { text: "Take 1 tablet at 20:00 or take 2 tablets at 21:00 on Mondays and Wednesdays", days: [[], ["mon", "wed"]] },
  { text: "Take 1 tablet at 20:00 on Mondays and Wednesdays and Fridays or take 2 tablets at 21:00 on Tuesdays and Thursdays",
    days: [["mon", "wed", "fri"], ["tue", "thu"]] },
  { text: "Take 1 tablet at 20:00 on Mondays and Wednesdays or take 2 tablets at 21:00 only if dizzy",
    days: [["mon", "wed"], []], guarded: true },
  { text: "Take 1 tablet at 20:00 on Mondays and Wednesdays or redose 2 tablets at 21:00",
    days: [["mon", "wed"], []], custom: true },
  { text: "รับประทาน 1 เม็ดเวลา 20:00 หรือรับประทาน 2 เม็ดเวลา 21:00 วันอังคาร และ วันพฤหัสบดี",
    days: [[], ["tue", "thu"]], thai: true },
  { text: "Take 1 tablet at 20:00 Mondays and Wednesdays or take 2 tablets at 21:00", days: [["mon", "wed"], []] },
  { text: "Take 1 tablet at 20:00 Mondays and Wednesdays or take 2 tablets at 21:00 Tuesdays and Thursdays",
    days: [["mon", "wed"], ["tue", "thu"]] },
  { text: "Take 1 tablet at 20:00 Mondays and Wednesdays or take 2 tablets at 21:00 on Fridays",
    days: [["mon", "wed"], ["fri"]] },
  { text: "Take 1 tablet at 20:00 Mondays and Wednesdays or take 2 tablets at 21:00 unless dizzy",
    days: [["mon", "wed"], []], except: true },
  { text: "รับประทาน 1 เม็ดเวลา 20:00 วันจันทร์ และ วันพุธ หรือรับประทาน 2 เม็ดเวลา 21:00",
    days: [["mon", "wed"], []], thai: true },
  { text: "รับประทาน 1 เม็ดเวลา 20:00 วันจันทร์และวันพุธ หรือรับประทาน 2 เม็ดเวลา 21:00",
    days: [["mon", "wed"], []], thai: true },
  { text: "รับประทาน 1 เม็ดเวลา 20:00 วันจันทร์ และ วันพุธ หรือรับประทาน 2 เม็ดเวลา 21:00 วันอังคาร และ วันพฤหัสบดี",
    days: [["mon", "wed"], ["tue", "thu"]], thai: true },
  { text: "รับประทาน 1 เม็ดเวลา 20:00 วันจันทร์และวันพุธ หรือรับประทาน 2 เม็ดเวลา 21:00 เว้นแต่เวียนศีรษะ",
    days: [["mon", "wed"], []], thai: true, except: true }
];

it.each(cases)("keeps a complete local calendar inside its own alternative: $text", config => {
  const source = (config.thai ? beforeThai : before) + config.text + (config.thai ? afterThai : after);
  const parsed = parseSig(source, config.custom ? registered : undefined);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const monday = "2027-01-04", from = monday + "T00:00:00Z";
  for (const projection of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const wire = JSON.parse(JSON.stringify(projection));
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts[0].quantity)).toEqual([3, 1, 2, 4].map(value =>
      expect.objectContaining({ value, unit: "tab" })));
    expect(rows.map(row => row.schedule?.recurrence?.clocks))
      .toEqual([["19:00:00"], ["20:00:00"], ["21:00:00"], ["12:00:00"]]);
    expect(rows.map(row => row.schedule?.recurrence?.dayOfWeek ?? [])).toEqual([[], ...config.days, []]);
    expect(rows.map(row => row.predicate?.kind)).toEqual([undefined, undefined, config.except ? "not" : config.guarded ? "state" : undefined, undefined]);
    expect(rows[0].choice).toBeUndefined();
    expect(rows[0].syntax?.instructionGraph?.actions).toBeFalsy();
    expect(rows[3].choice).toBeUndefined();
    expect(rows[3].syntax?.instructionGraph?.actions).toBeFalsy();
    if (config.custom) expect(rows[2].method?.coding?.[0].code).toBe("local-redose");
    const group = rows[1].choice!.groupId;
    expect(rows[2].choice!.groupId).toBe(group);
    expect(rows[1].choice!.branchId).not.toBe(rows[2].choice!.branchId);
    for (let i = 1; i <= 2; i++) {
      const row = rows[i], clock = row.schedule!.recurrence!.clocks![0];
      expect(row.syntax?.instructionGraph?.actions.map(action => [action.predicate.lemma, action.polarity,
        action.args.filter(arg => arg.role === "time").map(arg => arg.normalized)])).toEqual([
        ["crush", "negate", ["08:00:00"]], ["chew", "negate", ["08:00:00"]]
      ]);
      const weekday = config.days[i - 1][0];
      const day = weekday === "tue" ? "2027-01-05" : weekday === "fri" ? "2027-01-08" : monday;
      const due = nextDueDoses(wire, { from, orderedAt: from, timeZone: "UTC", limit: 13,
        alternativeChoices: { [group]: row.choice!.branchId }, evaluateCondition: () => true });
      expect(due.find(time => time.slice(11, 19) === clock)).toBe(day + "T" + clock + "+00:00");
      expect(due.some(time => time.slice(11, 19) === rows[3 - i].schedule?.recurrence?.clocks?.[0])).toBe(false);
      expect(due).toContain(monday + "T12:00:00+00:00");
      expect(due).toContain(monday + "T19:00:00+00:00");
    }
  }
});
