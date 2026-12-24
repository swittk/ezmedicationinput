import { expect, it } from "vitest";
import {
  calculateTotalUnits, evaluateMedicationCondition, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages
} from "../src";
import { FhirPeriodUnit, type MedicationConditionEvaluator } from "../src/types";

const week = {
  from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC",
  limit: 2, durationValue: 7, durationUnit: FhirPeriodUnit.Day, eventClock: { MORN: "07:15", EVE: "19:45" }
};
// These sources spell a numeric cadence. A site may separately allocate
// the same positions to an explicitly coded BID.
const grid = { frequencyDefaults: { byFrequency: { "freq:2/d": ["07:15", "19:45"] }, byCode: { BID: ["07:15", "19:45"] } } };
const until = "2027-01-11";

function views(source: string) {
  const p = parseSig(source);
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course), toFhirR5Dosages(p.fhirNext)]
    .map(x => JSON.parse(JSON.stringify(x)) as typeof x);
}

type Input = ReturnType<typeof views>[number];

function branches(dosage: Input) {
  const members = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
  const choices = members.flatMap(m => m.choice ? [m.choice] : []);
  expect(new Set(choices.map(c => c.groupId)).size).toBe(1);
  const ids = Array.from(new Set(choices.map(c => c.branchId)));
  expect(ids).toHaveLength(2);
  const options = { ...week, ...grid };
  for (const read of [
    () => nextDueDoses(dosage, options), () => nextDueDosesDetailed(dosage, options),
    () => calculateTotalUnits({ dosage, ...options })
  ]) expect(read).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
  return ids.map(id => ({ ...grid, alternativeChoices: { [choices[0].groupId]: id } }));
}

type Observation = "active" | "inactive" | "unknown" | "omitted";
const states: Observation[] = ["active", "inactive", "unknown", "omitted"];

function run(dosage: Input, mode: Observation, options: Partial<ReturnType<typeof branches>[number]>) {
  const before = JSON.stringify(dosage);
  const consulted: string[] = [];
  const evaluateCondition: MedicationConditionEvaluator = (condition, at) => {
    const current = at < until;
    if (current) consulted.push(at.slice(8, 16));
    const active = current && mode === "active";
    return evaluateMedicationCondition(condition, current && mode === "unknown" ? {} : {
      pulse: active ? 50 : 65, ชีพจร: active ? 50 : 65, dizzy: active, เวียนศีรษะ: active
    });
  };
  const q = { ...week, ...options, ...(mode === "omitted" ? {} : { evaluateCondition }) };
  const due = nextDueDoses(dosage, q);
  expect(nextDueDosesDetailed(dosage, q).map(d => d.time)).toEqual(due);
  const { totalUnits, quantityKind } = calculateTotalUnits({ dosage, ...q });
  expect(JSON.stringify(dosage)).toBe(before);
  return { totalUnits, quantityKind, consulted, due: due.filter(at => at < until).map(at => at.slice(8, 16)) };
}

it("evaluates only the morning of the chosen weekday with the supplied allocation", () => {
  for (const [source, amount] of [
    ["Take 1 tablet twice daily on Tuesdays or Thursdays, hold the morning dose on Tuesday if dizzy.", 1],
    ["รับประทาน 2 แคปซูล วันละ 2 ครั้ง วันอังคารหรือวันพฤหัสบดี งดยามื้อเช้าวันอังคารถ้าเวียนศีรษะ", 2]
  ] as const) for (const input of views(source)) {
    const [tue, thu] = branches(input);
    for (const mode of states) {
      const withheld = mode === "active" || mode === "unknown";
      const result = run(input, mode, tue);
      expect(result.due).toEqual(withheld ? ["05T19:45"] : ["05T07:15", "05T19:45"]);
      expect(result.totalUnits).toBe(withheld ? amount : amount * 2);
      expect(result.quantityKind).toBe(mode === "omitted" ? "maximum" : "scheduled");
      expect(Array.from(new Set(result.consulted))).toEqual(mode === "omitted" ? [] : ["05T07:15"]);
      expect(run(input, mode, thu)).toEqual({
        due: ["07T07:15", "07T19:45"], totalUnits: amount * 2, quantityKind: "scheduled", consulted: []
      });
    }
  }
});

