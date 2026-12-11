import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages,
  type ParseOptions } from "../src";

const query = { from: "2026-10-23T23:57:00+07:00", orderedAt: "2026-10-23T23:00:00+07:00",
  timeZone: "Asia/Bangkok", limit: 2, durationValue: 10, durationUnit: "min" as const };
const first = "2026-10-23T23:58:00+07:00";
const head = "Put 1 drop right eye 23:58 ";
const wait = { code: "pausex", display: "Wait", procedural: true, semanticClass: "wait",
  argumentParser: "duration-activity", realizer: "duration-activity" } as const;
function views(source: string, options?: ParseOptions) {
  const p = parseSig(source, options);
  return [p.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(p.fhir, p.course))),
    JSON.parse(JSON.stringify(p.fhirNext))];
}

describe("selected pause between two recipients", () => {
  it.each([
    [head + "wait 5 min then left eye", 1, undefined],
    [head + "and wait 5 minutes then 2 drops left eye", 2, undefined],
    ["หยอด 1 หยด ตาขวา เวลา 23:58 รอ 5 นาที แล้วตาซ้าย", 1, undefined],
    [head + "pausex 5 minutes then left eye", 1, { instructionActionMap: { pausex: wait } }]
  ] as const)("preserves the local interval across midnight for %s", (source, second, options) => {
    for (const input of views(source, options)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      const members = course.stages[0].administrations;
      expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1, second]);
      expect(members.map(member => member.delayMinutes)).toEqual([undefined, 5]);
      expect(nextDueDoses(input, query)).toEqual([first, "2026-10-24T00:03:00+07:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(1 + second);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/right eye.*5 minutes later.*left eye/);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toMatch(/ตาขวา.*5 นาที.*ตาซ้าย/);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([
    "or wait 5 min", "may wait 5 min", "do not wait 5 min", "wait 5 minutes if needed",
    "wait 5 min before driving", "wait 5 min after eating", "wait 5-10 min", "wait at least 5 min",
    "wait 5 minutes and wait 10 minutes"
  ])("does not borrow an interval from %s", pause => {
    for (const input of views(head + pause + " then left eye"))
      expect(nextDueDoses(input, query)).toEqual([first, "2026-10-24T23:58:00+07:00"]);
  });

  it.each([
    [head + "wait 5 min then left ear", undefined],
    ["Take 1 tablet 23:58 wait 5 min then left eye", undefined],
    [head + "wait 5 min then left eye", { instructionActionMap: { wait: { ...wait, semanticClass: "test" } } }]
  ] as const)("requires compatible anatomy and a selected Wait in %s", (source, options) => {
    for (const input of views(source, options)) {
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(1);
    }
  });
});
