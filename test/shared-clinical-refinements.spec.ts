import { describe, expect, it } from "vitest";
import {
  parseSig, importCanonicalCourse, toFhirR5Dosages, formatSig, nextDueDosesDetailed,
  calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, suggestSig,
  projectCanonicalCourse, nextDueDoses, type FhirDosage
} from "../src";
import { getDosageCondition, DOSAGE_CONDITION_R6_LOGIC_URL } from "../src/dosage-course";
import { administrationFromClause, clauseForAdministration, courseFromAdministrations } from "../src/canonical/compile";
import { canonicalFromFhir, canonicalToFhir, createEmptyCanonicalClause } from "../src/fhir";

function views(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
    structuredClone(parsed.fhirNext)];
}
const query = {
  orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
  eventClock: { MORN: "08:00", ACM: "07:30", CM: "08:00", HS: "22:00" },
  frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } }
};

describe("shared clinical lexical refinements", () => {
  it.each([
    ["heavy periods or cramps persist", "heavy periods persist"],
    ["heavy periods persist or cramps persist", "heavy periods persist"],
    ["gas or cramps persist", "gas persists"]
  ])("keeps the selected state key for %s", (condition, state) => {
    const parsed = parseSig("Take 1 tablet daily only when " + condition);
    for (const input of views(parsed)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.predicate).toMatchObject({ kind: "any", conditions: [
        { kind: "state", name: state, expected: true },
        { kind: "state", name: "cramps persist", expected: true }
      ] });
      expect(evaluateMedicationCondition(member.predicate!, { [state]: true, "cramps persist": false })).toBe(true);
      expect(evaluateMedicationCondition(member.predicate!, { [state]: false, "cramps persist": false })).toBe(false);
      const evaluateCondition = (predicate: Parameters<typeof evaluateMedicationCondition>[0]) =>
        evaluateMedicationCondition(predicate, { [state]: true, "cramps persist": false });
      expect(nextDueDosesDetailed(input, { ...query, evaluateCondition, limit: 1 }).map(dose => dose.time))
        .toEqual(["2027-01-04T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, evaluateCondition,
        durationValue: 1, durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: 1, unit: "tab" });
      expect(calculateTotalUnits({ dosage: input, ...query,
        evaluateCondition: predicate => evaluateMedicationCondition(predicate, { [state]: false, "cramps persist": false }),
        durationValue: 1, durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: 0, unit: "tab" });
    }
  });

  it.each(["the morning dose", "the dose in the morning"])(
    "keeps Monday evening after excluding %s", target => {
      for (const input of views(parseSig("Take 1 tablet at 8 am and 8 pm every Monday except " + target))) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(member.schedule?.recurrence).toMatchObject({ clocks: ["20:00:00"], dayOfWeek: ["mon"] });
        expect(nextDueDosesDetailed(input, { ...query, limit: 2 }).map(dose => dose.time)).toEqual([
          "2027-01-04T20:00:00+00:00", "2027-01-11T20:00:00+00:00"
        ]);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 1, unit: "tab" });
      }
    });

  it("keeps both authored clocks while refusing an unresolved directional dose exception", () => {
    const parsed = parseSig("Take 1 tablet at 8 am and 8 pm every Monday except the dose after bedtime");
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.schedule?.timeOfDay ?? clause.provisionalSchedule?.timeOfDay).toEqual(["08:00:00", "20:00:00"]);
    for (const input of views(parsed)) {
      expect(nextDueDosesDetailed(input, { ...query, limit: 2 })).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toThrow(expect.objectContaining({ code: "timing-required" }));
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("At 8 am and 8 pm");
    }
  });

  it.each(["เวลา ๘.๓๐", "เวลา 08.30", "เวลา ๘.๓๐ น."])(
    "retains the exact led dotted clock in %s", clock => {
      for (const input of views(parseSig("รับประทาน 1 เม็ด " + clock))) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.schedule?.recurrence?.clocks).toEqual(["08:30:00"]);
        expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(nextDueDosesDetailed(input, { ...query, limit: 1 }).map(dose => dose.time))
          .toEqual(["2027-01-04T08:30:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 1, unit: "tab" });
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("8:30 am");
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("08:30");
      }
    });

  it("keeps an unled dotted Thai decimal under its milligram unit", () => {
    for (const input of views(parseSig("รับประทาน ๘.๓๐ มก."))) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 8.3, unit: "mg" });
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
    }
  });

  it.each(["in the morning before breakfast", "in the morning, before breakfast", "before breakfast, in the morning"])(
    "keeps one once-daily meal-qualified occurrence for %s", timing => {
      for (const input of views(parseSig("Take 1 tablet once daily " + timing))) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, anchors: ["ACM"] });
        expect(nextDueDosesDetailed(input, { ...query, limit: 2 }).map(dose => dose.time))
          .toEqual(["2027-01-04T07:30:00+00:00", "2027-01-05T07:30:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 1, unit: "tab" });
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toBe("Take 1 tablet orally once daily before breakfast.");
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .toBe("รับประทานครั้งละ 1 เม็ด วันละครั้ง ก่อนอาหารเช้า.");
      }
    });

  it("keeps explicit AND positions and refuses their incompatible daily count", () => {
    for (const input of views(parseSig("Take 1 tablet once daily in the morning and before breakfast"))) {
      expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence?.anchors)
        .toEqual(["ACM", "MORN"]);
      expect(() => nextDueDosesDetailed(input, { ...query, limit: 2 }))
        .toThrow(expect.objectContaining({ code: "frequency-clock-count-conflict" }));
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
        .toThrow(expect.objectContaining({ code: "frequency-clock-count-conflict" }));
    }
  });

  it("retains the existing single morning occurrence beside the separate food instruction", () => {
    for (const input of views(parseSig("Take 1 tablet every morning before breakfast with food"))) {
      expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence?.anchors).toEqual(["ACM"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 1, unit: "tab" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("Take with food.");
    }
  });

  it("keeps an independent bedtime occurrence after a comma-qualified morning", () => {
    for (const input of views(parseSig("Take 1 tablet in the morning, before breakfast and at bedtime"))) {
      expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence?.anchors)
        .toEqual(["ACM", "HS"]);
      expect(nextDueDosesDetailed(input, { ...query, limit: 2 }).map(dose => dose.time))
        .toEqual(["2027-01-04T07:30:00+00:00", "2027-01-04T22:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
    }
  });

  it("does not merge a morning meal with an incompatible evening qualifier", () => {
    for (const input of views(parseSig("Take 1 tablet once daily in the evening, before breakfast"))) {
      expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence?.anchors)
        .toEqual(["ACM", "EVE"]);
      expect(() => nextDueDosesDetailed(input, { ...query, limit: 2 }))
        .toThrow(expect.objectContaining({ code: "frequency-clock-count-conflict" }));
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
        .toThrow(expect.objectContaining({ code: "frequency-clock-count-conflict" }));
    }
  });

  it("keeps a measured displacement independent of a bare daypart", () => {
    for (const input of views(parseSig("Take 1 tablet once daily in the morning, 12 hours before breakfast"))) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.schedule?.recurrence?.anchors).toEqual(["ACM", "MORN"]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("12 hours before breakfast");
      expect(() => nextDueDosesDetailed(input, { ...query, limit: 2 }))
        .toThrow(expect.objectContaining({ code: "frequency-clock-count-conflict" }));
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
        .toThrow(expect.objectContaining({ code: "frequency-clock-count-conflict" }));
    }
  });

  it("retains explicit morning OR meal alternatives and their individual supply", () => {
    for (const input of views(parseSig("Take 1 tablet once daily in the morning or before breakfast"))) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(2);
      expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["ACM"]]);
      expect(members.every(member => !!member.choice)).toBe(true);
      expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
      expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
        .toThrow(expect.objectContaining({ code: "alternative-choice-required" }));
      for (const [anchor, time] of [["MORN", "08:00"], ["ACM", "07:30"]]) {
        const member = members.find(value => value.schedule?.recurrence?.anchors?.[0] === anchor)!;
        const choice = member.choice!;
        const options = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId }, limit: 1 };
        expect(nextDueDosesDetailed(input, options).map(dose => dose.time))
          .toEqual(["2027-01-04T" + time + ":00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 1, unit: "tab" });
      }
    }
  });

  it.each([
    { label: "predicate", reasons: ["มีไข้"] },
    { label: "predicate and noun", reasons: ["มีไข้", "ไข้"] }
  ])("keeps caller fever ahead of stock symptoms for a $label", ({ reasons }) => {
    expect(suggestSig("รับประทาน 1 เม็ด เมื่อมีอาการ", { locale: "th", prnReasons: reasons, limit: 1 }))
      .toEqual(["รับประทาน 1 เม็ด เมื่อมีอาการไข้"]);
  });

  it("keeps the complete caller predicate after the bare Thai conditional marker", () => {
    expect(suggestSig("รับประทาน 1 เม็ด เมื่อ", { locale: "th", prnReasons: ["มีไข้"], limit: 1 }))
      .toEqual(["รับประทาน 1 เม็ด เมื่อมีไข้"]);
  });
});

