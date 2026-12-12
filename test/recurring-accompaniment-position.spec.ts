import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, getInstructionActionLocaleAdapter, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, registerInstructionActionLocaleAdapter, toFhirR5Dosages } from "../src";
import type { MedicationConditionEvaluator } from "../src/types";

const from = "2027-01-04T00:00:00Z";
const first = "Take 1 tablet every morning with food";
const second = "2 tablets every evening after dinner";
const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 1, durationUnit: FhirPeriodUnit.Day,
  eventClock: { CM: "07:15", MORN: "07:15", PCV: "19:45" }, limit: 12 };

it.each([
  ...[" and ", ", ", "; ", ". ", " "].map(link =>
    ({ source: first + link + second + ", if dizzy hold the morning dose.", skip: 0 })),
  { source: first + " and " + second + "; If SBP < 90, hold the morning dose", skip: 0 },
  { source: first + " and " + second + "; If SBP < 90, hold the evening dose", skip: 1 }
])("keeps two authored amounts and the named recipient in $source", ({ source, skip }) => {
  const p = parseSig(source, { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
    toFhirR5Dosages(p.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    if (rows[0].schedule?.recurrence?.anchors?.[0] !== "CM") {
      expect(rows[0].schedule?.recurrence?.anchors).toEqual(["MORN"]);
      expect(p.fhir[0].additionalInstruction?.some(value => value.text?.includes("food"))).toBe(true);
    }
    expect(rows.map(row => row.amounts?.[0].quantity)).toMatchObject([{ value: 1, unit: "tab" }, { value: 2, unit: "tab" }]);
    expect(rows[1].schedule?.recurrence?.anchors).toEqual(["PCV"]);
    expect(rows.map(row => row.syntax?.instructionGraph?.actions.filter(a => a.predicate.lemma === "hold").length ?? 0))
      .toEqual(skip === 0 ? [1, 0] : [0, 1]);
    for (const active of [true, false]) {
      const evaluateCondition: MedicationConditionEvaluator = condition =>
        evaluateMedicationCondition(condition, { dizzy: active, sbp: active ? 89 : 90 });
      const options = { ...query, evaluateCondition };
      const due = nextDueDosesDetailed(dosage, options).filter(dose => dose.time < "2027-01-05");
      const clocks = ["07:15", "19:45"];
      expect(due.map(dose => dose.time.slice(11, 16))).toEqual(active ? [clocks[1 - skip]] : clocks);
      expect(calculateTotalUnits({ ...options, dosage }).totalUnits).toBe(active ? 2 - skip : 3);
    }
  }
}, 30000);

it.each(["; ", ". ", " "])("keeps the earlier held position across three commands joined with %j", link => {
  const source = ["Take 1 tablet at 08:00", "take 2 tablets at 14:00", "take 3 tablets at 20:00"].join(link) +
    ", hold the morning dose if dizzy.";
  const p = parseSig(source, { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
    toFhirR5Dosages(p.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    for (const active of [true, false]) {
      const evaluateCondition: MedicationConditionEvaluator = condition => evaluateMedicationCondition(condition, { dizzy: active });
      const options = { ...query, evaluateCondition };
      const due = nextDueDosesDetailed(dosage, options).filter(d => d.time < "2027-01-05");
      expect(due.map(d => d.time.slice(11, 16))).toEqual(active ? ["14:00", "20:00"] : ["08:00", "14:00", "20:00"]);
      expect(calculateTotalUnits({ ...options, dosage }).totalUnits).toBe(active ? 5 : 6);
    }
  }
});

it.each(["; ", " "])("preserves each imperative even when a bounded hold remains unresolved across %j", link => {
  const p = parseSig(first + link + "take " + second + ". Hold the morning dose for 2 days if dizzy.", { locale: "en" });
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
    toFhirR5Dosages(p.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    expect(importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations)
      .map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    const week = { ...query, dosage, durationValue: 7 };
    expect(() => calculateTotalUnits({ ...week,
      evaluateCondition: condition => evaluateMedicationCondition(condition, { dizzy: true }) }))
      .toThrow(expect.objectContaining({ code: "condition-allocation-unresolved" }));
    expect(calculateTotalUnits({ ...week,
      evaluateCondition: condition => evaluateMedicationCondition(condition, { dizzy: false }) }).totalUnits).toBe(21);
  }
});

it("preserves a bounded hold when the duration cannot be allocated", () => {
  const p = parseSig(first + " and " + second + "; If SBP < 90, hold the morning dose for 2 days", { locale: "en" });
  const evaluateCondition: MedicationConditionEvaluator = condition => evaluateMedicationCondition(condition, { sbp: 89 });
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
    toFhirR5Dosages(p.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    expect(() => calculateTotalUnits({ ...query, dosage, evaluateCondition }))
      .toThrow(expect.objectContaining({ code: "condition-allocation-unresolved" }));
    expect(calculateTotalUnits({ ...query, dosage,
      evaluateCondition: condition => evaluateMedicationCondition(condition, { sbp: 90 }) }).totalUnits).toBe(3);
  }
}, 30000);

it("allocates the two Thai amounts to their own meals", () => {
  const p = parseSig("รับประทานครั้งละ 1 เม็ดทุกเช้าพร้อมอาหาร และ 2 เม็ดทุกเย็นหลังอาหารเย็น", { locale: "th" });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
    toFhirR5Dosages(p.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    expect(rows.map(m => m.schedule?.recurrence?.anchors)).toEqual([["CM"], ["PCV"]]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(3);
  }
}, 30000);

it("preserves separate measurements when the second imperative is explicit", () => {
  const p = parseSig(first + "; take " + second + ", if dizzy hold the morning dose.", { locale: "en" });
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
    toFhirR5Dosages(p.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 2]);
  }
}, 30000);

it.each([
  ...[" and ", ", ", "; ", ". ", " "].map(link => ({
    source: first + link + "take " + second + ", if dizzy hold the morning dose.", locale: "en" as const
  })),
  ...[" และ ", ", ", "; ", ". ", " "].map(link => ({
    source: "กิน 1 เม็ดทุกเช้าพร้อมอาหาร" + link + "กิน 2 เม็ดทุกเย็นหลังอาหารเย็น ถ้าเวียนหัวให้งดมื้อเช้า",
    locale: "th" as const
  })),
  { source: "Take 1 tablet at 08:00; take 2 tablets at 20:00, hold the morning dose if dizzy.", locale: "en" as const }
])("keeps the named hold on its own measured imperative in $source", ({ source, locale }) => {
  const p = parseSig(source, { locale });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
    toFhirR5Dosages(p.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const rows = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
    expect(rows.map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    expect(rows.map(m => m.syntax?.instructionGraph?.actions.some(a =>
      a.predicate.lemma === (locale === "th" ? "avoid" : "hold")) ?? false)).toEqual([true, false]);
    for (const active of [true, false]) {
      const evaluateCondition: MedicationConditionEvaluator = condition =>
        evaluateMedicationCondition(condition, { dizzy: active, เวียนหัว: active, เวียนศีรษะ: active });
      const week = { ...query, durationValue: 7, limit: 16, evaluateCondition };
      const due = nextDueDosesDetailed(dosage, week).filter(d => d.time < "2027-01-11");
      expect(due).toHaveLength(active ? 7 : 14);
      expect(calculateTotalUnits({ ...week, dosage }).totalUnits).toBe(active ? 14 : 21);
    }
  }
}, 30000);

it.each([
  { tail: ", if dizzy hold the morning dose.", held: 0 },
  { tail: "; If SBP < 90, hold the morning dose", held: 0 },
  { tail: "; If SBP < 90, hold the evening dose", held: 1 }
])("assigns a named Hold and its effect to the same measured clock in $tail", ({ tail, held }) => {
  const source = "Take 1 tablet at 08:00 and 2 tablets at 20:00" + tail;
  const p = parseSig(source, { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
    toFhirR5Dosages(p.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(r => r.syntax?.instructionGraph?.actions.some(a => a.predicate.lemma === "hold") ?? false))
      .toEqual([held === 0, held === 1]);
    for (const active of [false, true]) {
      const evaluateCondition: MedicationConditionEvaluator = condition =>
        evaluateMedicationCondition(condition, { dizzy: active, sbp: active ? 89 : 90 });
      const week = { ...query, durationValue: 7, evaluateCondition };
      const due = nextDueDosesDetailed(dosage, week).filter(dose => dose.time < "2027-01-05");
      const times = ["08:00", "20:00"];
      expect(due.map(dose => dose.time.slice(11, 16))).toEqual(active ? [times[1 - held]] : times);
      expect(calculateTotalUnits({ ...week, dosage }).totalUnits).toBe(active ? 7 * (2 - held) : 21);
    }
  }
});

it.each([
  { first: "Monday", second: "Tuesday", days: [["mon"], ["tue"]], total: 3 },
  { first: "Monday and Wednesday", second: "Tuesday and Thursday", days: [["mon", "wed"], ["tue", "thu"]], total: 6 }
])("retains both governed calendars with a conditional hold after $second", ({ first, second, days, total }) => {
  const source = "Take 1 capsule on " + first + " and 2 capsules on " + second + ", hold if dizzy.";
  const p = parseSig(source, { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
    toFhirR5Dosages(p.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(row => row.schedule?.recurrence?.dayOfWeek)).toEqual(days);
    expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    for (const dizzy of [true, false]) {
      const evaluateCondition: MedicationConditionEvaluator = condition =>
        evaluateMedicationCondition(condition, { dizzy });
      const week = { ...query, durationValue: 7, evaluateCondition };
      expect(calculateTotalUnits({ ...week, dosage }).totalUnits).toBe(dizzy ? 0 : total);
      const due = nextDueDosesDetailed(dosage, week).filter(d => d.time < "2027-01-11");
      expect(due).toHaveLength(dizzy ? 0 : days[0].length + days[1].length);
    }
  }
});

it.each(["; ", ". "])("retains the new weekday dose after %s and guards that instruction", link => {
  const source = "Take 1 tablet on Monday" + link + "2 tablets on Tuesday, hold if dizzy.";
  const p = parseSig(source, { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
    toFhirR5Dosages(p.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.map(m => m.schedule?.recurrence?.dayOfWeek)).toEqual([["mon"], ["tue"]]);
    expect(rows.map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    for (const dizzy of [true, false]) {
      const evaluateCondition: MedicationConditionEvaluator = condition => evaluateMedicationCondition(condition, { dizzy });
      const week = { ...query, durationValue: 7, evaluateCondition };
      expect(calculateTotalUnits({ ...week, dosage }).totalUnits).toBe(dizzy ? 1 : 3);
      const due = nextDueDosesDetailed(dosage, week).filter(d => d.time < "2027-01-11");
      expect(due.map(d => d.time.slice(8, 10))).toEqual(dizzy ? ["04"] : ["04", "05"]);
    }
  }
});

it("retains both weekday clocks and their shared hold under a forwarding Action provider", () => {
  const source = "Take 1 tablet at 08:00 on Monday and 2 tablets at 20:00 on Tuesday, hold if dizzy.";
  const original = getInstructionActionLocaleAdapter("en");
  const seen: string[] = [];
  try {
    registerInstructionActionLocaleAdapter({ ...original, parseConditionPersistence(body) {
      seen.push(body);
      return original.parseConditionPersistence!(body);
    } });
    const p = parseSig(source, { locale: "en" });
    expect(seen.length).toBeGreaterThan(0);
    expect(p.meta.leftoverText).toBeFalsy();
    for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
      toFhirR5Dosages(p.fhirNext)]) {
      const dosage = JSON.parse(JSON.stringify(view));
      const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(rows.map(m => m.schedule?.recurrence?.dayOfWeek)).toEqual([["mon"], ["tue"]]);
      expect(rows.map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 2]);
      for (const dizzy of [true, false]) {
        const evaluateCondition: MedicationConditionEvaluator = condition => evaluateMedicationCondition(condition, { dizzy });
        const week = { ...query, durationValue: 7, evaluateCondition };
        expect(calculateTotalUnits({ ...week, dosage }).totalUnits).toBe(dizzy ? 0 : 3);
        const due = nextDueDosesDetailed(dosage, week).filter(d => d.time < "2027-01-11");
        expect(due.map(d => d.time.slice(8, 16))).toEqual(dizzy ? [] : ["04T08:00", "05T20:00"]);
      }
    }
  } finally {
    registerInstructionActionLocaleAdapter(original);
  }
});

it.each([
  { base: first + " and " + second, warning: "Do not chew" },
  { base: first + " and " + second, warning: "Do not crush" },
  { base: first + " and " + second, warning: "Do not double the dose" },
  { base: first + " and " + second, warning: "Do not take with alcohol" },
  { base: "กิน 1 เม็ดทุกเช้าพร้อมอาหาร และ 2 เม็ดทุกเย็นหลังอาหารเย็น", warning: "ห้ามเคี้ยว" },
  { base: "กิน 1 เม็ดทุกเช้าพร้อมอาหาร และ 2 เม็ดทุกเย็นหลังอาหารเย็น", warning: "ห้ามบด" }
])("keeps the two local meals and the common warning $warning", ({ base, warning }) => {
  const p = parseSig(base + " " + warning);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
    toFhirR5Dosages(p.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    expect(rows.map(m => m.schedule?.recurrence?.anchors)).toEqual([["CM"], ["PCV"]]);
    for (const row of rows) expect(row.additionalInstructions?.map(a => a.text)).toContain(warning);
    const week = { ...query, limit: 16, durationValue: 7 };
    expect(calculateTotalUnits({ ...week, dosage }).totalUnits).toBe(21);
    const due = nextDueDosesDetailed(dosage, week).filter(d => d.time < "2027-01-11");
    expect(due.map(d => d.time.slice(11, 16))).toEqual(Array.from({ length: 7 }, () => ["07:15", "19:45"]).flat());
  }
});
