import { expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdviceRelation, FhirPeriodUnit, calculateTotalUnits, formatSig, importCanonicalCourse,
  nextDueDoses, nextDueDosesDetailed, parseSig, projectCanonicalCourse, toFhirR5Dosages, type CanonicalCourse, type ParseOptions
} from "../src";

const orderedAt = "2027-01-01T00:00:00Z";
const query = { orderedAt, from: orderedAt, limit: 2, timeZone: "UTC" };
const lead = "15 minutes before 08:00 or after 17:00";

function views(source: string, options?: ParseOptions) {
  const p = options ? parseSig(source, options) : parseSig(source);
  return [structuredClone(p.meta.canonical.course!), structuredClone(toFhirR5Dosages(p.fhir, p.course)),
    structuredClone(p.fhirNext), structuredClone(toFhirR5Dosages(p.fhirNext))];
}

it("keeps a measured clock lead on just its governed option", () => {
  for (const [measure, value, unit] of [["15 minutes", 15, "min"], ["1 hour", 1, "h"]] as const) {
    const source = "Reinsert the ring " + measure + " before 08:00 or after 17:00";
    for (const input of views(source)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      const action = member.syntax!.instructionGraph!.actions[0];
      const time = action.args.find(arg => arg.role === AdviceArgumentRole.Time)!;
      expect(time.clockAlternatives).toEqual([
        { relation: "before", time: "08:00:00", quantity: { value, unit } },
        { relation: "after", time: "17:00:00" }
      ]);
      expect(time.quantity).toBeUndefined();
      expect(time.text).toBe(measure + " before 08:00 or after 17:00");
      expect(action.args.find(arg => arg.role === AdviceArgumentRole.Object)?.text).toBe("the ring");
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(source);
      expect(member.schedule).toBeUndefined();
      expect(nextDueDoses(input, query)).toEqual([]);
    }
  }
});

it("checks a 15-minute lead within one alternative without constraining the other", () => {
  const source = "Rinse 10 mL for 30 seconds twice daily " + lead;
  for (const input of views(source)) {
    const original = structuredClone(input);
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
    expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    const args = member.syntax!.instructionGraph!.actions[0].args;
    expect(args.find(a => a.clockAlternatives)?.clockAlternatives).toMatchObject([
      { time: "08:00:00", quantity: { value: 15, unit: "min" } }, { time: "17:00:00" }
    ]);
    expect(args.find(a => a.role === AdviceArgumentRole.Duration)?.quantity).toMatchObject({ value: 30, unit: "s" });
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }).replace(/\s+/gu, ""))
      .toContain("15นาทีก่อน08:00หรือหลัง17:00");
    for (const clock of ["07:45", "07:50", "07:55", "07:30"]) {
      const rounds = [clock, "18:00"];
      const options = { ...query, frequencyDefaults: { byCode: { BID: rounds }, byFrequency: { "freq:2/d": rounds } } };
      const supply = () => calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: FhirPeriodUnit.Day });
      if (clock === "07:45") {
        const due = ["2027-01-01T07:45:00+00:00", "2027-01-01T18:00:00+00:00"];
        expect(nextDueDoses(input, options)).toEqual(due);
        expect(nextDueDosesDetailed(input, options).map(d => d.time)).toEqual(due);
        expect(supply()).toMatchObject({ totalUnits: 20, unit: "mL" });
      } else {
        const unresolved = expect.objectContaining({ code: "timing-required" });
        expect(() => nextDueDoses(input, options)).toThrowError(unresolved);
        expect(() => nextDueDosesDetailed(input, options)).toThrowError(unresolved);
        expect(supply).toThrowError(unresolved);
      }
    }
    expect(input).toStrictEqual(original);
  }
});

it("keeps a preceding immediate tablet separate from both reinsertion windows", () => {
  for (const input of views("Take 1 tablet now. Reinsert the ring " + lead)) {
    const course = importCanonicalCourse(input);
    expect(course.stages[0].administrations).toHaveLength(1);
    const action = course.stages[0].administrations[0].syntax!.instructionGraph!.actions[0];
    expect(action.predicate.lemma).toBe("reinsert");
    expect(action.args.find(a => a.role === AdviceArgumentRole.Time)?.text).toBe(lead);
    expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
  }
});

it("keeps both offsets and the selected treatment site on a configured action", () => {
  const options: ParseOptions = { instructionActionMap: { lavage: {
    code: "clinic-clean", display: "Lavage", semanticClass: "procedure", procedural: true,
    argumentParser: "object-time", realizer: "object-time", i18n: { en: "Lavage", th: "กลั้ว" }
  } } };
  const saved = structuredClone(options);
  for (const input of views("Lavage the wound 15 minutes before 08:00 or 20 minutes after 17:00", options)) {
    const action = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!.actions[0];
    expect(action.predicate.lemma).toBe("clinic-clean");
    expect(action.args.find(arg => arg.role === AdviceArgumentRole.Site)).toMatchObject({ text: "the wound", conceptId: "wound" });
    expect(action.args.find(arg => arg.clockAlternatives)?.clockAlternatives).toMatchObject([
      { relation: "before", quantity: { value: 15, unit: "min" } },
      { relation: "after", quantity: { value: 20, unit: "min" } }
    ]);
    expect(nextDueDoses(input, query)).toEqual([]);
  }
  expect(options).toStrictEqual(saved);
});

