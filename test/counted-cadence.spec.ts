import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, calculateTotalUnits, evaluateMedicationCondition, EventTiming, FhirPeriodUnit, formatSig,
  importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages
} from "../src";
import type { ParseOptions } from "../src";
import { cadenceNominalEnd, countFrequencyNominalAt, eventTimingPhraseRule, isScheduleLead, timeOfDayRule } from "../src/hpsg/rules/timing-rules";
import { lexInput } from "../src/lexer/lex";
import { ParserState } from "../src/parser-state";
import { tokenize } from "../src/parser";
import { sourceRangeAttachmentClass } from "../src/hpsg/procedural-context";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";

const query = {
  from: "2026-12-01T00:00:00Z", orderedAt: "2026-12-01T00:00:00Z", timeZone: "UTC",
  eventClock: { [EventTiming.Night]: "22:15" }
};

function views(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)];
}

describe("numerical guard and prospective course", () => {
  it.each([
    { locale: "en", dose: "Give 5 mL every 6 hours", guard: "if temperature is over 38 C",
      course: "for the next 2 days", name: "temperature", unit: "C", preview: "for 2 days" },
    { locale: "th", dose: "รับประทาน 5 มล. ทุก 6 ชั่วโมง", guard: "ถ้าไข้สูงกว่า 38 องศา",
      course: "ต่ออีก 2 วัน", name: "ไข้", unit: "องศา", preview: "2 วัน" }
  ])("keeps the comparison and treatment course independent in $locale", row => {
    const source = `${row.dose} ${row.guard} ${row.course}`;
    const parsed = parseSig(source, { locale: row.locale });
    const clause = parsed.meta.canonical.clauses[0];
    for (const [span, evidence] of [[row.guard, clause.evidence], [row.course, clause.schedule?.evidence]] as const) {
      const start = source.indexOf(span);
      expect(evidence).toContainEqual(expect.objectContaining({
        spans: [{ start, end: start + span.length, text: span }]
      }));
    }
    const at = (temperature: number) => (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
      evaluateMedicationCondition(condition, { [row.name]: temperature });
    for (const input of views(parsed)) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const [member] = members;
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
      expect(member.asNeeded).toBeFalsy();
      expect(member.predicate).toMatchObject({ kind: "measurement", name: row.name, operation: "gt", value: 38, unit: row.unit });
      const recurrence = member.schedule?.recurrence;
      expect(recurrence).toMatchObject({ period: 6, periodUnit: "h", courseLength: { value: 2 } });
      expect(recurrence?.courseLength?.code ?? recurrence?.courseLength?.unit).toBe("d");
      expect(recurrence?.anchors).toBeUndefined();
      const normalized = formatSig(input, "long", { locale: row.locale, realizationMode: "normalized" });
      expect(normalized).toContain(row.preview);
      expect(normalized).toContain(`38 ${row.unit}`);
      expect(nextDueDoses(input, { ...query, limit: 12, evaluateCondition: at(38) })).toEqual([]);
      expect(nextDueDoses(input, { ...query, limit: 12, evaluateCondition: at(39) })).toEqual(
        ["01", "02"].flatMap(day => ["00", "06", "12", "18"].map(hour => `2026-12-${day}T${hour}:00:00+00:00`))
      );
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day,
        evaluateCondition: at(39) })).toMatchObject({ totalUnits: 40, unit: "mL" });
    }
  });

  it("keeps the shared comparison head and both ends of a course range", () => {
    const parsed = parseSig("Take 1 tablet q6h if systolic BP is above 100 and below 150 for the next 2 to 3 days");
    for (const input of views(parsed)) {
      const [member] = importCanonicalCourse(input).stages[0].administrations;
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.predicate).toMatchObject({ kind: "all", conditions: [
        { kind: "measurement", name: "sbp", operation: "gt", value: 100 },
        { kind: "measurement", name: "sbp", operation: "lt", value: 150 }
      ] });
      const recurrence = member.schedule?.recurrence;
      expect(recurrence).toMatchObject({ period: 6, periodUnit: "h", courseLengthRange: { low: { value: 2 }, high: { value: 3 } } });
      for (const bound of [recurrence?.courseLengthRange?.low, recurrence?.courseLengthRange?.high]) {
        expect(bound?.code ?? bound?.unit).toBe("d");
      }
    }
  });

  it("distinguishes a prospective course from an observation window", () => {
    const observation = parseSig("Give 5 mL every 6 hours if temperature is over 38 C during 2 days");
    for (const input of views(observation)) {
      const [member] = importCanonicalCourse(input).stages[0].administrations;
      expect(member.predicate).toMatchObject({ kind: "text", text: "temperature is over 38 C during 2 days" });
      expect(member.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
      expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(member.schedule?.recurrence?.anchors).toBeUndefined();
    }
  });

  it("keeps the comparison and course on the first phase", () => {
    const parsed = parseSig("Take 1 tablet daily only if systolic BP exceeds 100 for the next 3 days then take 2 tablets once at bedtime");
    for (const input of views(parsed)) {
      const stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(2);
      const [first, second] = stages.map(stage => stage.administrations[0]);
      expect(first.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(first.predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "gt", value: 100 });
      expect(first.schedule?.recurrence).toMatchObject({ period: 1, periodUnit: "d", courseLength: { value: 3 } });
      expect(second.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(second.predicate).toBeUndefined();
      expect(second.schedule?.recurrence).toMatchObject({ count: 1, anchors: [EventTiming["Before Sleep"]] });
      expect(second.schedule?.recurrence?.courseLength).toBeUndefined();
    }
  });
});

