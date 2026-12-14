import { describe, expect, it } from "vitest";
import { combineMultilingualDosages, evaluateMedicationCondition, formatSig, importCanonicalCourse, nextDueDoses, parseSig, projectCanonicalCourse, toFhirR5Dosages } from "../src";
import { getCycleDayConstraint } from "../src/fhir";
import type { FhirR6DosageCondition, FhirR6DosageInstruction } from "../src";

const cycleConcept = { system: "https://www.nlm.nih.gov/mesh", code: "D008597" };
const dayOneEvent = { system: "http://snomed.info/sct", code: "769564007" };
const bleedingFinding = { system: "http://snomed.info/sct", code: "386692008" };
const fresh = <T>(wire: T): T => JSON.parse(JSON.stringify(wire));
const normalized = (wire: Parameters<typeof formatSig>[0], locale: string) =>
  formatSig(wire, "long", { locale, realizationMode: "normalized" });

describe("named-cycle treatment constraints", () => {
  it.each([
    "Take 2 tablets orally three times daily. Do not take for more than 5 days per menstrual cycle.",
    "Take 2 tablets orally three times daily for no more than 5 days per menstrual cycle.",
    "รับประทาน 2 เม็ด วันละ 3 ครั้ง หลังอาหาร ไม่เกิน 5 วันต่อรอบเดือน."
  ])("preserves the treatment-day maximum and the independent cadence: %s", source => {
    const parsed = parseSig(source);
    const schedule = parsed.meta.canonical.clauses[0].schedule;
    const expected = { days: [], cycleConcept, maxTreatmentDays: 5 };
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 2, unit: "tab" });
    expect(schedule).toMatchObject({ frequency: 3, cycleDayConstraint: expected });
    expect(schedule?.duration).toBeUndefined();
    expect(schedule?.calendarEvents).toBeUndefined();
    for (const wire of [fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const projected = projectCanonicalCourse(importCanonicalCourse(wire));
      expect(getCycleDayConstraint(projected.fhir[0])).toMatchObject(expected);
      expect(getCycleDayConstraint(projected.fhirNext.step![0].component[0])).toMatchObject(expected);
      expect(normalized(wire, "en").match(/For no more than 5 days per menstrual cycle/g)).toHaveLength(1);
      expect(normalized(wire, "th").match(/ใช้ไม่เกิน 5 วันต่อรอบเดือน/g)).toHaveLength(1);
      expect(() => nextDueDoses(wire, {
        orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 2
      })).toThrow(/cycle/i);
    }
  });

  it.each([
    ["Take 1 tablet daily on days 16 to 25 of the menstrual cycle.", 16, 25],
    ["กินวันละ 1 เม็ด วันที่ 2 ถึงวันที่ 6 ของรอบเดือน", 2, 6]
  ] as const)("retains the named ordinal range: %s", (source, first, last) => {
    const parsed = parseSig(source);
    const expected = { days: Array.from({ length: last - first + 1 }, (_, i) => first + i), cycleConcept };
    expect(parsed.meta.canonical.clauses[0].schedule).toMatchObject({ frequency: 1, cycleDayConstraint: expected });
    for (const wire of [fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const projected = projectCanonicalCourse(importCanonicalCourse(wire));
      expect(getCycleDayConstraint(projected.fhir[0])).toMatchObject(expected);
      expect(getCycleDayConstraint(projected.fhirNext.step![0].component[0])).toMatchObject(expected);
      expect(normalized(wire, "en")).toContain(`On days ${first}-${last} of the menstrual cycle`);
      expect(normalized(wire, "th")).toContain(`วันที่ ${first}-${last} ของรอบเดือน`);
    }
  });

  it("composes a selected start ordinal and a separate cap with the authored course duration", () => {
    const parsed = parseSig("Take 1 tablet daily starting on day 2 of the menstrual cycle for 5 days. Do not take for more than 5 days per menstrual cycle.");
    const expected = { days: [], startDay: 2, maxTreatmentDays: 5, cycleConcept };
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0].schedule)
      .toMatchObject({ frequency: 1, duration: 5, durationUnit: "d", cycleDayConstraint: expected });
    for (const wire of [fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const projected = projectCanonicalCourse(importCanonicalCourse(wire));
      expect(getCycleDayConstraint(projected.fhir[0])).toMatchObject(expected);
      expect(getCycleDayConstraint(projected.fhirNext.step![0].component[0])).toMatchObject(expected);
      expect(normalized(wire, "en")).toContain("Starting on day 2 of the menstrual cycle");
      expect(normalized(wire, "en")).toContain("For no more than 5 days per menstrual cycle");
      expect(normalized(wire, "th")).toContain("เริ่มวันที่ 2 ของรอบเดือน");
    }
  });

  it("agrees across languages on the typed cap and reports a different maximum", () => {
    const english = parseSig("Take 2 tablets orally three times daily for no more than 5 days per menstrual cycle.");
    const thai = (maximum: number) => parseSig(`รับประทาน 2 เม็ด วันละ 3 ครั้ง ไม่เกิน ${maximum} วันต่อรอบเดือน.`);
    const result = combineMultilingualDosages({ en: fresh(english.fhir), th: fresh(thai(5).fhirNext) });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(JSON.stringify(result.conflicts));
    for (const dosage of [result.fhir[0], result.fhirNext.step![0].component[0]]) {
      expect(getCycleDayConstraint(dosage)).toMatchObject({ cycleConcept, maxTreatmentDays: 5 });
    }
    expect(combineMultilingualDosages({ en: fresh(english.fhir), th: fresh(thai(6).fhirNext) })).toMatchObject({
      ok: false, conflicts: [{ path: "stages[0].administrations[0].cycleDays",
        primary: { maxTreatmentDays: 5 }, other: { maxTreatmentDays: 6 } }]
    });
  });
});

