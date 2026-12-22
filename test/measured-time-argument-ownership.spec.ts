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

it.each([
  ["08:00 and 20:00", ","], ["20:00 and 08:00", ","],
  ["08:00 and 20:00", ""], ["20:00 and 08:00", ""]
])("restricts an evening Hold to Tuesday with positions %s and separator '%s'", (clocks, separator) => {
  const source = "Take 1 tablet at " + clocks + " on Tuesdays and Wednesdays" + separator + " " +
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

it.each([";", ",", "."])("keeps a measured successor outside an abutting weekday condition across %s", marker => {
  const source = "Take 1 tablet at bedtime and in the morning on Mondays and Thursdays " +
    "hold the morning dose on Monday if dizzy" + marker + " take 2 tablets on Friday.";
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

it.each([
  ["วันอังคารและวันพุธ งดยามื้อ 20:00 วันอังคาร", "20:00"],
  ["ทุกวันอังคารและวันพุธ, งดยาเวลา 08:00 น. ทุกวันอังคาร", "08:00"],
  ["วันอังคารและวันพุธ งดยา 20:00 วันอังคาร", "20:00"]
])("binds only the selected Thai clock and weekday in %s", (calendar, clock) => {
  const p = parseSig("รับประทาน 1 เม็ด เวลา 08:00 และ 20:00 " + calendar + "ถ้าเวียนศีรษะ", { locale: "th" });
  expect(p.meta.leftoverText).toBeFalsy();
  const from = "2027-01-04T00:00:00+07:00";
  const all = ["05T08:00", "05T20:00", "06T08:00", "06T20:00"];
  for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
    toFhirR5Dosages(p.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(input));
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.filter(r => r.conditionTarget).map(r => r.conditionTarget)).toMatchObject([
      { timeOfDay: [clock + ":00"], excludedWeekdays: ["tue"],
        condition: { kind: "not", condition: { kind: "state", name: "เวียนศีรษะ" } } }
    ]);
    for (const dizzy of [true, false, undefined]) {
      const evaluateCondition: MedicationConditionEvaluator = condition =>
        evaluateMedicationCondition(condition, dizzy === undefined ? {} : { เวียนศีรษะ: dizzy });
      const options = { from, orderedAt: from, timeZone: "Asia/Bangkok", limit: 8,
        durationValue: 7, durationUnit: FhirPeriodUnit.Day, evaluateCondition };
      const due = nextDueDosesDetailed(dosage, options).filter(x => x.time < "2027-01-11");
      const expected = all.filter(t => dizzy === false || t !== "05T" + clock);
      expect(due.map(x => x.time.slice(8, 16))).toEqual(expected);
      expect(calculateTotalUnits({ dosage, ...options }).totalUnits).toBe(expected.length);
    }
  }
}, 30000);

it("keeps a mismatched weekday clock unresolved on its own administration before a new command", () => {
  const p = parseSig("Take 1 tablet in the morning on Mondays and Thursdays " +
    "hold the 8 pm dose on Thursday if dizzy. Take 1 capsule at 17:00.", { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  const from = "2027-01-04T00:00:00Z";
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
    toFhirR5Dosages(p.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const rows = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(2);
    expect(rows[0].conditionAllocationUnresolved).toBe(true);
    expect(rows[0].conditionTarget).toMatchObject({ timeOfDay: ["20:00:00"], excludedWeekdays: ["thu"] });
    expect(rows[1].schedule?.recurrence?.clocks).toEqual(["17:00:00"]);
    expect(rows[1].conditionTarget).toBeUndefined();
    const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
      eventClock: { MORN: "08:00" }, evaluateCondition: () => true, limit: 10 };
    for (const read of [() => nextDueDosesDetailed(dosage, query), () => calculateTotalUnits({ dosage, ...query })])
      expect(read).toThrowError(expect.objectContaining({ code: "condition-allocation-unresolved" }));
  }
});

it.each(["at bedtime and in the morning", "at 08:00 and 20:00"])(
  "keeps the remaining weekday after a local exclusion with times %s", times => {
    const p = parseSig("Take 1 tablet " + times + " on Mondays and Thursdays except on Monday; " +
      "take 2 tablets on Friday.", { locale: "en" });
    expect(p.meta.leftoverText).toBeFalsy();
    const from = "2027-01-04T00:00:00Z";
    const query = { from, orderedAt: from, timeZone: "UTC", limit: 12, durationValue: 7,
      durationUnit: FhirPeriodUnit.Day, eventClock: { MORN: "08:00", HS: "20:00" } };
    for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
      toFhirR5Dosages(p.fhirNext)]) {
      const dosage = JSON.parse(JSON.stringify(view));
      const due = nextDueDosesDetailed(dosage, query).filter(d => d.time < "2027-01-11");
      expect(due.map(d => d.time.slice(8, 16))).toEqual(["07T08:00", "07T20:00", "08T00:00"]);
      expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(4);
    }
  }, 30000);

it.each([
  ["เวลา 08:00 และ 20:00", "ทุกวันจันทร์และวันพฤหัสบดี", ";"],
  ["ก่อนนอนและตอนเช้า", "วันจันทร์และวันพฤหัสบดี", "."]
])("keeps the earlier Thai weekday exclusion and both independently measured amounts with %s", (times, days, marker) => {
  const p = parseSig("รับประทาน 1 เม็ด " + times + " " + days + " ยกเว้นวันจันทร์" +
    marker + " รับประทาน 2 เม็ด ทุกวันศุกร์.", { locale: "th" });
  expect(p.meta.leftoverText).toBeFalsy();
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", limit: 12, durationValue: 7,
    durationUnit: FhirPeriodUnit.Day, eventClock: { MORN: "08:00", HS: "20:00" } };
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
    toFhirR5Dosages(p.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const rows = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
    expect(rows.map(r => [r.amounts?.[0]?.quantity?.value, r.schedule?.recurrence?.dayOfWeek])).toEqual([
      [1, ["thu"]], [2, ["fri"]]
    ]);
    const due = nextDueDosesDetailed(dosage, query).filter(d => d.time < "2027-01-11");
    expect(due.map(d => [d.time.slice(8, 16), d.administration.amounts?.[0]?.quantity?.value])).toEqual([
      ["07T08:00", 1], ["07T20:00", 1], ["08T00:00", 2]
    ]);
    expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(4);
  }
});