describe("counted cadence composition", () => {
  it.each([
    { locale: "en", dose: "Take 1 tablet", count: "once", interval: "every 30 minutes to 1 hour",
      tail: "as needed for pain", period: 30, periodMax: 60, unit: FhirPeriodUnit.Minute,
      preview: "once every 30 to 60 minutes", maximumPerDay: 48 },
    { locale: "en", dose: "Take 1 tablet", count: "1 or 2 times", interval: "every 6 hours",
      tail: "as needed for pain", frequencyMax: 2, period: 6, unit: FhirPeriodUnit.Hour,
      preview: "1 to 2 times every 6 hours", maximumPerDay: 8 },
    { locale: "th", dose: "รับประทานครั้งละ 1 เม็ด", count: "1 ครั้ง", interval: "ทุก 6 ถึง 8 ชั่วโมง",
      tail: "เมื่อปวด", period: 6, periodMax: 8, unit: FhirPeriodUnit.Hour,
      preview: "1 ครั้ง ทุก 6 ถึง 8 ชั่วโมง", maximumPerDay: 4 },
    { locale: "th", dose: "รับประทานครั้งละ 1 เม็ด", count: "1 ถึง 2 ครั้ง", interval: "ทุก 6 ชั่วโมง",
      tail: "เมื่อปวด", frequencyMax: 2, period: 6, unit: FhirPeriodUnit.Hour,
      preview: "1 ถึง 2 ครั้ง ทุก 6 ชั่วโมง", maximumPerDay: 8 }
  ] as const)("preserves both count and interval in $locale $count $interval", row => {
    const cadence = row.count + " " + row.interval;
    const source = [row.dose, cadence, row.tail].join(" ");
    const parsed = parseSig(source, { locale: row.locale });
    expect(parsed.meta.canonical.clauses[0].evidence).toContainEqual(expect.objectContaining({
      spans: [expect.objectContaining({ text: cadence })]
    }));
    expect(parsed.longText).toContain(row.preview);
    for (const input of views(parsed)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.asNeeded).toBe(true);
      const recurrence = member.schedule?.recurrence;
      expect(recurrence).toMatchObject({ frequency: 1, period: row.period, periodUnit: row.unit });
      expect(recurrence?.frequencyMax).toBe("frequencyMax" in row ? row.frequencyMax : undefined);
      expect(recurrence?.periodMax).toBe("periodMax" in row ? row.periodMax : undefined);
      expect(recurrence?.count).toBeUndefined();
      expect(formatSig(input, "long", { locale: row.locale, realizationMode: "normalized" })).toContain(row.preview);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: row.maximumPerDay, unit: "tab", quantityKind: "maximum" });
    }
  });

  it("keeps independently authored alternation, daypart and course on the same schedule", () => {
    const parsed = parseSig("Take 1 tablet once every other night for 6 days");
    for (const input of views(parsed)) {
      const recurrence = importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence;
      expect(recurrence).toMatchObject({
        frequency: 1, period: 2, periodUnit: "d", anchors: [EventTiming.Night], courseLength: { value: 6 }
      });
      expect(recurrence?.count).toBeUndefined();
      expect(nextDueDoses(input, { ...query, limit: 4 })).toEqual([
        "2026-12-01T22:15:00+00:00", "2026-12-03T22:15:00+00:00", "2026-12-05T22:15:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 3, unit: "tab", quantityKind: "scheduled" });
    }
  });

  it("shares neither the interval nor the daypart with the other eye", () => {
    const parsed = parseSig("Instill 1 drop OD once every four hours and 2 drops OS once every night");
    for (const input of views(parsed)) {
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      const members = course.stages[0].administrations;
      expect(members).toHaveLength(2);
      expect(members.map(member => [member.target?.coding?.[0]?.code, member.amounts?.[0]?.quantity]))
        .toMatchObject([["1290032005", { value: 1, unit: "drop" }], ["1290031003", { value: 2, unit: "drop" }]]);
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 4, periodUnit: "h" });
      expect(members[0].schedule?.recurrence?.anchors).toBeUndefined();
      expect(members[1].schedule?.recurrence).toMatchObject({
        frequency: 1, period: 1, periodUnit: "d", anchors: [EventTiming.Night]
      });
    }
  });

  it("keeps runtime, recurrence and course length independent in an infusion", () => {
    const parsed = parseSig("Infuse 100 mL once every eight hours over 30 minutes for 2 days");
    for (const input of views(parsed)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 100, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({
        frequency: 1, period: 8, periodUnit: "h", occurrenceDuration: 30, occurrenceDurationUnit: "min",
        courseLength: { value: 2 }
      });
      expect(nextDueDoses(input, { ...query, limit: 8 })).toEqual(
        ["01", "02"].flatMap(day => ["00", "08", "16"].map(hour => `2026-12-${day}T${hour}:00:00+00:00`))
      );
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 600, unit: "mL", quantityKind: "scheduled" });
    }
  });

  it("keeps the second phase's daypart and PRN attached to its counted interval", () => {
    const parsed = parseSig("Take 1 tablet once every 8 hours for 2 days then take 2 tablets once every other night as needed for pain");
    for (const input of views(parsed)) {
      const stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(2);
      const first = stages[0].administrations[0], second = stages[1].administrations[0];
      expect(first.amounts?.[0].quantity?.value).toBe(1);
      expect(first.asNeeded).toBeFalsy();
      expect(first.schedule?.recurrence).toMatchObject({
        frequency: 1, period: 8, periodUnit: "h", courseLength: { value: 2 }
      });
      expect(second.amounts?.[0].quantity?.value).toBe(2);
      expect(second.asNeeded).toBe(true);
      expect(second.schedule?.recurrence).toMatchObject({
        frequency: 1, period: 2, periodUnit: "d", anchors: [EventTiming.Night]
      });
      expect(nextDueDoses(input, { ...query, limit: 8 }).slice(6)).toEqual([
        "2026-12-03T22:15:00+00:00", "2026-12-05T22:15:00+00:00"
      ]);
    }
  });

  it("keeps an unqualified single occurrence with its independent bedtime anchor", () => {
    const parsed = parseSig("Take 1 tablet once before bedtime");
    for (const input of views(parsed)) {
      const recurrence = importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence;
      expect(recurrence).toMatchObject({ count: 1, anchors: [EventTiming["Before Sleep"]] });
      expect(recurrence?.frequency).toBeUndefined();
      expect(recurrence?.period).toBeUndefined();
    }
  });
});