describe("native R6 condition finding identity", () => {
  const condition = (name: string, expected = true): Parameters<typeof getDosageCondition>[0] => ({
    condition: [{
      code: { coding: [{ system: "http://hl7.org/fhir/CodeSystem/dosage-condition-code", code: "problem-presents" }] },
      details: { coding: [{ system: "http://snomed.info/sct", code: "418363000", display: "Itch" }] },
      operation: "eq", valueBoolean: true,
      extension: [{ url: DOSAGE_CONDITION_R6_LOGIC_URL, extension: [{ url: "predicate", extension: [
        { url: "kind", valueCode: "state" }, { url: "name", valueString: name },
        { url: "text", valueString: name }, { url: "expected", valueBoolean: expected }
      ] }] }]
    }]
  });
  it.each(["Itch", "itching"])("retains the supplied finding for its equivalent %s predicate", name => {
    expect(getDosageCondition(condition(name))).toMatchObject({
      kind: "state", name, expected: true,
      finding: { system: "http://snomed.info/sct", code: "418363000", display: "Itch" }
    });
  });
  it.each([["nausea", true], ["itching", false]] as const)(
    "keeps different finding or polarity independent for %s %s", (name, expected) => {
      const actual = getDosageCondition(condition(name, expected));
      expect(actual).toMatchObject({ kind: "state", name, expected });
      expect(actual?.kind === "state" ? actual.finding : undefined).toBeUndefined();
    });
});

