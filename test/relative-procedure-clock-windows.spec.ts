import { describe, expect, it } from "vitest";
import { buildInstructionGraphExtension } from "../src/instruction-graph-fhir";
import { AdviceForce, type AdviceFrame, type FhirDosage } from "../src/types";
import {
  AdviceArgumentRole, AdviceRelation, FhirPeriodUnit, calculateTotalUnits,
  formatSig, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages, type CanonicalCourse, type ParseOptions
} from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const start = "2027-01-01T00:00:00Z";
const rinse = "Rinse 10 mL for 30 seconds twice daily ";
function views(text: string, options?: ParseOptions) {
  const result = parseSig(text, options);
  return [fresh(result.meta.canonical.course!), fresh(toFhirR5Dosages(result.fhir, result.course)), fresh(result.fhirNext)];
}
function rounds(clocks: string[]) {
  return { from: start, orderedAt: start, timeZone: "UTC", limit: 2,
    frequencyDefaults: { byCode: { BID: clocks }, byFrequency: { "freq:2/d": clocks } } };
}
function checkRounds(input: ReturnType<typeof views>[number], pair: string[], compatible: boolean) {
  const query = rounds(pair);
  const total = () => calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day });
  if (!compatible) {
    const review = expect.objectContaining({ code: "timing-required" });
    expect(() => nextDueDoses(input, query)).toThrowError(review);
    expect(() => nextDueDosesDetailed(input, query)).toThrowError(review);
    expect(total).toThrowError(review);
    return;
  }
  const expected = pair.map(time => "2027-01-01T" + time + ":00+00:00");
  expect(nextDueDoses(input, query)).toEqual(expected);
  expect(nextDueDosesDetailed(input, query).map(dose => dose.time)).toEqual(expected);
  expect(total()).toMatchObject({ totalUnits: 20, unit: "mL", quantityKind: "scheduled" });
}
function choice(course: CanonicalCourse) {
  const graph = course.stages[0].administrations[0].syntax!.instructionGraph!;
  return graph.actions[0].args.find(arg => arg.clockAlternatives)!;
}