it("applies a conditional pair to both Tuesday positions without consulting Thursday", () => {
  const source = "Take 2 capsules twice daily on Tuesdays or Thursdays, hold both doses on Tuesday if dizzy.";
  for (const input of views(source)) {
    const [tue, thu] = branches(input);
    const results = states.map(mode => run(input, mode, tue));
    expect(results.map(r => r.totalUnits)).toEqual([0, 4, 0, 4]);
    expect(results[0].due).toEqual([]);
    expect(results[1].due).toEqual(["05T07:15", "05T19:45"]);
    expect(Array.from(new Set(results[0].consulted))).toEqual(["05T07:15", "05T19:45"]);
    expect(results[3].quantityKind).toBe("maximum");
    expect(run(input, "active", thu)).toEqual({
      due: ["07T07:15", "07T19:45"], totalUnits: 4, quantityKind: "scheduled", consulted: []
    });
  }
});

it("keeps the inclusive calendar on the dose while applying the guard only on Tuesday", () => {
  for (const [target, expected] of [["the morning dose", 3], ["both doses", 2]] as const) {
    const source = "Take 1 tablet twice daily on Tuesdays and Thursdays, hold " + target + " on Tuesday if dizzy.";
    for (const input of views(source)) {
      const results = states.map(mode => run(input, mode, grid));
      expect(results.map(r => r.totalUnits)).toEqual([expected, 4, expected, 4]);
      expect(results[3].quantityKind).toBe("maximum");
      expect(results[0].consulted.every(time => time.startsWith("05T"))).toBe(true);
    }
  }
});

it("observes a Friday pulse guard at the actual Friday clock and preserves the Monday event", () => {
  const source = "Take 1 tablet in the morning on Monday and at 08:00 on Friday. Hold on Friday if pulse <60.";
  for (const input of views(source)) {
    const results = states.map(mode => run(input, mode, {}));
    expect(results.map(r => r.totalUnits)).toEqual([1, 2, 1, 2]);
    expect(results.map(r => r.due)).toEqual([
      ["04T07:15"], ["04T07:15", "08T08:00"], ["04T07:15"], ["04T07:15", "08T08:00"]
    ]);
    expect(Array.from(new Set(results[0].consulted))).toEqual(["08T08:00"]);
    expect(results[3].quantityKind).toBe("maximum");
  }
});

it("retains the other scheduled days when the Friday measurement cannot authorize that dose", () => {
  for (const [source, total] of [
    ["Take 1 tablet daily. Hold on Friday if pulse <60.", 7],
    ["รับประทาน 1 เม็ด วันละครั้ง วันจันทร์และวันศุกร์ งดยาวันศุกร์ถ้าชีพจรต่ำกว่า 60", 2]
  ] as const) for (const input of views(source)) {
    const results = states.map(mode => run(input, mode, {}));
    expect(results.map(r => r.totalUnits)).toEqual([total - 1, total, total - 1, total]);
    expect(results[3].quantityKind).toBe("maximum");
    expect(results[0].consulted.length).toBeGreaterThan(0);
    expect(results[0].consulted.every(time => time.startsWith("08T"))).toBe(true);
  }
});

function callsByBranch(input: Input) {
  return importCanonicalCourse(input).stages[0].administrations.map(m =>
    m.syntax?.instructionGraph?.actions.filter(a => a.predicate.lemma === "call").length ?? 0);
}

