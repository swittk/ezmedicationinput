import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const start = "2026-11-23T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 25,
  durationValue: 5, durationUnit: FhirPeriodUnit.Day, frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] } } };
const bid = "Instill 1 drop OD BID and 1 drop OS BID for 5 days. ";
const sameClock = "Instill 1 drop in the right eye at 08:00 and instill 1 drop in the left eye at 08:00 daily for 5 days. ";

it.each([
  ["Hold right eye on Monday if dizzy.", "right eye", true, bid, ["08:00", "20:00"]],
  ["Omit left eye on Monday if dizzy.", "left eye", true, bid, ["08:00", "20:00"]],
  ["Hold right eye on Monday unless dizzy.", "right eye", false, bid, ["08:00", "20:00"]],
  ["Hold the right ear on Monday if dizzy.", "right ear", true, bid, ["08:00", "20:00"]],
  ["Hold right eye on Monday if dizzy.", "right eye", true, sameClock, ["08:00"]],
] as const)("keeps the authored guard only on the selected weekday and site: %s (%s)", (warning, withheld, whenDizzy, course, clocks) => {
  const source = course + warning;
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const wire = structuredClone(input);
    const imported = importCanonicalCourse(wire);
    expect(imported.instruction).toBe(source);
    const members = imported.stages.flatMap(stage => stage.administrations);
    expect(members.map(member => [member.target?.text, member.amounts?.[0].quantity?.value])).toEqual([["right eye", 1], ["left eye", 1]]);
    expect(members.every(member => !member.excludedWeekdays?.length && !member.predicate)).toBe(true);
    expect(members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []).some(action =>
      action.args.some(arg => arg.role === "site" && arg.text?.includes(withheld)) &&
      action.args.some(arg => arg.role === "time" && arg.text?.includes("Monday")))).toBe(true);
    for (const dizzy of [false, true]) {
      const evaluated = new Set<string>();
      const options = { ...query, evaluateCondition(condition: Parameters<typeof evaluateMedicationCondition>[0], at: string) {
        evaluated.add(at.slice(0, 10));
        return evaluateMedicationCondition(condition, { dizzy });
      } };
      const due = nextDueDosesDetailed(wire, options);
      const sites = ["right eye", "left eye"];
      const expected = ["23", "24", "25", "26", "27"].flatMap(day => clocks.flatMap(clock =>
        sites.filter(site => day !== "23" || dizzy !== whenDizzy || site !== withheld)
          .map(site => [`2026-11-${day}T${clock}`, site])));
      expect(due.map(dose => [dose.time.slice(0, 16), dose.administration.target?.text])).toEqual(expected);
      expect(calculateTotalUnits({ ...options, dosage: wire }).totalUnits).toBe(expected.length);
      expect([...evaluated]).toEqual(withheld === "right ear" ? [] : ["2026-11-23"]);
    }
  }
});

it.each(["right eye", "right ear"] as const)("keeps the choice and its independent site when the dated guard names the %s", target => {
  const instruction = "Instill 1 drop OD BID or 1 drop OS BID for 5 days. Hold the " + target + " on Monday if dizzy.";
  const parsed = parseSig(instruction);
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const wire = structuredClone(input);
    const members = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(2);
    expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
    expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
    for (const member of members) {
      expect(member.choice).toBeDefined();
      for (const dizzy of [false, true]) {
        const applicable = target === "right eye" && member.target?.text === target;
        const excludeMonday = applicable && dizzy;
        const due = nextDueDosesDetailed(wire, { ...query,
          alternativeChoices: { [member.choice!.groupId]: member.choice!.branchId },
          evaluateCondition: condition => evaluateMedicationCondition(condition, { dizzy }) });
        expect(due).toHaveLength(excludeMonday ? 8 : 10);
        expect(due.filter(dose => dose.time < "2026-11-24")).toHaveLength(excludeMonday ? 0 : 2);
        expect(due.every(dose => dose.administration.target?.text === member.target?.text)).toBe(true);
      }
    }
  }
});

it("holds both authored clocks of the same site, not just its adjacent clock", () => {
  const source = "Instill 1 drop in the right eye at 08:00 and instill 1 drop in the right eye at 20:00 daily for 5 days. Hold right eye on Monday if dizzy.";
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const wire = structuredClone(input);
    for (const dizzy of [false, true]) {
      const due = nextDueDosesDetailed(wire, { ...query,
        evaluateCondition: condition => evaluateMedicationCondition(condition, { dizzy }) });
      expect(due).toHaveLength(dizzy ? 8 : 10);
      expect(due.filter(dose => dose.time < "2026-11-24").map(dose => dose.time.slice(11, 16)))
        .toEqual(dizzy ? [] : ["08:00", "20:00"]);
    }
  }
});

it("retains the entire unresolved Thai warning instead of applying its unconditional prefix", () => {
  const warning = "งดหยอดตาซ้ายวันจันทร์ถ้าเวียนศีรษะ";
  const source = "หยอดตาขวา 1 หยด วันละ 2 ครั้ง และหยอดตาซ้าย 1 หยด วันละ 2 ครั้ง นาน 5 วัน. " + warning + ".";
  const parsed = parseSig(source, { locale: "th" });
  expect(parsed.meta.leftoverText?.replace(/\s/g, "")).toContain(warning);
  expect(parsed.fhirNext.renderedInstruction).toBe(source);
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const wire = structuredClone(input);
    const course = importCanonicalCourse(wire);
    expect(course.instruction).toBe(source);
    expect(course.stages.flatMap(stage => stage.administrations).every(m => !m.excludedWeekdays?.length && !m.conditionTarget)).toBe(true);
  }
});