describe("authored named-cycle day-one definitions", () => {
  it.each([
    ["Take 1 tablet daily starting on day 2 of the menstrual cycle for 5 days.", "Count the first day of menstruation as day 1."],
    ["กินวันละ 1 เม็ด เริ่มวันที่ 2 ของรอบเดือน เป็นเวลา 5 วัน", "นับวันแรกที่ประจำเดือนมาเป็นวันที่ 1"]
  ])("preserves the authored event and the independent course: %s", (dose, definition) => {
    const en = definition.startsWith("Count");
    const parsed = parseSig(en ? dose + " " + definition : dose + " (" + definition + ").");
    const expected = { days: [], cycleConcept, startDay: 2, dayOneEvent };
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    const native = parsed.meta.canonical.clauses[0];
    expect(native.dose).toMatchObject({ value: 1, unit: "tab" });
    expect(native.schedule).toMatchObject({ frequency: 1, duration: 5, durationUnit: "d", cycleDayConstraint: expected });
    expect(native.schedule?.cycleDayConstraint?.anchor).toBeUndefined();
    expect(native.schedule?.calendarEvents).toBeUndefined();
    expect(native.schedule?.cycleDayConstraint?.dayOneSourceText).toBe(definition.replace(/\.$/u, ""));
    const strict = toFhirR5Dosages(parsed.fhir, parsed.course);
    for (const wire of [fresh(strict), fresh(parsed.fhirNext)]) {
      const projected = projectCanonicalCourse(importCanonicalCourse(wire));
      for (const row of [projected.fhir[0], projected.fhirNext.step![0].component[0]]) {
        expect(getCycleDayConstraint(row)).toMatchObject(expected);
        expect(getCycleDayConstraint(row)?.anchor).toBeUndefined();
      }
      expect(normalized(wire, "en"))
        .toBe("Take 1 tablet orally once daily for 5 days; Starting on day 2 of the menstrual cycle. Count the first day of menstruation as day 1.");
      const thai = normalized(wire, "th");
      expect(thai).toContain("เริ่มวันที่ 2 ของรอบเดือน");
      expect(thai.match(/นับวันแรกที่ประจำเดือนมาเป็นวันที่ 1/g)).toHaveLength(1);
      expect(() => nextDueDoses(wire, {
        orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 2
      })).toThrow(/cycle/i);
    }
  });

  it.each([
    "Day 1 is the first day of menstrual bleeding. Take 1 tablet daily on days 16 to 25 of the menstrual cycle.",
    "Take 1 tablet daily on days 16 to 25 of the menstrual cycle. นับวันแรกที่มีประจำเดือนเป็นวันที่ 1."
  ])("selects the definition with the named ordinal range: %s", source => {
    const parsed = parseSig(source);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    expect(parsed.meta.canonical.clauses[0].schedule?.cycleDayConstraint).toMatchObject({
      days: [16, 17, 18, 19, 20, 21, 22, 23, 24, 25], cycleConcept, dayOneEvent
    });
    expect(normalized(fresh(parsed.fhirNext), "en"))
      .toContain("On days 16-25 of the menstrual cycle. Count the first day of menstruation as day 1.");
  });

  it("composes the cap and day one on the same named cycle without carrying them to the next phase", () => {
    const parsed = parseSig("Take 1 tablet daily on days 16-25 of the menstrual cycle. Count the first day of menstruation as day 1. For no more than 5 days per menstrual cycle. Then take 2 tablets daily.");
    const [first, next] = parsed.meta.canonical.clauses;
    expect(first.schedule?.cycleDayConstraint).toMatchObject({ cycleConcept, maxTreatmentDays: 5, dayOneEvent });
    expect(next.dose).toMatchObject({ value: 2, unit: "tab" });
    expect(next.schedule?.cycleDayConstraint).toBeUndefined();
  });

  it("leaves an unstated definition absent and reports a disagreement in multilingual composition", () => {
    const english = "Take 1 tablet daily on days 2-6 of the menstrual cycle.";
    const thai = "กินวันละ 1 เม็ด วันที่ 2 ถึงวันที่ 6 ของรอบเดือน";
    const without = parseSig(english);
    expect(without.meta.canonical.clauses[0].schedule?.cycleDayConstraint?.dayOneEvent).toBeUndefined();
    const withEnglish = parseSig(english + " Count the first day of menstruation as day 1.");
    const withThai = parseSig(thai + " (นับวันแรกที่ประจำเดือนมาเป็นวันที่ 1).");
    expect(combineMultilingualDosages({ en: fresh(withEnglish.fhir), th: fresh(withThai.fhirNext) }).ok)
      .toBe(true);
    expect(combineMultilingualDosages({ en: fresh(withEnglish.fhir), th: fresh(parseSig(thai).fhirNext) }))
      .toMatchObject({ ok: false, conflicts: [{ path: "stages[0].administrations[0].cycleDays",
        primary: { dayOneEvent } }] });
  });
});

