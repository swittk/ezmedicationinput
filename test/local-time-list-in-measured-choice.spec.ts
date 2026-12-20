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

const twice = { clocks: ["20:00:00", "22:00:00"], actual: ["20:00:00", "22:00:00"] };
const night = { clocks: ["21:00:00"], actual: ["21:00:00"] };
const afterMeal = { anchors: ["PCD", "PCV"], actual: ["13:15:00", "18:15:00"] };
const beforeMeal = { anchors: ["ACM", "ACV"], actual: ["08:00:00", "17:00:00"] };
const displaced = { anchors: ["ACM", "ACV"], offset: 30, actual: ["07:30:00", "16:30:00"] };
const cases = [
  { text: "Take 1 tablet at 20:00 and 22:00 or take 2 tablets at 21:00", terms: [twice, night] },
  { text: "Take 1 tablet at 20:00 or take 2 tablets at 21:00 and 23:00",
    terms: [{ clocks: ["20:00:00"], actual: ["20:00:00"] }, { clocks: ["21:00:00", "23:00:00"], actual: ["21:00:00", "23:00:00"] }] },
  { text: "Take 1 tablet at 20:00 and 22:00 and 23:00 or take 2 tablets at 21:00",
    terms: [{ clocks: ["20:00:00", "22:00:00", "23:00:00"], actual: ["20:00:00", "22:00:00", "23:00:00"] }, night] },
  { text: "Take 1 tablet before breakfast and dinner or take 2 tablets at 21:00", terms: [beforeMeal, night] },
  { text: "Take 1 tablet before breakfast and dinner or take 2 tablets after lunch and supper", terms: [beforeMeal, afterMeal] },
  { text: "Take 1 tablet 30 minutes before breakfast and dinner or take 2 tablets at 21:00", terms: [displaced, night] },
  { text: "Take 1 tablet 30 minutes before breakfast and dinner or take 2 tablets after lunch and dinner", terms: [displaced, afterMeal] },
  { text: "Take 1 tablet at 20:00 and 22:00 or redose 2 tablets before breakfast and dinner", terms: [twice, beforeMeal], custom: true },
  { text: "Take 1 tablet at 20:00 and 22:00 or take 2 tablets at 21:00 only if dizzy", terms: [twice, night], guarded: true },
  { text: "รับประทาน 1 เม็ดเวลา 20:00 และ 22:00 หรือรับประทาน 2 เม็ดเวลา 21:00", terms: [twice, night], thai: true },
  { text: "Take 1 tablet before breakfast and before dinner or take 2 tablets at 21:00", terms: [beforeMeal, night] },
  { text: "Take 1 tablet before breakfast and after dinner or take 2 tablets at 21:00",
    terms: [{ anchors: ["ACM", "PCV"], actual: ["08:00:00", "18:15:00"] }, night] },
  { text: "Take 1 tablet before breakfast and before lunch and after dinner or take 2 tablets at 21:00",
    terms: [{ anchors: ["ACM", "ACD", "PCV"], actual: ["08:00:00", "11:00:00", "18:15:00"] }, night] },
  { text: "Take 1 tablet at 20:00 or take 2 tablets after breakfast and before dinner",
    terms: [{ clocks: ["20:00:00"], actual: ["20:00:00"] }, { anchors: ["PCM", "ACV"], actual: ["09:15:00", "17:00:00"] }] },
  { text: "Take 1 tablet at 20:00 or redose 2 tablets after lunch and before dinner",
    terms: [{ clocks: ["20:00:00"], actual: ["20:00:00"] }, { anchors: ["PCD", "ACV"], actual: ["13:15:00", "17:00:00"] }], custom: true },
  { text: "Take 1 tablet before breakfast and after dinner or take 2 tablets after lunch and before dinner",
    terms: [{ anchors: ["ACM", "PCV"], actual: ["08:00:00", "18:15:00"] },
      { anchors: ["PCD", "ACV"], actual: ["13:15:00", "17:00:00"] }] },
  { text: "Take 1 tablet after breakfast and before dinner or take 2 tablets at 21:00 only if dizzy",
    terms: [{ anchors: ["PCM", "ACV"], actual: ["09:15:00", "17:00:00"] }, night], guarded: true },
  { text: "Take 1 tablet at 20:00 and after dinner or take 2 tablets at 21:00",
    terms: [{ clocks: ["20:00:00"], anchors: ["PCV"], actual: ["18:15:00", "20:00:00"] }, night] },
  { text: "Take 1 tablet before breakfast and at 20:00 or take 2 tablets before dinner and at 21:00",
    terms: [{ clocks: ["20:00:00"], anchors: ["ACM"], actual: ["08:00:00", "20:00:00"] },
      { clocks: ["21:00:00"], anchors: ["ACV"], actual: ["17:00:00", "21:00:00"] }] },
  { text: "Take 1 tablet before dinner and at 20:00 or redose 2 tablets at 21:00 and after lunch",
    terms: [{ clocks: ["20:00:00"], anchors: ["ACV"], actual: ["17:00:00", "20:00:00"] },
      { clocks: ["21:00:00"], anchors: ["PCD"], actual: ["13:15:00", "21:00:00"] }], custom: true },
  { text: "Take 1 tablet before breakfast and at 20:00 or take 2 tablets at 21:00 only if dizzy",
    terms: [{ clocks: ["20:00:00"], anchors: ["ACM"], actual: ["08:00:00", "20:00:00"] }, night], guarded: true },
  { text: "รับประทาน 1 เม็ดเวลา 20:00 และก่อนนอน หรือรับประทาน 2 เม็ดเวลา 21:00",
    terms: [{ clocks: ["20:00:00"], anchors: ["HS"], actual: ["20:00:00", "22:30:00"] }, night], thai: true },
  { text: "รับประทาน 1 เม็ดเวลา 20:00 และก่อนอาหารเช้า หรือรับประทาน 2 เม็ดเวลา 21:00 และก่อนนอน",
    terms: [{ clocks: ["20:00:00"], anchors: ["ACM"], actual: ["08:00:00", "20:00:00"] },
      { clocks: ["21:00:00"], anchors: ["HS"], actual: ["21:00:00", "22:30:00"] }], thai: true },
  { text: "Take 1 tablet at 20:00 or take 2 tablets at 21:00 and after dinner",
    terms: [{ clocks: ["20:00:00"], actual: ["20:00:00"] },
      { clocks: ["21:00:00"], anchors: ["PCV"], actual: ["18:15:00", "21:00:00"] }] }
];