it("keeps an independent call while evaluating the actual Tuesday morning or evening position", () => {
  for (const [source, remaining] of [
    ["Take 1 tablet twice daily on Tuesdays or Thursdays. Hold the morning dose on Tuesday if dizzy. Call your doctor.", "05T19:45"],
    ["Take 1 tablet twice daily on Tuesdays or Thursdays. Hold the evening dose on Tuesday if dizzy. Call your doctor.", "05T07:15"],
    ["รับประทาน 1 เม็ด วันละ 2 ครั้ง วันอังคารหรือวันพฤหัสบดี งดยามื้อเช้าวันอังคารถ้าเวียนศีรษะ. โทรหาแพทย์", "05T19:45"]
  ] as const) for (const input of views(source)) {
    const [tue, thu] = branches(input);
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members[0].conditionTarget?.excludedWeekdays).toEqual(["tue"]);
    expect(members[1].conditionTarget).toBeUndefined();
    const calls=members.filter(m=>m.syntax?.instructionGraph?.actions.some(a=>a.predicate.lemma==="call"));
    expect(calls).toHaveLength(1);expect(calls[0].choice).toBeUndefined();
    expect(calls[0].syntax?.instructionGraph?.relations?.some(r=>r.kind==="if")??false).toBe(false);
    const results = states.map(mode => run(input, mode, tue));
    expect(results.map(r => r.totalUnits)).toEqual([1, 2, 1, 2]);
    expect(results[0].due).toEqual([remaining]);
    expect(results[1].due).toEqual(["05T07:15", "05T19:45"]);
    expect(results[3].quantityKind).toBe("maximum");
    expect(run(input, "active", thu)).toEqual({
      due: ["07T07:15", "07T19:45"], totalUnits: 2, quantityKind: "scheduled", consulted: []
    });
  }
});

it("retains a call under the same fronted guard as its withholding instruction", () => {
  for (const source of [
    "Take 1 tablet twice daily on Tuesdays or Thursdays. If dizzy, hold the morning dose on Tuesday and call your doctor.",
    "รับประทาน 1 เม็ด วันละ 2 ครั้ง วันอังคารหรือวันพฤหัสบดี ถ้าเวียนศีรษะให้งดยามื้อเช้าวันอังคารและโทรหาแพทย์"
  ]) for (const input of views(source)) {
    const [tue, thu] = branches(input);
    expect(callsByBranch(input)).toEqual([1, 0]);
    expect(run(input, "active", tue).due).toEqual(["05T19:45"]);
    expect(run(input, "inactive", tue).due).toEqual(["05T07:15", "05T19:45"]);
    expect(run(input, "active", thu).consulted).toEqual([]);
  }
});

it("leaves a fronted Thursday condition on its own measured branch and both original directives", () => {
  const source = "Take 1 tablet twice daily on Tuesdays or Thursdays. If pulse <60, hold the evening dose on Thursday and call your doctor.";
  for (const input of views(source)) {
    const [tue, thu] = branches(input);
    expect(callsByBranch(input)).toEqual([0, 1]);
    expect(run(input, "active", tue).consulted).toEqual([]);
    expect(run(input, "active", thu).due).toEqual(["07T07:15"]);
    expect(run(input, "inactive", thu).due).toEqual(["07T07:15", "07T19:45"]);
  }
});

it.each(["the morning dose", "both doses"])("keeps a conditional hold on %s local across choice order and punctuation", target => {
  for (const reversed of [false, true]) for (const stop of ["", "."]) {
    const days = reversed ? "Thursdays or Tuesdays" : "Tuesdays or Thursdays";
    const source = `Take 2 capsules twice daily on ${days}, hold ${target} on Tuesday if dizzy${stop}`;
    for (const dosage of views(source)) {
      const pair = branches(dosage);
      const tue = pair[reversed ? 1 : 0], thu = pair[reversed ? 0 : 1];
      const both = target === "both doses";
      for (const mode of states) {
        const held = mode === "active" || mode === "unknown";
        const result = run(dosage, mode, tue);
        const expected = held ? (both ? [] : ["05T19:45"]) : ["05T07:15", "05T19:45"];
        expect(result.due, source).toEqual(expected);
        expect(result.totalUnits, source).toBe(2 * expected.length);
        expect(run(dosage, mode, thu), source).toEqual({
          due: ["07T07:15", "07T19:45"], totalUnits: 4, quantityKind: "scheduled", consulted: []
        });
      }
    }
  }
}, 30000);
