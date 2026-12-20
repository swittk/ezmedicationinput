import { expect, it } from "vitest";
import {
  evaluateMedicationCondition, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages,
  type ParseOptions
} from "../src";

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

const sbp = { kind: "measurement", name: "sbp", operation: "gt", value: 100 };
const hr = { kind: "measurement", name: "hr", operation: "gt", value: 65 };
const dizzy = { kind: "state", name: "dizzy", expected: true };
const nauseated = { kind: "state", name: "nauseated", expected: true };
type Observed = Record<string, number | boolean>;
interface BranchCase {
  reading: string;
  predicates: [object | undefined, object | undefined];
  trueFacts: Observed;
  falseFacts: Observed;
  thai?: true;
  custom?: true;
}
const cases: BranchCase[] = [
  { reading: "Take 1 tablet at 20:00 only if systolic BP is over 100 or take 2 tablets at 21:00",
    predicates: [sbp, undefined], trueFacts: { sbp: 101 }, falseFacts: { sbp: 100 } },
  { reading: "Take 1 tablet at 20:00 if systolic BP is over 100 or take 2 tablets at 21:00",
    predicates: [sbp, undefined], trueFacts: { sbp: 101 }, falseFacts: { sbp: 100 } },
  { reading: "Take 1 tablet at 20:00 unless dizzy or take 2 tablets at 21:00",
    predicates: [{ kind: "not", condition: dizzy }, undefined], trueFacts: { dizzy: false }, falseFacts: { dizzy: true } },
  { reading: "Take 1 tablet at 20:00 or take 2 tablets at 21:00 only if nauseated",
    predicates: [undefined, nauseated], trueFacts: { nauseated: true }, falseFacts: { nauseated: false } },
  { reading: "Take 1 tablet at 20:00 only if HR > 65 or redose 2 tablets at 21:00 only if SBP > 100",
    predicates: [hr, sbp], trueFacts: { hr: 66, sbp: 101 }, falseFacts: { hr: 65, sbp: 100 }, custom: true },
  { reading: "Take 1 tablet at 20:00 only if nauseated and dizzy or take 2 tablets at 21:00",
    predicates: [{ kind: "all", conditions: [nauseated, dizzy] }, undefined],
    trueFacts: { nauseated: true, dizzy: true }, falseFacts: { nauseated: true, dizzy: false } },
  { reading: "Take 1 tablet at 20:00 only if nauseated or dizzy or take 2 tablets at 21:00",
    predicates: [{ kind: "any", conditions: [nauseated, dizzy] }, undefined],
    trueFacts: { nauseated: false, dizzy: true }, falseFacts: { nauseated: false, dizzy: false } },
  { reading: "รับประทาน 1 เม็ดเวลา 20:00 ถ้าความดันตัวบนมากกว่า 100 หรือรับประทาน 2 เม็ดเวลา 21:00",
    predicates: [sbp, undefined], trueFacts: { sbp: 101 }, falseFacts: { sbp: 100 }, thai: true },
  { reading: "รับประทาน 1 เม็ดเวลา 20:00 เว้นแต่เวียนศีรษะ หรือรับประทาน 2 เม็ดเวลา 21:00",
    predicates: [{ kind: "not", condition: { ...dizzy, name: "เวียนศีรษะ", finding: { code: "404640003" } } }, undefined],
    trueFacts: { เวียนศีรษะ: false }, falseFacts: { เวียนศีรษะ: true }, thai: true }
];

it.each(cases)("keeps an exact restrictive predicate on its own choice operand: $reading", config => {
  const source = (config.thai ? beforeThai : before) + config.reading + (config.thai ? afterThai : after);
  const parsed = parseSig(source, config.custom ? registered : undefined);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const day = "2027-01-04", from = day + "T00:00:00Z";
  for (const projection of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const wire = JSON.parse(JSON.stringify(projection));
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts[0].quantity)).toEqual([3, 1, 2, 4].map(value =>
      expect.objectContaining({ value, unit: "tab" })));
    expect(rows.map(row => row.schedule?.recurrence?.clocks))
      .toEqual([["19:00:00"], ["20:00:00"], ["21:00:00"], ["12:00:00"]]);
    expect(rows.map(row => Boolean(row.asNeeded))).toEqual([false, false, false, false]);
    expect(rows[0].choice).toBeUndefined();
    expect(rows[0].predicate).toBeUndefined();
    expect(rows[0].syntax?.instructionGraph?.actions).toBeFalsy();
    expect(rows[3].choice).toBeUndefined();
    expect(rows[3].predicate).toBeUndefined();
    expect(rows[3].syntax?.instructionGraph?.actions).toBeFalsy();
    if (config.custom) expect(rows[2].method?.coding?.[0].code).toBe("local-redose");
    const group = rows[1].choice!.groupId;
    expect(rows[2].choice!.groupId).toBe(group);
    expect(rows[1].choice!.branchId).not.toBe(rows[2].choice!.branchId);
    for (let i = 1; i <= 2; i++) {
      const row = rows[i], predicate = config.predicates[i - 1];
      if (predicate) expect(row.predicate).toMatchObject(predicate);
      else expect(row.predicate).toBeUndefined();
      expect(row.syntax?.instructionGraph?.actions.map(action => [action.predicate.lemma, action.polarity,
        action.args.filter(arg => arg.role === "time").map(arg => arg.normalized)])).toEqual([
        ["crush", "negate", ["08:00:00"]], ["chew", "negate", ["08:00:00"]]
      ]);
      for (const [facts, include] of [[config.trueFacts, true], [config.falseFacts, !predicate], [{}, !predicate]] as const) {
        const due = nextDueDoses(wire, { from, orderedAt: from, timeZone: "UTC", limit: 3,
          alternativeChoices: { [group]: row.choice!.branchId },
          evaluateCondition: cond => evaluateMedicationCondition(cond, facts) });
        const clocks = include ? ["12:00:00", "19:00:00", row.schedule!.recurrence!.clocks![0]] : ["12:00:00", "19:00:00"];
        expect(due.filter(time => time.slice(0, 10) === day)).toEqual(clocks.map(clock => day + "T" + clock + "+00:00"));
      }
    }
  }
});