describe("explicit treatment eligibility and named-cycle caps", () => {
  const english = "Take 2 tablets orally three times daily only during heavy menstrual bleeding, for no more than 5 days per menstrual cycle.";
  const thai = "รับประทาน 2 เม็ด วันละ 3 ครั้ง เฉพาะช่วงที่มีเลือดประจำเดือนออกมาก ไม่เกิน 5 วันต่อรอบเดือน.";
  const withStop = "Take 2 tablets orally three times daily. ใช้เฉพาะวันที่มีประจำเดือนมามาก หยุดยาเมื่อเลือดประจำเดือนหยุด ห้ามรับประทานเกิน 5 วันต่อรอบเดือน.";

  it.each([english, thai, withStop])("preserves the coded guard and independent cap: %s", source => {
    const parsed = parseSig(source);
    expect(parsed.meta.canonical.clauses).toHaveLength(1);
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.dose).toMatchObject({ value: 2, unit: "tab" });
    expect(clause.schedule).toMatchObject({ frequency: 3, cycleDayConstraint: { cycleConcept, maxTreatmentDays: 5 } });
    expect(clause.prn?.enabled).not.toBe(true);
    expect(clause.clinicalAdjuncts?.condition).toMatchObject({ kind: "state", expected: true, finding: bleedingFinding });
    if (source === withStop) {
      expect(clause.instructionGraph?.relations).toContainEqual(expect.objectContaining({
        kind: "when", text: "เมื่อเลือดประจำเดือนหยุด",
        condition: expect.objectContaining({ role: "condition", conceptId: "menstruation-end", text: "เลือดประจำเดือนหยุด" })
      }));
    }
    const strict = toFhirR5Dosages(parsed.fhir, parsed.course);
    for (const wire of [fresh(strict), fresh(parsed.fhirNext)]) {
      const course = importCanonicalCourse(wire);
      expect(course.stages[0].administrations[0].predicate)
        .toMatchObject({ kind: "state", expected: true, finding: bleedingFinding });
      const projected = projectCanonicalCourse(course);
      expect(projected.fhirNext.step![0].component[0].condition?.[0]).toMatchObject({
        details: { coding: [bleedingFinding] }, operation: "eq", valueBoolean: true
      });
      expect(getCycleDayConstraint(projected.fhir[0])).toMatchObject({ maxTreatmentDays: 5 });
      expect(normalized(wire, "en")).toContain("only if heavy menstrual bleeding");
      expect(normalized(wire, "en")).toContain("For no more than 5 days per menstrual cycle");
      expect(normalized(wire, "th")).toContain("เฉพาะเมื่อ ประจำเดือนออกมาก");
    }
  });

  it("agrees on a coded eligibility finding across strict R5 and R6 inputs", () => {
    const primary = parseSig(english);
    const result = combineMultilingualDosages({
      en: fresh(toFhirR5Dosages(primary.fhir, primary.course)),
      th: fresh(parseSig(thai).fhirNext)
    });
    expect(result.ok, result.ok ? undefined : JSON.stringify(result.conflicts)).toBe(true);
  });

  it("retains coded findings inside a coordinated eligibility guard", () => {
    const parsed = parseSig("Take 2 tablets daily only during heavy menstrual bleeding or vaginal bleeding.");
    const expected = { kind: "any", conditions: [
      { kind: "state", expected: true, finding: bleedingFinding },
      { kind: "state", expected: true, finding: { system: bleedingFinding.system, code: "289530006" } }
    ] };
    expect(parsed.meta.canonical.clauses[0].clinicalAdjuncts?.condition).toMatchObject(expected);
    const strict = toFhirR5Dosages(parsed.fhir, parsed.course);
    for (const wire of [fresh(strict), fresh(parsed.fhirNext)]) {
      expect(importCanonicalCourse(wire).stages[0].administrations[0].predicate).toMatchObject(expected);
    }
  });

  it("preserves ordinary symptom PRN as an indication", () => {
    const parsed = parseSig("Take 2 tablets orally three times daily as needed for heavy menstrual bleeding.");
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.clinicalAdjuncts?.condition).toBeUndefined();
    expect(parsed.fhirNext.step![0].component[0]).toMatchObject({
      asNeeded: true, asNeededFor: [{ coding: [bleedingFinding] }]
    });
  });

  it("keeps a clinician-registered finding through both wire formats", () => {
    const finding = { system: "urn:example:clinic-findings", code: "symptom-a", display: "Dizziness" };
    const parsed = parseSig("Take 1 tablet daily only during dizziness.", {
      symptomMap: { dizziness: { text: "Dizziness", coding: finding } }
    });
    const strict = toFhirR5Dosages(parsed.fhir, parsed.course);
    for (const wire of [fresh(strict), fresh(parsed.fhirNext)]) {
      const imported = importCanonicalCourse(wire);
      expect(imported.stages[0].administrations[0].predicate).toMatchObject({ kind: "state", finding });
      expect(projectCanonicalCourse(imported).fhirNext.step![0].component[0].condition?.[0])
        .toMatchObject({ details: { coding: [finding] } });
    }
  });
});