describe("shared provisional Timing transport", () => {
  const query = {
    orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC",
    frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } }, limit: 2
  };
  const provisionalUrl = "urn:ezmedicationinput:StructureDefinition:medication-provisional-timing";
  const offsetUrl = "urn:ezmedicationinput:StructureDefinition:medication-administration-offset";

  it("retains recognized native cadence without creating an executable schedule", () => {
    // An independently supplied native clause uses the existing non-executable
    // field. No source text is parsed to reconstruct its recognized facts.
    const clause = createEmptyCanonicalClause("Take 1 tablet daily from 31/02/2027");
    clause.dose = { value: 1, unit: "tab" };
    clause.provisionalSchedule = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
    const administration = administrationFromClause(clause);
    expect(administration.schedule).toBeUndefined();
    expect(administration.provisionalSchedule?.recurrence)
      .toMatchObject({ frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day });
    const direct = canonicalToFhir(clause);
    expect(direct.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day });
    expect(direct.modifierExtension).toContainEqual({ url: provisionalUrl, valueBoolean: true });
    expect(canonicalFromFhir(direct).schedule).toBeUndefined();
    expect(canonicalFromFhir(direct).provisionalSchedule)
      .toMatchObject({ frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day });
    const course = courseFromAdministrations([administration], clause.rawText);
    const wire = projectCanonicalCourse(course);
    for (const input of [course, structuredClone(wire.fhir), structuredClone(wire.fhirNext)]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule).toBeUndefined();
      expect(member.provisionalSchedule?.recurrence)
        .toMatchObject({ frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day });
      const view = clauseForAdministration(member);
      expect(view.schedule).toBeUndefined();
      expect(view.provisionalSchedule).toMatchObject({ frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day });
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(nextDueDosesDetailed(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2,
        durationUnit: FhirPeriodUnit.Day })).toThrow(expect.objectContaining({ code: "timing-required" }));
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("once daily");
      expect(th).toContain("วันละครั้ง");
      console.info("shared-provisional-native", { en, th, provisional: member.provisionalSchedule });
    }
  });

  it("retains supplied dates and offset inside provisional Timing in fresh views", () => {
    const row: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { event: ["2027-01-04T08:00:00Z"],
        repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      modifierExtension: [
        { url: provisionalUrl, valueBoolean: true },
        { url: offsetUrl, valueQuantity: { value: 15, unit: "min", system: "http://unitsofmeasure.org", code: "min" } }
      ]
    };
    const course = importCanonicalCourse([row]), wire = projectCanonicalCourse(course);
    for (const input of [course, structuredClone(wire.fhir), structuredClone(wire.fhirNext)]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.schedule).toBeUndefined();
      expect(member.provisionalSchedule?.recurrence)
        .toMatchObject({ frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day });
      expect(member.provisionalSchedule?.explicitEvents).toEqual(["2027-01-04T08:00:00Z"]);
      expect(member.delayMinutes).toBe(15);
      const clause = clauseForAdministration(member);
      expect(clause.schedule).toBeUndefined();
      expect(clause.provisionalSchedule?.administrationOffsetMinutes).toBe(15);
      expect(clause.provisionalSchedule?.calendarEvents).toMatchObject([
        { isoDate: "2027-01-04", fhirDateTime: "2027-01-04T08:00:00Z" }
      ]);
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(nextDueDosesDetailed(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 1,
        durationUnit: FhirPeriodUnit.Day })).toThrow(expect.objectContaining({ code: "timing-required" }));
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("once daily");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("วันละครั้ง");
    }
  });

  it("keeps ordinary supplied dated Timing executable in fresh views", () => {
    const row: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { event: ["2027-01-04T08:00:00Z"],
        repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      modifierExtension: [
        { url: offsetUrl, valueQuantity: { value: 15, unit: "min", system: "http://unitsofmeasure.org", code: "min" } }
      ]
    };
    const course = importCanonicalCourse([row]), wire = projectCanonicalCourse(course);
    for (const input of [course, structuredClone(wire.fhir), structuredClone(wire.fhirNext)]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.provisionalSchedule).toBeUndefined();
      expect(member.schedule?.explicitEvents).toEqual(["2027-01-04T08:00:00Z"]);
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day });
      expect(clauseForAdministration(member).provisionalSchedule).toBeUndefined();
      expect(nextDueDoses(input, query)).toEqual(["2027-01-04T08:15:00+00:00"]);
      expect(nextDueDosesDetailed(input, query).map(dose => dose.time)).toEqual(["2027-01-04T08:15:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 1, unit: "tab" });
    }
  });

  it("keeps a provisional dated offset with its native administration during phase composition", () => {
    const row: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { event: ["2027-01-04T08:00:00Z"],
        repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      modifierExtension: [
        { url: provisionalUrl, valueBoolean: true },
        { url: offsetUrl, valueQuantity: { value: 15, unit: "min", system: "http://unitsofmeasure.org", code: "min" } }
      ]
    };
    const clause = canonicalFromFhir(row);
    const course = courseFromAdministrations([administrationFromClause(clause)], "");
    expect(course.stages[0].start).toBeUndefined();
    expect(course.stages[0].administrations[0].delayMinutes).toBe(15);
    const wire = projectCanonicalCourse(course);
    for (const input of [course, structuredClone(wire.fhir), structuredClone(wire.fhirNext)]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.schedule).toBeUndefined();
      expect(member.provisionalSchedule?.explicitEvents).toEqual(["2027-01-04T08:00:00Z"]);
      expect(member.delayMinutes).toBe(15);
      expect(clauseForAdministration(member).provisionalSchedule?.administrationOffsetMinutes).toBe(15);
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 1,
        durationUnit: FhirPeriodUnit.Day })).toThrow(expect.objectContaining({ code: "timing-required" }));
    }
  });


  it("keeps a member delay after its independently selected phase start", () => {
    const event = { coding: [{ system: "urn:clinic:events", code: "dialysis-slot" }] };
    const plain: Parameters<typeof courseFromAdministrations>[0][number] = {
      kind: "administration", delayMinutes: 30, amounts: [{ quantity: { value: 1, unit: "tab" } }],
      schedule: { recurrence: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, count: 1 } }
    };
    const selected: typeof plain = { ...plain, phaseStart: { anchor: "coded-event", contextCode: event } };
    const course = courseFromAdministrations([selected], ""), wire = projectCanonicalCourse(course);
    for (const input of [course, structuredClone(wire.fhir), structuredClone(wire.fhirNext)]) {
      const stage = importCanonicalCourse(input).stages[0];
      expect(stage.start).toMatchObject({ anchor: "coded-event", contextCode: event });
      expect(stage.administrations).toHaveLength(1);
      expect(stage.administrations[0].phaseStart).toBeUndefined();
      expect(stage.administrations[0].delayMinutes).toBe(30);
      expect(stage.administrations[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(() => nextDueDoses(input, query)).toThrow("requires a treatment-start offset");
    }
    const elapsed = courseFromAdministrations([plain], "").stages[0];
    expect(elapsed.start).toMatchObject({
      anchor: "treatment-start", displacement: { value: 30, unit: "min" }
    });
    expect(elapsed.administrations[0].delayMinutes).toBeUndefined();
    for (const pair of [[plain, selected], [selected, plain]]) {
      const mixed = courseFromAdministrations(pair, "").stages[0];
      expect(mixed.start).toBeUndefined();
      expect(mixed.administrations.map(member => member.delayMinutes)).toEqual([30, 30]);
      expect(mixed.administrations.filter(member => member.phaseStart).map(member => member.phaseStart))
        .toEqual([{ anchor: "coded-event", contextCode: event }]);
    }
  });

});

it.each([
  ["Take 1 tablet once daily 12 hours before breakfast, in the morning", ["ACM", "MORN"], "12 hours before breakfast"],
  ["Take 1 tablet once daily in the morning, 4 hours after breakfast", ["MORN", "PCM"], "4 hours after breakfast"]
] as const)("preserves both original times of one counted dose in %s", (source, anchors, displacement) => {
  const parsed = parseSig(source);
  for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext),
    structuredClone(toFhirR5Dosages(parsed.fhirNext))]) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(rows[0].schedule?.recurrence?.anchors).toEqual(anchors);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(displacement);
    const exact = { ...query, eventClock: { ...query.eventClock, PCM: "08:30" },
      durationValue: 2, durationUnit: FhirPeriodUnit.Day };
    const review = expect.objectContaining({ code: "frequency-clock-count-conflict" });
    expect(() => nextDueDoses(input, { ...exact, limit: 2 })).toThrow(review);
    expect(() => calculateTotalUnits({ ...exact, dosage: input })).toThrow(review);
  }
});