describe("cadence and guard after a dotted dose unit", () => {
  const english = {
    locale: "en", dose: "Take 5 mL.", guard: "if systolic BP is over 100", measurement: "systolic bp",
    predicateName: "sbp", measurementText: "SBP"
  } as const;
  const thai = {
    locale: "th", dose: "รับประทาน 5 มล.", guard: "ถ้าความดันตัวบนมากกว่า 100", measurement: "ความดันตัวบน",
    predicateName: "sbp", measurementText: "SBP"
  } as const;
  const twiceDaily = { frequency: 2, period: 1, periodUnit: "d" };
  const everyEightHours = { period: 8, periodUnit: "h" };

  it.each([
    { ...english, cadence: "B.I.D.", cadenceText: "twice daily", recurrence: twiceDaily, hours: ["08", "20"] },
    { ...english, cadence: "twice daily", cadenceText: "twice daily", recurrence: twiceDaily, hours: ["08", "20"] },
    { ...english, cadence: "q8 h", cadenceText: "every 8 hours", recurrence: everyEightHours, hours: ["00", "08", "16"] },
    { ...thai, cadence: "B.I.D.", cadenceText: "วันละ 2 ครั้ง", recurrence: twiceDaily, hours: ["08", "20"] },
    { ...thai, cadence: "วันละ 2 ครั้ง", cadenceText: "วันละ 2 ครั้ง", recurrence: twiceDaily, hours: ["08", "20"] }
  ])("keeps the measured dose, $cadence and predicate together in $locale", row => {
    const source = `${row.dose} ${row.cadence} ${row.guard}`;
    const parsed = parseSig(source, { locale: row.locale });
    const start = source.indexOf(row.cadence);
    expect(parsed.meta.canonical.clauses[0].schedule?.evidence).toContainEqual(expect.objectContaining({
      spans: [{ start, end: start + row.cadence.length, text: row.cadence }]
    }));
    const atPressure = (pressure: number) => (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
      evaluateMedicationCondition(condition, { [row.measurement]: pressure });

    for (const input of views(parsed)) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const [member] = members;
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject(row.recurrence);
      expect(member.predicate).toMatchObject({ kind: "measurement", name: row.predicateName, operation: "gt", value: 100 });
      const normalized = formatSig(input, "long", { locale: row.locale, realizationMode: "normalized" });
      expect(normalized).toContain(row.cadenceText);
      expect(normalized).toContain(row.measurementText);
      expect(normalized).toMatch(/\bSBP\s*>\s*100(?!\d|\.\d)/u);
      expect(nextDueDoses(input, { ...query, limit: row.hours.length, evaluateCondition: atPressure(100) })).toEqual([]);
      expect(nextDueDoses(input, { ...query, limit: row.hours.length, evaluateCondition: atPressure(110) }))
        .toEqual(row.hours.map(hour => `2026-12-01T${hour}:00:00+00:00`));
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day,
        evaluateCondition: atPressure(110) })).toMatchObject({ totalUnits: 5 * row.hours.length, unit: "mL" });
    }
  });

  it.each([
    { cadence: "q4-6h", expected: { period: 4, periodMax: 6, periodUnit: "h" } },
    { cadence: "every other breakfast", expected: { period: 2, periodUnit: "d", anchors: [EventTiming.Breakfast] } },
    { cadence: "every Monday", expected: { period: 1, periodUnit: "wk", dayOfWeek: ["mon"] } },
    { cadence: "first Monday of every month", expected: { period: 1, periodUnit: "mo", dayOfWeek: ["mon"], weekdayOrdinal: 1 } },
    { cadence: "at bedtime", expected: { anchors: [EventTiming["Before Sleep"]] } },
    { cadence: "once", expected: { count: 1 } }
  ])("preserves the distinct $cadence interpretation with the same guard", ({ cadence, expected }) => {
    const parsed = parseSig(`${english.dose} ${cadence} ${english.guard}`);
    for (const input of views(parsed)) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const [member] = members;
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject(expected);
      expect(member.schedule?.recurrence?.periodUnit).toBe("periodUnit" in expected ? expected.periodUnit : undefined);
      expect(member.predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "gt", value: 100 });
    }
  });

  it("keeps a separate guarded dose and counseling after a registered period", () => {
    const counseling = parseSig("Take 5 mL. q8h; if dizzy, contact your doctor");
    const secondDose = parseSig("Take 5 mL. Take 1 tablet q8h if systolic BP is over 100");
    for (const input of views(counseling)) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].schedule?.recurrence).toMatchObject(everyEightHours);
      expect(members[0].predicate).toBeUndefined();
      expect(formatSig(input, "long", { realizationMode: "normalized" })).toMatch(/if dizzy, contact your doctor/i);
    }
    for (const input of views(secondDose)) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
      expect(members[0].schedule?.recurrence?.period).toBeUndefined();
      expect(members[0].schedule?.recurrence?.periodUnit).toBeUndefined();
      expect(members[0].predicate).toBeUndefined();
      expect(members[1].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[1].schedule?.recurrence).toMatchObject(everyEightHours);
      expect(members[1].predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "gt", value: 100 });
    }
  });
});