it.each(cases)("keeps original time daughters jointly inside one selected measured operand: $text", config => {
  const source = (config.thai ? beforeThai : before) + config.text + (config.thai ? afterThai : after);
  const parsed = parseSig(source, config.custom ? registered : undefined);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const day = "2027-01-04", from = day + "T00:00:00Z";
  const eventClock = { ACM: "08:00", ACD: "11:00", ACV: "17:00", PCM: "09:15", PCD: "13:15", PCV: "18:15", HS: "22:30" };
  for (const projection of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const wire = JSON.parse(JSON.stringify(projection));
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts[0].quantity)).toEqual([3, 1, 2, 4].map(value =>
      expect.objectContaining({ value, unit: "tab" })));
    expect(rows[0].choice).toBeUndefined();
    expect(rows[0].schedule?.recurrence?.clocks).toEqual(["19:00:00"]);
    expect(rows[0].syntax?.instructionGraph?.actions).toBeFalsy();
    expect(rows[3].choice).toBeUndefined();
    expect(rows[3].schedule?.recurrence?.clocks).toEqual(["12:00:00"]);
    expect(rows[3].syntax?.instructionGraph?.actions).toBeFalsy();
    expect(rows.map(row => row.predicate?.kind)).toEqual([undefined, undefined, config.guarded ? "state" : undefined, undefined]);
    if (config.custom) expect(rows[2].method?.coding?.[0].code).toBe("local-redose");
    const group = rows[1].choice!.groupId;
    expect(rows[2].choice!.groupId).toBe(group);
    expect(rows[1].choice!.branchId).not.toBe(rows[2].choice!.branchId);
    for (let i = 1; i <= 2; i++) {
      const row = rows[i], timing = row.schedule?.recurrence, term = config.terms[i - 1];
      expect(timing?.clocks).toEqual("clocks" in term ? term.clocks : undefined);
      expect(timing?.anchors).toEqual("anchors" in term ? term.anchors : undefined);
      expect(timing?.offset).toEqual("offset" in term ? term.offset : undefined);
      expect(row.syntax?.instructionGraph?.actions.map(action => [action.predicate.lemma, action.polarity,
        action.args.filter(arg => arg.role === "time").map(arg => arg.normalized)])).toEqual([
        ["crush", "negate", ["08:00:00"]], ["chew", "negate", ["08:00:00"]]
      ]);
      const query = { from, orderedAt: from, timeZone: "UTC", limit: 6, eventClock,
        alternativeChoices: { [group]: row.choice!.branchId } };
      const due = nextDueDoses(wire, { ...query, evaluateCondition: () => true });
      const dayClocks = ["12:00:00", "19:00:00", ...term.actual].sort();
      expect(due.filter(time => time.startsWith(day))).toEqual(dayClocks.map(clock => day + "T" + clock + "+00:00"));
      if (config.guarded && i === 2) {
        const denied = nextDueDoses(wire, { ...query, evaluateCondition: () => false });
        expect(denied.filter(time => time.startsWith(day))).toEqual([
          day + "T12:00:00+00:00", day + "T19:00:00+00:00"
        ]);
      }
    }
  }
});