describe("relative clock limits of one selected procedure", () => {
  const pairs = [["07:00", "21:00"], ["06:00", "07:30"], ["07:00", "23:00"],
    ["08:00", "20:00"], ["21:00", "22:00"], ["09:00", "15:00"], ["05:00", "07:30"], ["20:30", "21:00"]];
  const cases: [string, number[]][] = [
    ["before 08:00 or after 20:00", [0, 1, 2, 4, 6, 7]],
    ["after 20:00 or before 08:00", [0, 1, 2, 4, 6, 7]],
    ["before 08:00, or after 20:00", [0, 1, 2, 4, 6, 7]],
    ["before 08:00 or after 20:00 and before 22:00", [0, 1, 6, 7]],
    ["after 20:00 and before 22:00 or before 08:00", [0, 1, 6, 7]],
    ["after 06:00 and before 08:00 or after 20:00 and before 22:00", [0, 7]],
    ["after 06:00 and before 22:00", [0, 3, 5, 7]],
    ["before 08:00 and after 20:00", [0, 2]],
    ["before 08:00 and before 20:00", [1, 6]]
  ];
  it.each(cases)("checks every configured round for %s", (tail, allowed) => {
    for (const input of views(rinse + tail)) {
      const saved = JSON.stringify(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
      for (const [index, pair] of pairs.entries()) checkRounds(input, pair, allowed.indexOf(index) >= 0);
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it.each([
    [rinse, "after 20:00 and before 22:00 or before 08:00", "th", "หลัง20:00และก่อน22:00หรือก่อน08:00"],
    ["ล้างออก 10 มล. นาน 30 วินาที วันละ 2 ครั้ง ", "หลัง 20:00 และก่อน 22:00 หรือก่อน 08:00",
      "en", "after20:00andbefore22:00orbefore08:00"]
  ])("keeps both limits, their span and the original order in %s", (head, tail, locale, translated) => {
    for (const input of views(head + tail)) {
      const time = choice(importCanonicalCourse(input));
      expect(time).toMatchObject({ role: AdviceArgumentRole.Time, text: tail, authoredPhrase: true,
        span: { start: head.length, end: head.length + tail.length },
        clockAlternatives: [
          { relation: AdviceRelation.After, time: "20:00:00", and: [{ relation: AdviceRelation.Before, time: "22:00:00" }] },
          { relation: AdviceRelation.Before, time: "08:00:00" }
        ] });
      expect(formatSig(input, "long", { locale, realizationMode: "normalized" }).replace(/\s+/gu, "")).toContain(translated);
      checkRounds(input, ["21:00", "22:00"], false);
      checkRounds(input, ["07:00", "21:00"], true);
    }
  });

  it("keeps the configured action and never promotes its clock choices into administration rounds", () => {
    const options: ParseOptions = { instructionActionMap: { lavage: {
      code: "clinic-clean", display: "Lavage", semanticClass: "procedure", procedural: true,
      argumentParser: "object-time", realizer: "object-time", i18n: { en: "Lavage", th: "กลั้ว" }
    } } };
    for (const input of views("Lavage the ring before 08:00 or after 20:00", options)) {
      const course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
      expect(member.syntax!.instructionGraph!.actions[0].predicate.lemma).toBe("clinic-clean");
      expect(choice(course).clockAlternatives).toHaveLength(2);
      expect(member.schedule).toBeUndefined();
      expect(nextDueDoses(input, rounds(["08:00", "20:00"]))).toEqual([]);
    }
  });

  it("does not transfer another action's restrictions to the dose", () => {
    const query = rounds(["08:00", "20:00"]);
    for (const input of views("Take 1 tablet twice daily; wash hands before 08:00")) {
      const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
      expect(graph.actions[0].args).toContainEqual(expect.objectContaining({ relation: AdviceRelation.Before, normalized: "08:00:00" }));
      expect(nextDueDoses(input, query)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00"]);
    }
  });
});

it("assigns measured procedure limits by their displaced clocks while retaining shared windows", () => {
  const before = AdviceRelation.Before, after = AdviceRelation.After;
  const at = (relation: AdviceRelation.Before | AdviceRelation.After, time: string, minutes?: number) =>
    ({ role: AdviceArgumentRole.Time, text: time, normalized: time, relation,
      quantity: minutes === undefined ? undefined : { value: minutes, unit: "min" } });
  function check(args: AdviceFrame["args"], clocks: string[], valid: boolean) {
    const sourceText = "Rinse 10 mL twice daily";
    const row: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 10, unit: "mL" } }],
      timing: { repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day } },
      extension: [buildInstructionGraphExtension({ sourceText, sourceLocale: "en",
        primaryOwnership: { administrationActionIndex: 0 }, actions: [{
          force: AdviceForce.Sequence, predicate: { lemma: "rinse", display: "Rinse" },
          sourceText, span: { start: 0, end: sourceText.length }, args
        }] })!]
    };
    for (const input of [importCanonicalCourse(fresh([row])), fresh([row]), fresh({ step: [{ component: [row] }] })])
      checkRounds(input, clocks, valid);
  }
  const limits = [at(before, "09:00:00", 30), at(after, "08:45:00", 30)];
  check(limits, ["08:30", "09:15"], true);
  check(limits, ["08:30", "09:00"], false);
  check([at(before, "10:00:00", 15), at(after, "08:45:00", 30)], ["09:15", "09:45"], true);
  check([at(before, "09:00:00", 10), at(before, "09:30:00", 60)], ["08:30", "08:50"], true);
  const shared = [at(before, "09:00:00"), at(after, "08:00:00")];
  check(shared, ["08:15", "08:45"], true);
  check(shared, ["07:45", "09:15"], false);
});