describe("counted registered event phrases", () => {
  it.each([
    { count: "1 or 2 times", event: "morning meal", expected: EventTiming.Breakfast, frequencyMax: 2 },
    { count: "1 or 2 times", event: "the morning meal", expected: EventTiming.Breakfast, frequencyMax: 2 },
    { count: "1 or 2 times", event: "breakfast", expected: EventTiming.Breakfast, frequencyMax: 2 },
    { count: "1 or 2 times", event: "morning", expected: EventTiming.Morning, frequencyMax: 2 },
    { count: "once", event: "breakfast", expected: EventTiming.Breakfast, frequencyMax: undefined }
  ])("retains the complete $event event and authored frequency ($count)", ({ count, event, expected, frequencyMax }) => {
    const cadence = count + " every " + event;
    const source = "Take 1 tablet " + cadence;
    const parsed = parseSig(source);
    const before = JSON.stringify(parsed);
    expect.soft(parsed.meta.canonical.clauses[0].evidence).toContainEqual(expect.objectContaining({
      spans: [{ start: source.indexOf(cadence), end: source.length, text: cadence }]
    }));
    for (const input of views(parsed)) {
      const inputBefore = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect.soft(members[0].schedule?.recurrence).toMatchObject({
        frequency: 1, period: 1, periodUnit: "d", anchors: [expected]
      });
      expect(members[0].schedule?.recurrence?.frequencyMax).toBe(frequencyMax);
      expect(members[0].schedule?.recurrence?.count).toBeUndefined();
      expect(members[0].asNeeded).toBeFalsy();
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(inputBefore);
    }
    expect(parsed.input).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it("keeps consumed tokens, clause bounds and unlicensed articles out of a counted event", () => {
    const tokens = lexInput("1 or 2 times every morning meal");
    const meal = tokens.findIndex(token => token.original === "meal");
    expect(meal).toBeGreaterThan(0);
    for (const context of [
      { tokens, limit: meal },
      { tokens, state: { consumed: new Set([tokens[meal].index]) } }
    ]) {
      expect(countFrequencyNominalAt(context, 0)).toMatchObject({
        end: meal, schedule: {
          frequency: 1, frequencyMax: 2, period: 1, periodUnit: "d", when: [EventTiming.Morning]
        }
      });
    }
    expect(countFrequencyNominalAt({ tokens: lexInput("1 or 2 times every a morning meal") }, 0)).toBeUndefined();
  });

  it.each([
    { count: "once", event: "morning meal", expected: EventTiming.Breakfast, frequencyMax: undefined },
    { count: "once", event: "breakfast", expected: EventTiming.Breakfast, frequencyMax: undefined },
    { count: "once", event: "morning", expected: EventTiming.Morning, frequencyMax: undefined },
    { count: "1 or 2 times", event: "morning meal", expected: EventTiming.Breakfast, frequencyMax: 2 },
    { count: "1 or 2 times", event: "breakfast", expected: EventTiming.Breakfast, frequencyMax: 2 },
    { count: "once", event: "lunch", expected: EventTiming.Lunch, frequencyMax: undefined },
    { count: "once", event: "dinner", expected: EventTiming.Dinner, frequencyMax: undefined },
    { count: "once", event: "evening", expected: EventTiming.Evening, frequencyMax: undefined },
    { count: "once", event: "night", expected: EventTiming.Night, frequencyMax: undefined },
    { count: "", event: "breakfast", expected: EventTiming.Breakfast, frequencyMax: undefined },
    { count: "", event: "lunch", expected: EventTiming.Lunch, frequencyMax: undefined },
    { count: "", event: "dinner", expected: EventTiming.Dinner, frequencyMax: undefined },
    { count: "", event: "evening", expected: EventTiming.Evening, frequencyMax: undefined },
    { count: "", event: "morning meal", expected: EventTiming.Breakfast, frequencyMax: undefined },
    { count: "", event: "morning", expected: EventTiming.Morning, frequencyMax: undefined },
    { count: "", event: "night", expected: EventTiming.Night, frequencyMax: undefined }
  ])("composes an alternate-day cadence with $event ($count)", ({ count, event, expected, frequencyMax }) => {
    const cadence = (count ? count + " " : "") + "every other " + event;
    const source = "Take 1 tablet " + cadence;
    const parsed = parseSig(source);
    const before = JSON.stringify(parsed);
    expect.soft(parsed.meta.canonical.clauses[0].evidence).toContainEqual(expect.objectContaining({
      spans: [{ start: source.indexOf(cadence), end: source.length, text: cadence }]
    }));
    for (const input of views(parsed)) {
      const inputBefore = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect.soft(members[0].schedule?.recurrence).toMatchObject({
        period: 2, periodUnit: "d", anchors: [expected]
      });
      expect(members[0].schedule?.recurrence?.frequency).toBe(count ? 1 : undefined);
      expect(members[0].schedule?.recurrence?.frequencyMax).toBe(frequencyMax);
      expect(members[0].schedule?.recurrence?.count).toBeUndefined();
      expect(members[0].asNeeded).toBeFalsy();
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(inputBefore);
    }
    expect(parsed.input).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });

  it("keeps an alternate-day counted event within available token bounds", () => {
    const tokens = lexInput("once every other morning meal");
    const meal = tokens.findIndex(token => token.original === "meal");
    expect(meal).toBeGreaterThan(0);
    for (const context of [
      { tokens, limit: meal },
      { tokens, state: { consumed: new Set([tokens[meal].index]) } }
    ]) {
      expect(countFrequencyNominalAt(context, 0)).toMatchObject({
        end: meal, schedule: { frequency: 1, period: 2, periodUnit: "d", when: [EventTiming.Morning] }
      });
    }
  });
});

describe("FULL6203456970 daily event after a dotted dose", () => {
  it("binds the temperature guard to the complete every-breakfast recurrence", () => {
    const source = "Give 5 mL. every breakfast if temperature is over 38 C";
    const parsed = parseSig(source), saved = JSON.stringify(parsed);
    const options = { ...query, eventClock: { [EventTiming.Breakfast]: "08:00" } };
    const at = (value: number) => (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
      evaluateMedicationCondition(condition, { temperature: value });
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext))), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
      expect(members[0].schedule?.recurrence).toMatchObject({
        period: 1, periodUnit: "d", anchors: [EventTiming.Breakfast]
      });
      expect(members[0].predicate).toMatchObject({
        kind: "measurement", name: "temperature", operation: "gt", value: 38, unit: "C"
      });
      expect(nextDueDoses(input, { ...options, limit: 2, evaluateCondition: at(38) })).toEqual([]);
      expect(nextDueDoses(input, { ...options, limit: 2, evaluateCondition: at(39) }))
        .toEqual(["2026-12-01T08:00:00+00:00", "2026-12-02T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day,
        evaluateCondition: at(39) })).toMatchObject({ totalUnits: 10, unit: "mL" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});

describe("FULL6203855486 alternate-event cadence and dotted weekday", () => {
  it("keeps the exact dotted weekday dose and temperature guard", () => {
    const source = "Give 5 mL. every Monday if temperature is over 38 C";
    const parsed = parseSig(source);
    const inputs = [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
      structuredClone(parsed.fhirNext)];
    const options = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
    for (const input of inputs) {
      const before = JSON.stringify(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts[0].quantity).toMatchObject({ value: 5, unit: "mL" });
      expect(members[0].schedule?.recurrence).toMatchObject({ period: 1, periodUnit: "wk", dayOfWeek: ["mon"] });
      expect(members[0].predicate).toMatchObject({ kind: "measurement", name: "temperature", operation: "gt", value: 38, unit: "C" });
      const at = (temperature: number) => (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
        evaluateMedicationCondition(condition, { temperature });
      expect(nextDueDoses(input, { ...options, evaluateCondition: at(38) })).toEqual([]);
      expect(nextDueDoses(input, { ...options, evaluateCondition: at(39) }).map(value => value.slice(0, 10)))
        .toEqual(["2027-01-04", "2027-01-11"]);
      expect(calculateTotalUnits({ dosage: input, ...options, evaluateCondition: at(39), durationValue: 14, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 10, unit: "mL" });
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toContain("38 C");
        expect(text).toContain(locale === "en" ? "Monday" : "จันทร์");
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("preserves the complete alternate-meal instruction without inventing a day interval", () => {
    const source = "Take 1 tablet every other meal";
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!,
      structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)), structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence?.period).toBeUndefined();
      expect(members[0].schedule?.recurrence?.anchors).toBeUndefined();
      const options = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z",
        timeZone: "UTC", eventClock: { C: "12:00" }, limit: 4 };
      expect(nextDueDoses(input, options)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...options, durationValue: 14, durationUnit: "d" }))
        .toThrow(/no executable frequency or dosing time/);
      expect(course.instruction).toBe(source);
      for (const locale of ["en", "th"]) {
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase())
          .toContain("every other meal");
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("FULL6206779878 counted alternate event ownership", () => {
  it.each(["meal", "breakfast"])("retains the complete counted alternate %s", event => {
    const cadence = "once every other " + event, source = "Take 1 tablet " + cadence;
    const tokens = lexInput(cadence);
    expect(cadenceNominalEnd({ tokens }, 0)).toBe(tokens.length);
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    const options = {
      orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
      timeZone: "UTC", eventClock: { CM: "08:00" }, limit: 2
    };
    for (const input of [parsed.meta.canonical.course!,
      structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)), structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      if (event === "meal") {
        expect(members[0].schedule?.recurrence).toBeUndefined();
        expect(nextDueDoses(input, options)).toEqual([]);
        expect(() => calculateTotalUnits({ dosage: input, ...options, durationValue: 5, durationUnit: "d" }))
          .toThrow(/frequency|dosing time/u);
        for (const locale of ["en", "th"]) {
          const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
          expect(text.toLowerCase()).toContain(cadence);
          expect(text).not.toMatch(/once daily|วันละครั้ง/iu);
        }
      } else {
        expect(members[0].schedule?.recurrence).toMatchObject({
          frequency: 1, period: 2, periodUnit: "d", anchors: ["CM"]
        });
        expect(nextDueDoses(input, options)).toEqual([
          "2027-01-01T08:00:00+00:00", "2027-01-03T08:00:00+00:00"
        ]);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 5, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 3, unit: "tab" });
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toContain("every other day with breakfast");
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .toContain("วันเว้นวัน พร้อมอาหารเช้า");
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});

describe("FULL6207383981 frequency ranges over alternate events", () => {
  it.each(["meal", "breakfast"])("preserves the complete frequency range over every other %s", event => {
    const cadence = "1 or 2 times every other " + event, source = "Take 1 tablet " + cadence;
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    const options = {
      from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z",
      timeZone: "UTC", eventClock: { CM: "08:00", C: "12:00" }, limit: 2
    };
    for (const input of [parsed.meta.canonical.course!,
      structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)), structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      if (event === "meal") {
        expect(members[0].schedule?.recurrence).toBeUndefined();
        expect(nextDueDoses(input, options)).toEqual([]);
        expect(() => calculateTotalUnits({ dosage: input, ...options, durationValue: 4, durationUnit: "d" }))
          .toThrow(/frequency|dosing time/u);
        for (const locale of ["en", "th"]) {
          expect(formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase())
            .toContain(cadence);
        }
      } else {
        expect(members[0].schedule?.recurrence).toMatchObject({
          frequency: 1, frequencyMax: 2, period: 2, periodUnit: "d", anchors: ["CM"]
        });
        expect(nextDueDoses(input, options)).toEqual([
          "2027-01-04T08:00:00+00:00", "2027-01-06T08:00:00+00:00"
        ]);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 4, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 4, unit: "tab", quantityKind: "maximum" });
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toContain("1 to 2 times every 2 days with breakfast");
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .toContain("1 ถึง 2 ครั้ง ทุก 2 วัน พร้อมอาหารเช้า");
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});

describe("FULL621116 complete counted and listed meal nominals", () => {
  const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC" };
  it("keeps a complete registered night feed in a counted alternate cadence", () => {
    const options: ParseOptions = { instructionConceptMap: {
      "night feed": { code: "night-feed", display: "night feed", role: AdviceArgumentRole.MealState }
    } };
    for (const qualified of [true, false]) {
      const source = "Take 1 tablet once every other night" + (qualified ? " feed" : "");
      const parsed = parseSig(source, options), original = JSON.stringify(parsed), optionsBefore = JSON.stringify(options);
      for (const input of [parsed.meta.canonical.course!,
        JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const saved = JSON.stringify(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        const query = { ...timing, eventClock: { NIGHT: "22:00" }, limit: 2 };
        if (qualified) {
          expect(members[0].schedule?.recurrence?.anchors).toBeUndefined();
          expect(members[0].schedule?.recurrence?.period).toBeUndefined();
          expect(nextDueDoses(input, query)).toEqual([]);
          expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: "d" }))
            .toThrow(/no executable frequency/);
          for (const locale of ["en", "th"])
            expect(formatSig(input, "long", { locale, realizationMode: "normalized" }))
              .toContain(locale === "en" ? "Once every other night feed" : "once every other night feed");
        } else {
          expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 2, periodUnit: "d", anchors: ["NIGHT"] });
          expect(nextDueDoses(input, query)).toEqual(["2027-01-01T22:00:00+00:00", "2027-01-03T22:00:00+00:00"]);
          expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: "d" }))
            .toMatchObject({ totalUnits: 2, unit: "tab" });
        }
        expect(course.instruction).toBe(source);
        expect(JSON.stringify(input)).toBe(saved);
      }
      expect(JSON.stringify(parsed)).toBe(original);
      expect(JSON.stringify(options)).toBe(optionsBefore);
    }
  });

  it.each([
    ["breakfast with milk", "breakfast with milk and dinner"],
    ["dinner with milk", "breakfast and dinner with milk"]
  ])("keeps the complete simple measured list with %s", (nominal, list) => {
    const instruction = "30 minutes before " + list, source = "Take 1 tablet " + instruction;
    const options: ParseOptions = { instructionConceptMap: {
      [nominal]: { code: "qualified-meal", display: nominal, role: AdviceArgumentRole.MealState }
    } };
    const parsed = parseSig(source, options), original = JSON.stringify(parsed), optionsBefore = JSON.stringify(options);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence?.anchors ?? []).toEqual([]);
      expect(members[0].choice).toBeUndefined();
      const query = { ...timing, eventClock: { CM: "08:00", CV: "18:00" }, limit: 2 };
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: "d" }))
        .toThrow(/no executable frequency/);
      for (const locale of ["en", "th"])
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toContain(instruction);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
    expect(JSON.stringify(options)).toBe(optionsBefore);
  });
});