describe("fresh coded treatment eligibility", () => {
  const problemCode = { system: "http://hl7.org/fhir/CodeSystem/dosage-condition-code", code: "problem-presents" };
  const finding = { system: "urn:example:clinic-findings", code: "symptom-a", version: "2026-12" };

  it.each([undefined, "Use only while this finding is absent"])(
    "imports a fresh code-only Boolean finding with authored text %s", text => {
      const condition: FhirR6DosageCondition = {
        code: { coding: [problemCode] }, details: { coding: [finding] },
        operation: "eq", valueBoolean: false, ...(text === undefined ? {} : { text })
      };
      const input: FhirR6DosageInstruction = { step: [{ component: [{
        condition: [condition], doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        timing: { repeat: { frequency: 1, period: 1, periodUnit: "d", timeOfDay: ["09:00:00"] } }
      }] }] };
      const before = fresh(input);
      for (const wire of [fresh(input), fresh(toFhirR5Dosages(input))]) {
        const course = importCanonicalCourse(wire), predicate = course.stages[0].administrations[0].predicate!;
        expect(predicate).toEqual({
          kind: "state", name: finding.code, text: text ?? finding.code, expected: false, finding
        });
        expect(evaluateMedicationCondition(predicate, { [finding.code]: false })).toBe(true);
        expect(evaluateMedicationCondition(predicate, { [finding.code]: true })).toBe(false);
        expect(evaluateMedicationCondition(predicate, {})).toBeUndefined();
        expect(nextDueDoses(wire, {
          orderedAt: "2027-01-01T09:00:00Z", from: "2027-01-01T09:00:00Z", timeZone: "UTC", limit: 1,
          evaluateCondition: value => evaluateMedicationCondition(value, { [finding.code]: false })
        })).toEqual(["2027-01-01T09:00:00+00:00"]);
        expect(projectCanonicalCourse(course).fhirNext.step![0].component[0].condition).toEqual([condition]);
      }
      expect(input).toEqual(before);
    }
  );

  it("keeps authored label precedence and the existing negative-operation polarity", () => {
    for (const [details, name] of [
      [{ text: "Authored finding label", coding: [{ ...finding, display: "Authored display" }] }, "Authored finding label"],
      [{ coding: [{ ...finding, display: "Authored display" }] }, "Authored display"],
      [{ coding: [finding] }, "Authored condition label"]
    ] satisfies [NonNullable<FhirR6DosageCondition["details"]>, string][]) {
      const condition: FhirR6DosageCondition = {
        code: { text: "Authored condition label", coding: [problemCode] },
        details: fresh(details), operation: "ne", valueBoolean: false, text: "Authored clinical instruction"
      };
      const input: FhirR6DosageInstruction = { step: [{ component: [{ condition: [condition] }] }] };
      const before = fresh(input), course = importCanonicalCourse(input);
      expect(course.stages[0].administrations[0].predicate).toMatchObject({
        kind: "state", name, text: condition.text, expected: true, finding
      });
      expect(projectCanonicalCourse(course).fhirNext.step![0].component[0].condition).toEqual([condition]);
      expect(input).toEqual(before);
    }
  });

  it("leaves a foreign condition owner or incomplete finding unresolved", () => {
    for (const condition of [
      { code: { coding: [{ ...problemCode, system: "urn:example:unrecognized-condition" }] },
        details: { coding: [finding] }, operation: "eq", valueBoolean: false, text: "Retained condition" },
      { code: { coding: [problemCode] }, details: { coding: [{ code: finding.code }] },
        operation: "eq", valueBoolean: false, text: "Retained condition" }
    ] satisfies FhirR6DosageCondition[]) {
      const input: FhirR6DosageInstruction = { step: [{ component: [{ condition: [condition] }] }] };
      const before = fresh(input), course = importCanonicalCourse(input);
      const predicate = course.stages[0].administrations[0].predicate!;
      expect(predicate).toEqual({ kind: "text", text: condition.text });
      expect(evaluateMedicationCondition(predicate, { [finding.code]: false })).toBeUndefined();
      expect(projectCanonicalCourse(course).fhirNext.step![0].component[0].condition).toEqual([condition]);
      expect(input).toEqual(before);
    }
  });
});

