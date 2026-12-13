import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, getInstructionActionLocaleAdapter,
  importCanonicalCourse, nextDueDosesDetailed, parseSig, registerInstructionActionLocaleAdapter, registerMedicationLocaleDetector,
  toFhirR5Dosages } from "../src";
import type { MedicationConditionEvaluator } from "../src/types";

it.each([
  ["keeps the administration weekdays separate from a later guarded Time with a registered provider", ","],
  ["keeps the administration weekdays separate from an unmarked guarded Time with a registered provider", ""]
])("%s", (_title, marker) => {
  const source = "Take 1 tablet by mouth at bedtime and in the morning on Tuesdays and Thursdays" + marker + " " +
    "hold the morning dose on Tuesday if dizzy.";
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
    eventClock: { MORN: "07:15", HS: "22:00" }, limit: 12 };
  const original = getInstructionActionLocaleAdapter("en");
  try {
    registerInstructionActionLocaleAdapter({ ...original, parseConditionPersistence(body) {
      return original.parseConditionPersistence(body);
    } });
    const p = parseSig(source, { locale: "en" });
    expect(p.meta.leftoverText).toBeFalsy();
    for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
      toFhirR5Dosages(p.fhirNext)]) {
      const dosage = JSON.parse(JSON.stringify(view));
      const members = importCanonicalCourse(dosage).stages[0].administrations;
      expect(members.map(m => m.schedule?.recurrence?.anchors)).toEqual([["HS"], ["MORN"]]);
      for (const m of members) expect(m.schedule?.recurrence?.dayOfWeek).toEqual(["tue", "thu"]);
      expect(members[0].conditionTarget).toBeUndefined();
      expect(members[1].conditionTarget?.excludedWeekdays).toEqual(["tue"]);
      const hold = members[1].syntax?.instructionGraph?.actions.find(a => a.predicate.lemma === "hold");
      expect(hold?.args.map(a => a.text)).toEqual(["the morning dose", "Tuesday"]);
      for (const dizzy of [true, false]) {
        const evaluateCondition: MedicationConditionEvaluator = condition => evaluateMedicationCondition(condition, { dizzy });
        const options = { ...query, evaluateCondition };
        const due = nextDueDosesDetailed(dosage, options).filter(x => x.time < "2027-01-11");
        expect(due.map(d => d.time.slice(8, 16))).toEqual([
          ...(dizzy ? [] : ["05T07:15"]), "05T22:00", "07T07:15", "07T22:00"
        ]);
        expect(calculateTotalUnits({ ...options, dosage }).totalUnits).toBe(dizzy ? 3 : 4);
      }
    }
  } finally { registerInstructionActionLocaleAdapter(original); }
}, 30000);

it.each(["08:00 and 20:00", "20:00 and 08:00"])("restricts an evening Hold to Tuesday with positions %s", clocks => {
  const source = "Take 1 tablet at " + clocks + " on Tuesdays and Wednesdays, " +
    "hold the 8 pm dose on Tuesday if dizzy.";
  registerMedicationLocaleDetector({ locale: "zqy", test: text => text.includes("¤zqy¤") });
  const result = parseSig(source, { locale: "en" });
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", limit: 8,
    durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  for (const input of [result.meta.canonical.course!, result.fhir, result.fhirNext,
    toFhirR5Dosages(result.fhir, result.course), toFhirR5Dosages(result.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(input));
    for (const dizzy of [true, false]) {
      const evaluateCondition: MedicationConditionEvaluator = condition => evaluateMedicationCondition(condition, { dizzy });
      const options = { ...query, evaluateCondition };
      const due = nextDueDosesDetailed(dosage, options).filter(x => x.time < "2027-01-11");
      expect(due.map(d => d.time.slice(8, 16))).toEqual([
        "05T08:00", ...(dizzy ? [] : ["05T20:00"]), "06T08:00", "06T20:00"
      ]);
      expect(calculateTotalUnits({ ...options, dosage }).totalUnits).toBe(dizzy ? 3 : 4);
    }
  }
}, 30000);

it("keeps the next measured instruction outside an abutting weekday condition", () => {
  const source = "Take 1 tablet at bedtime and in the morning on Mondays and Thursdays " +
    "hold the morning dose on Monday if dizzy; take 2 tablets on Friday.";
  const p = parseSig(source, { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  const from = "2027-01-04T00:00:00Z";
  for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
    toFhirR5Dosages(p.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(input));
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows.map(r => r.schedule?.recurrence?.dayOfWeek)).toEqual([["mon", "thu"], ["mon", "thu"], ["fri"]]);
    expect(rows.map(r => r.conditionTarget?.excludedWeekdays)).toEqual([undefined, ["mon"], undefined]);
    for (const dizzy of [false, true]) {
      const evaluateCondition: MedicationConditionEvaluator = c => evaluateMedicationCondition(c, { dizzy });
      const options = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
        eventClock: { MORN: "07:15", HS: "22:00" }, limit: 12, evaluateCondition };
      const due = nextDueDosesDetailed(dosage, options).filter(d => d.time < "2027-01-11");
      expect(due.map(d => d.time.slice(8, 16))).toEqual([
        ...(dizzy ? [] : ["04T07:15"]), "04T22:00", "07T07:15", "07T22:00", "08T00:00"
      ]);
      expect(calculateTotalUnits({ dosage, ...options }).totalUnits).toBe(dizzy ? 5 : 6);
    }
  }
}, 30000);