describe("review621209 complete selected temporal constituents", () => {
  const options = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
    timeZone: "UTC", limit: 2, eventClock: { CM: "08:00", MORN: "09:00" },
    frequencyDefaults: { byFrequency: { "freq:1/d": ["12:00"] } } };
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const forms = (parsed: ReturnType<typeof parseSig>) => [
    parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)
  ];
  it.each([
    ["once morning meal", EventTiming.Breakfast, "08:00"],
    ["once morning", EventTiming.Morning, "09:00"],
    ["once every morning meal", EventTiming.Breakfast, "08:00"]
  ])("binds the complete adjacent counted event %s", (cadence, event, clock) => {
    const tokens = lexInput(cadence);
    expect(cadenceNominalEnd({ tokens }, 0)).toBe(tokens.length);
    expect(countFrequencyNominalAt({ tokens }, 0)).toMatchObject({
      end: tokens.length, schedule: { frequency: 1, period: 1, periodUnit: "d", when: [event] }
    });
    const source = "Take 1 tablet " + cadence, parsed = parseSig(source), saved = JSON.stringify(parsed);
    for (const input of forms(parsed)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence).toMatchObject({
        frequency: 1, period: 1, periodUnit: "d", anchors: [event]
      });
      expect(nextDueDoses(input, options)).toEqual([
        "2027-01-01T" + clock + ":00+00:00", "2027-01-02T" + clock + ":00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      for (const style of ["short", "long"] as const) {
        const en = formatSig(input, style, { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, style, { locale: "th", realizationMode: "normalized" });
        expect(en).toContain(style === "short" ? event : event === EventTiming.Breakfast ? "breakfast" : "morning");
        expect(th).toContain(event === EventTiming.Breakfast ? "อาหารเช้า" : "ตอนเช้า");
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each(["exercise ends", "exercise"])("retains the complete measured activity %s", event => {
    const source = "Inhale 2 puffs 30 minutes before " + event, parsed = parseSig(source);
    for (const input of forms(parsed)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts[0].quantity).toMatchObject({ value: 2, unit: "puff" });
      const timings = members[0].schedule?.recurrence?.activityTiming;
      if (event === "exercise") {
        expect(timings).toHaveLength(1);
        expect(timings![0]).toMatchObject({ relation: "before",
          activity: { text: event, coding: { code: "256235009" } }, offset: 30 });
      } else {
        // The existing phase-aware owner retains the complete authored offset;
        // it must not invent an executable start-of-exercise anchor.
        expect(timings).toBeUndefined();
        expect(members[0].additionalInstructions).toEqual(expect.arrayContaining([
          expect.objectContaining({ text: "30 minutes before exercise ends" })
        ]));
      }
      for (const locale of ["en", "th"]) for (const style of ["short", "long"] as const) {
        const text = formatSig(input, style, { locale, realizationMode: "normalized" });
        if (event === "exercise" || style === "long") {
          expect(text).toContain(event === "exercise" && locale === "th" ? "ออกกำลังกาย" : event);
          expect(text).toContain("30");
          if (event === "exercise") expect(text).toMatch(locale === "en"
            ? /30\s*min(?:ute)?s?\.?\s+before\s+exercise/iu : /(?:30\s*นาที\s*ก่อน\s*ออกกำลังกาย|ก่อน\s*ออกกำลังกาย\s*30\s*นาที)/u);
          if (event === "exercise ends" && style === "long")
            expect(text).toContain("30 minutes before exercise ends");
        } else expect(text).not.toContain("before exercise");
        expect(text).not.toMatch(/\. Ends|\. ends/u);
      }
      expect(nextDueDoses(input, options)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" }))
        .toThrow(event === "exercise" ? /activity.*resolved administration times/iu : /no executable frequency/iu);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(parsed.input).toBe(source);
  });

  it.each([
    "Rinse mouth before or 30 minutes after breakfast",
    "Take 1 tablet daily; rinse mouth before or 30 minutes after breakfast"
  ])("leaves a procedure-owned measured choice with its actual frame: %s", source => {
    const tokens = tokenize(source), start = tokens.findIndex(token => token.original === "before");
    const context = { state: new ParserState(source, tokens), tokens, limit: tokens.length,
      dateSpans: [], clinicalCache: {}, deps: {} } as HpsgClauseContext;
    expect(sourceRangeAttachmentClass(context, tokens[start].sourceStart, tokens[tokens.length - 1].sourceEnd))
      .toBe("procedure");
    expect(eventTimingPhraseRule().match(context, start).some(sign => sign.synsem.head.schedule?.eventAlternatives))
      .toBe(false);
    const parsed = parseSig(source), saved = JSON.stringify(parsed);
    for (const input of forms(parsed)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1); expect(members[0].choice).toBeUndefined();
      expect(members[0].schedule?.recurrence?.anchors).toBeUndefined();
      const rinse = members[0].syntax?.instructionGraph?.actions.find(action => action.predicate.lemma === "rinse_mouth");
      expect(rinse?.sourceText).toContain("before or 30 minutes after breakfast");
      if (source.startsWith("Take")) {
        expect(members[0].amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(nextDueDoses(input, options)).toEqual(["2027-01-01T12:00:00+00:00", "2027-01-02T12:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 2, unit: "tab" });
      } else {
        expect(members[0].amounts).toBeUndefined();
        expect(nextDueDoses(input, options)).toEqual([]);
      }
      expect(course.instruction).toBe(source); expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("keeps both measured choices on the actual administration", () => {
    const source = "Take 1 tablet before or 30 minutes after breakfast", parsed = parseSig(source);
    for (const input of forms(parsed)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members.map(member => member.schedule?.recurrence)).toMatchObject([
        { anchors: ["ACM"] }, { anchors: ["PCM"], offset: 30 }
      ]);
      expect(members.map(member => member.amounts[0].quantity)).toMatchObject([{ value: 1, unit: "tab" }, { value: 1, unit: "tab" }]);
      expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
      for (const [index, clock] of ["08:00", "08:30"].entries()) {
        const choice = members[index].choice!;
        const selected = { ...options, alternativeChoices: { [choice.groupId]: choice.branchId } };
        expect(nextDueDoses(input, selected)).toEqual([
          "2027-01-01T" + clock + ":00+00:00", "2027-01-02T" + clock + ":00+00:00"
        ]);
        expect(calculateTotalUnits({ dosage: input, ...selected, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 2, unit: "tab" });
      }
      expect(() => nextDueDoses(input, options)).toThrow(/Choose one branch/u);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("FULL621260 suffix-aware schedule lookahead", () => {
  it.each(["8 นาฬิกา", "8 am", "8"] as const)("uses the complete registered clock at %s", clock => {
    const source = "Take 1 tablet at " + clock, tokens = tokenize(source);
    const context = { state: new ParserState(source, tokens), tokens, limit: tokens.length,
      dateSpans: [], clinicalCache: {}, deps: {} } as HpsgClauseContext;
    const start = tokens.findIndex(token => token.original === "at");
    expect(isScheduleLead(context, start)).toBe(clock !== "8");
    const signs = timeOfDayRule().match(context, start);
    if (clock === "8") { expect(signs).toEqual([]); return; }
    expect(signs).toContainEqual(expect.objectContaining({ synsem: expect.objectContaining({
      head: { schedule: { timeOfDay: ["08:00:00"] } }
    }) }));
    const parsed = parseSig(source), saved = JSON.stringify(parsed);
    for (const input of views(parsed)) {
      const before = JSON.stringify(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
      expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([
        "2026-12-01T08:00:00+00:00", "2026-12-02T08:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("8:00 am");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("08:00");
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});


import { recurrenceFillsSpan as d9RecurrenceFillsSpan } from "../src/hpsg/rules/timing-rules";
describe("FULL622223 dotted-dose event recurrence bridge", () => {
  it.each([{ source: "every breakfast", recurring: true }, { source: "at breakfast", recurring: false }])(
    "uses the existing event owner for $source", ({ source, recurring }) => {
      const tokens = tokenize(source);
      const context = { state: new ParserState(source, tokens), tokens, limit: tokens.length,
        dateSpans: [], clinicalCache: {}, deps: {} } as HpsgClauseContext;
      const signs = eventTimingPhraseRule().match(context, 0);
      expect(signs.some(sign => sign.synsem.head.schedule?.when?.includes(EventTiming.Breakfast))).toBe(true);
      expect(signs.some(sign => sign.synsem.head.schedule?.periodUnit === FhirPeriodUnit.Day)).toBe(recurring);
      expect(d9RecurrenceFillsSpan(context, 0, tokens.length)).toBe(recurring);
    });
});



const q626717Views = (parsed: ReturnType<typeof parseSig>) => [
  parsed.meta.canonical.course!,
  structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
  structuredClone(parsed.fhirNext)
];
const q626717Query = {
  from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
  timeZone: "UTC", limit: 4
};

describe("FULL6267172150 complete numeric course ownership", () => {
  it("I08 retains the complete mixed prospective course without moving an observation duration", () => {
    const sources = [
      "Give 5 mL every 6 hours if temperature is over 38 C for the next 1 and a half days",
      "Give 5 mL every 6 hours if temperature is over 38 C for the next 1.5 days",
      "Give 5 mL every 6 hours if temperature is over 38 C for another week"
    ];
    for (const [sourceIndex, source] of sources.entries()) {
      const parsed = parseSig(source), original = structuredClone(parsed);
      for (const [formIndex, input] of q626717Views(parsed).entries()) {
        const before = structuredClone(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        const member = members[0], recurrence = member.schedule?.recurrence;
        expect(member.amounts[0].quantity).toMatchObject({ value: 5, unit: "mL" });
        expect(recurrence).toMatchObject({ period: 6, periodUnit: FhirPeriodUnit.Hour });
        expect(recurrence?.courseLength).toMatchObject({
          value: sourceIndex === 2 ? 1 : 1.5,
          unit: sourceIndex === 2 ? (formIndex === 0 ? "wk" : "week") : (formIndex === 0 ? "d" : "days")
        });
        expect(member.predicate).toBeDefined();
        expect(member.predicate).toMatchObject({ kind: "measurement", operation: "gt", value: 38 });
        expect(evaluateMedicationCondition(member.predicate!, { temperature: 39 })).toBe(true);
        expect(evaluateMedicationCondition(member.predicate!, { temperature: 37 })).toBe(false);
        expect(evaluateMedicationCondition(member.predicate!, { temperature: 38 })).toBe(false);
        const options = { ...q626717Query,
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { temperature: 39 }) };
        expect(nextDueDoses(input, options)).toEqual([
          "2027-01-01T00:00:00+00:00", "2027-01-01T06:00:00+00:00",
          "2027-01-01T12:00:00+00:00", "2027-01-01T18:00:00+00:00"
        ]);
        if (sourceIndex !== 2) {
          // Request beyond the stop: the seventh slot would coincide with the exclusive end.
          expect(nextDueDoses(input, { ...options, limit: 8 })).toStrictEqual([
            "2027-01-01T00:00:00+00:00", "2027-01-01T06:00:00+00:00",
            "2027-01-01T12:00:00+00:00", "2027-01-01T18:00:00+00:00",
            "2027-01-02T00:00:00+00:00", "2027-01-02T06:00:00+00:00"
          ]);
        } else {
          const week = ["01", "02", "03", "04", "05", "06", "07"].flatMap(day =>
            ["00", "06", "12", "18"].map(hour => "2027-01-" + day + "T" + hour + ":00:00+00:00"));
          expect(nextDueDoses(input, { ...options, limit: 29 })).toStrictEqual(week);
          expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 8, durationUnit: FhirPeriodUnit.Day }))
            .toMatchObject({ totalUnits: 140, unit: "mL" });
        }
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: sourceIndex === 2 ? 40 : 30, unit: "mL" });
        expect(nextDueDoses(input, { ...options,
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { temperature: 38 }) })).toEqual([]);
        for (const locale of ["en", "th"] as const) {
          const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
          expect(text).toContain("38");
          // The Thai provider retains the source name when no localized observation is registered.
          expect(text).toMatch(locale === "en"
            ? /\bonly if temperature\s*>\s*38\s*C\b/iu
            : /เฉพาะเมื่อ\s*(?:temperature|อุณหภูมิ)\s*>\s*38\s*C\b/iu);
          expect(text).toContain(sourceIndex === 2 ? "1" : "1.5");
          expect(text).toContain(locale === "th"
            ? sourceIndex === 2 ? "เป็นเวลา 1 สัปดาห์" : "เป็นเวลา 1.5 วัน"
            : sourceIndex === 2 ? "for 1 week" : "for 1.5 days");
        }
        expect(input).toStrictEqual(before);
      }
      expect(parsed).toStrictEqual(original);
    }
    const parsed = parseSig("Give 5 mL every 6 hours if temperature is over 38 C for 1 and a half days");
    const original = structuredClone(parsed);
    for (const input of q626717Views(parsed)) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(member.predicate).toMatchObject({
        kind: "text", text: "temperature is over 38 C for 1 and a half days"
      });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("1 and a half days");
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(original);
  });

  it("B01 preserves the infusion amount and authored compact mixed runtime endpoints", () => {
    for (const [source, maximum] of [
      ["Infuse 500 mL over 1–2 and a half hours", 2.5],
      ["Infuse 500 mL over 1 to 2 and a half hours", 2.5],
      ["Infuse 500 mL over 1–2 hours", 2]
    ] as const) {
      const parsed = parseSig(source), original = structuredClone(parsed);
      for (const input of q626717Views(parsed)) {
        const before = structuredClone(input), members = importCanonicalCourse(input).stages[0].administrations;
        expect(members).toHaveLength(1);
        expect(members[0].amounts[0].quantity).toMatchObject({ value: 500, unit: "mL" });
        const runtime = members[0].schedule?.recurrence?.occurrenceDurationRange;
        expect(runtime).toMatchObject({ low: { value: 1, unit: "h" }, high: { value: maximum, unit: "h" } });
        expect(nextDueDoses(input, q626717Query)).toEqual(["2027-01-01T00:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...q626717Query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 500, unit: "mL" });
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toContain("over 1 hour to " + maximum + " hours");
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .toContain("1 ชั่วโมง ถึง " + maximum + " ชั่วโมง");
        expect(input).toStrictEqual(before);
      }
      expect(parsed).toStrictEqual(original);
    }
  });
});