it("refuses unrestricted elapsed stepping across a selected daily window", () => {
  for (const input of views("Take 1 tablet every 15 minutes before 08:00 or after 17:00")) {
    const unresolved = expect.objectContaining({ code: "timing-required" });
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("before 08:00 or after 17:00");
    expect(() => nextDueDoses(input, query)).toThrowError(unresolved);
    expect(() => nextDueDosesDetailed(input, query)).toThrowError(unresolved);
    expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
      .toThrowError(unresolved);
  }
});

function checkRounds(input: ReturnType<typeof views>[number], clocks: string[], valid: boolean, days = 1) {
  const original = structuredClone(input);
  const options = { ...query, limit: clocks.length, frequencyDefaults: {
    byCode: { QD: clocks, BID: clocks }, byFrequency: { ["freq:" + clocks.length + "/d"]: clocks }
  } };
  const supply = () => calculateTotalUnits({ dosage: input, ...options, durationValue: days, durationUnit: FhirPeriodUnit.Day });
  if (valid) {
    const due = clocks.map(clock => "2027-01-01T" + clock + ":00+00:00");
    expect(nextDueDoses(input, options)).toEqual(due);
    expect(nextDueDosesDetailed(input, options).map(item => item.time)).toEqual(due);
    expect(supply()).toMatchObject({ totalUnits: 10 * clocks.length, unit: "mL" });
  } else {
    const unresolved = expect.objectContaining({ code: "timing-required" });
    expect(() => nextDueDoses(input, options)).toThrowError(unresolved);
    expect(() => nextDueDosesDetailed(input, options)).toThrowError(unresolved);
    expect(supply).toThrowError(unresolved);
  }
  expect(input).toStrictEqual(original);
}

it("checks a measured lead and lag on a single primary administration", () => {
  for (const [relation, exact, wrong] of [["before", "07:45", "07:55"], ["after", "08:15", "08:05"]])
    for (const input of views("Rinse 10 mL for 30 seconds once daily 15 minutes " + relation + " 08:00")) {
      checkRounds(input, [exact], true);
      checkRounds(input, [wrong], false);
    }
});

it("honors the independent limit for each of two paired rounds", () => {
  const start = "Rinse 10 mL for 30 seconds twice daily 15 minutes before 08:00 and ";
  for (const input of views(start + "after 17:00")) {
    checkRounds(input, ["07:45", "18:00"], true);
    checkRounds(input, ["07:55", "18:00"], false);
  }
  for (const input of views(start + "10 minutes after 17:00")) {
    checkRounds(input, ["07:45", "17:10"], true);
    checkRounds(input, ["07:45", "17:05"], false);
  }
});

it("checks a supplied time restriction on the divided treatment day", () => {
  const text = "Rinse 10 mL twice every two days before 08:00";
  const course: CanonicalCourse = { kind: "course", instruction: text, stages: [{ administrations: [{
    kind: "administration", schedule: { recurrence: {
      frequency: 2, frequencyWithinDay: true, period: 2, periodUnit: FhirPeriodUnit.Day
    } }, amounts: [{ quantity: { value: 10, unit: "mL" } }],
    syntax: { kind: "administration", rawText: text, raw: { text, start: 0, end: text.length },
      confidence: 1, evidence: [], leftovers: [], instructionGraph: { sourceText: text, sourceLocale: "en",
        primaryOwnership: { administrationActionIndex: 0, dose: { actionIndex: 0, argumentIndex: 0 } },
        actions: [{ sourceText: text, span: { start: 0, end: text.length }, force: AdviceForce.Instruction,
          predicate: { lemma: "rinse", semanticClass: "cleanse" },
          args: [
            { role: AdviceArgumentRole.Amount, text: "10 mL", quantity: { value: 10, unit: "mL" } },
            { role: AdviceArgumentRole.Time, text: "before 08:00", relation: AdviceRelation.Before, normalized: "08:00:00" }
          ]
        }]
      }
    }
  }] }] };
  const projected = projectCanonicalCourse(course);
  for (const input of [course, structuredClone(projected.fhir), structuredClone(projected.fhirNext)]) {
    checkRounds(input, ["07:00", "07:30"], true, 2);
    checkRounds(input, ["07:00", "21:00"], false, 2);
  }
});

it("keeps the fixed earlier tablet separate from a locally measured as-needed time", () => {
  for (const input of views("Take 1 tablet at 08:00 and take 1 tablet 30 minutes before 8 pm if needed.")) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(2);
    expect(members[0].asNeeded).toBeFalsy();
    expect(members[0].schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
    expect(members[1].asNeeded).toBe(true);
    expect(members[1].syntax!.instructionGraph!.actions[0].args.find(a => a.role === AdviceArgumentRole.Time))
      .toMatchObject({ relation: "before", normalized: "20:00:00", quantity: { value: 30, unit: "min" } });
  }
});