import { cycleSchedulesForContext, recognizeCycles, cycleScheduleRule } from "../src/hpsg/rules/timing-rules";
import { tokenize } from "../src/parser";
import { ParserState } from "../src/parser-state";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";

it("retains first candidates and exact token extents in indexed cycle lookup", () => {
  for (const source of [
    "Take 1 tablet on days 2 to 6 of the menstrual cycle. Take 1 tablet on days 16 to 25 of the menstrual cycle.",
    "กินวันละ 1 เม็ด วันที่ 2 ถึงวันที่ 6 ของรอบเดือน กินวันละ 1 เม็ด วันที่ 16 ถึงวันที่ 25 ของรอบเดือน"
  ]) {
    const tokens = tokenize(source), state = new ParserState(source, tokens);
    const context = { state, tokens, limit: tokens.length } as HpsgClauseContext;
    const recognized = recognizeCycles(source, undefined, tokens), index = cycleSchedulesForContext(context);
    expect(recognized.length).toBeGreaterThan(1);
    expect(cycleSchedulesForContext(context)).toBe(index);
    const rule = cycleScheduleRule();
    for (let i = 0; i < tokens.length; i++) {
      const selected = recognized.find(cycle => cycle.start === tokens[i].sourceStart);
      expect(index.get(tokens[i].sourceStart)).toEqual(selected);
      const signs = rule.match(context, i);
      if (!selected) expect(signs).toEqual([]);
      else for (const sign of signs)
        expect(sign.tokens).toEqual(tokens.slice(i).filter(token => token.sourceStart < selected.end));
    }
  }
});
