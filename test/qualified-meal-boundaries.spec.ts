import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, FhirPeriodUnit, calculateTotalUnits, evaluateMedicationCondition, formatSig, importCanonicalCourse,
  nextDueDoses, nextDueDosesDetailed, parseSig, projectCanonicalCourse, toFhirR5Dosages, type ParseOptions
} from "../src";
import { parseInstructionGraphExtension } from "../src/instruction-graph-fhir";

const timing = {
  orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
  frequencyDefaults: { byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] },
    byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } }
};
const clinicMeal: ParseOptions = { instructionConceptMap: {
  "clinic meal": { code: "clinic-meal", display: "clinic meal", role: AdviceArgumentRole.MealState,
    i18n: { th: "อาหารของคลินิก" } }
} };
const lightBreakfast: ParseOptions = { instructionConceptMap: {
  "light breakfast": { code: "light-breakfast", display: "light breakfast", role: AdviceArgumentRole.MealState }
} };
const highFatBreakfast: ParseOptions = { instructionConceptMap: {
  "high fat breakfast": { code: "high-fat-breakfast", display: "high fat breakfast", role: AdviceArgumentRole.MealState }
} };

describe("provider meal nominal boundaries", () => {
  it.each([
    { source: "1 tablet before the clinic meal daily", options: clinicMeal,
      relation: "before", conceptId: "clinic-meal", nominal: "clinic meal", th: "อาหารของคลินิก", frequency: 1 },
    { source: "1 tablet after the clinic meal BID", options: clinicMeal,
      relation: "after", conceptId: "clinic-meal", nominal: "clinic meal", th: "อาหารของคลินิก", frequency: 2 },
    { source: "1 tablet with the clinic meal daily", options: clinicMeal,
      relation: "with", conceptId: "clinic-meal", nominal: "clinic meal", th: "อาหารของคลินิก", frequency: 1 },
    { source: "Take 1 tablet before a light breakfast daily", options: lightBreakfast,
      relation: "before", conceptId: "light-breakfast", nominal: "light breakfast", frequency: 1 },
    { source: "Take 1 tablet after a light breakfast BID", options: lightBreakfast,
      relation: "after", conceptId: "light-breakfast", nominal: "light breakfast", frequency: 2 },
    { source: "Take 1 tablet with a light breakfast daily", options: lightBreakfast,
      relation: "with", conceptId: "light-breakfast", nominal: "light breakfast", frequency: 1 },
    { source: "Take 1 tablet before a high fat breakfast daily", options: highFatBreakfast,
      relation: "before", conceptId: "high-fat-breakfast", nominal: "high fat breakfast", frequency: 1 },
    { source: "Take 1 tablet after the light breakfast BID", options: { instructionConceptMap: {
      "clinic breakfast label": { code: "clinic-breakfast", display: "gentle breakfast", aliases: ["light breakfast"],
        role: AdviceArgumentRole.MealState, coding: { system: "urn:test:meal", code: "gentle", display: "Gentle breakfast" },
        i18n: { th: "อาหารเช้าของคลินิก" } }
    } }, relation: "after", conceptId: "clinic-breakfast", nominal: "gentle breakfast", th: "อาหารเช้าของคลินิก",
      frequency: 2, coding: { system: "urn:test:meal", code: "gentle", display: "Gentle breakfast" } },
    { source: "Take 1 tablet before a light meal daily", options: { instructionConceptMap: {
      "a light meal": { code: "selected-light-meal", display: "provider meal", role: AdviceArgumentRole.MealState,
        i18n: { th: "อาหารที่กำหนด" } }
    } }, relation: "before", conceptId: "selected-light-meal", nominal: "provider meal", th: "อาหารที่กำหนด", frequency: 1 }
  ])("retains the selected provider nominal and direction: $source", fixture => {
    const parsed = parseSig(fixture.source, fixture.options), original = JSON.stringify(parsed);
    const savedOptions = JSON.stringify(fixture.options);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0], rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(member.schedule?.recurrence).toMatchObject({ frequency: fixture.frequency, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.anchors).toBeUndefined();
      expect(rows[0].timing?.repeat?.boundsDuration).toBeUndefined();
      const frames = [parseInstructionGraphExtension(rows[0].extension),
        ...(rows[0].additionalInstruction ?? []).map(instruction => parseInstructionGraphExtension(instruction.extension))]
        .flatMap(graph => graph?.actions ?? []);
      const selected = frames.flatMap(frame => frame.args.map(argument => ({ frame, argument })))
        .find(({ argument }) => argument.role === AdviceArgumentRole.MealState);
      expect(selected?.argument.conceptId).toBe(fixture.conceptId);
      if (fixture.coding) expect(selected?.argument.coding).toMatchObject(fixture.coding);
      expect(selected?.argument.relation ?? selected?.frame.relation).toBe(fixture.relation);
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
        expect(text.split(locale === "th" && fixture.th ? fixture.th : fixture.nominal)).toHaveLength(2);
        if (locale === "en") {
          expect(text).toMatch(new RegExp(fixture.relation + " (?:a |the )?" + fixture.nominal));
          expect(text).not.toContain("with meals");
        }
      }
      const expected = fixture.frequency === 2
        ? ["2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00", "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"]
        : ["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"];
      expect(nextDueDoses(input, { ...timing, limit: expected.length })).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: expected.length, unit: "tab" });
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(original);
    expect(JSON.stringify(fixture.options)).toBe(savedOptions);
  });

  it.each([
    { source: "Take 1 tablet before breakfast daily", when: ["ACM"] },
    { source: "Take 1 tablet after meals BID", when: ["PC"] },
    { source: "Take 1 tablet with breakfast daily", when: ["CM"] },
    { source: "Take 1 tablet before breakfast and bedtime daily", when: ["ACM", "HS"] }
  ])("keeps independent ordinary events with an unrelated provider: $source", ({ source, when }) => {
    const parsed = parseSig(source, clinicMeal);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].timing?.repeat?.when).toEqual(when);
      expect(importCanonicalCourse(input).instruction).toBe(source);
    }
  });
});


describe("opaque qualified meal boundaries", () => {
  it.each([
    { source: "Take 1 tablet before a heavy meal daily", phrase: "before a heavy meal", frequency: 1 },
    { source: "Take 1 tablet 30 minutes before a heavy meal daily", phrase: "30 minutes before a heavy meal", frequency: 1 },
    { source: "Take 1 tablet before a high-fat meal daily", phrase: "before a high-fat meal", frequency: 1 },
    { source: "Take 1 tablet 30 minutes before a high-fat meal daily", phrase: "30 minutes before a high-fat meal", frequency: 1 },
    { source: "Take 1 tablet after a fatty meal BID", phrase: "after a fatty meal", frequency: 2 },
    { source: "1 tablet after a fatty meal BID", phrase: "after a fatty meal", frequency: 2 },
    { source: "Take 1 tablet after an unlisted meal BID", phrase: "after an unlisted meal", frequency: 2 }
  ])("retains the complete unknown nominal without a certain event: $source", fixture => {
    const parsed = parseSig(fixture.source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0], rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(member.schedule?.recurrence).toMatchObject({ frequency: fixture.frequency, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.anchors).toBeUndefined();
      expect(member.schedule?.recurrence?.offset).toBeUndefined();
      expect(member.schedule?.recurrence?.offsetMin).toBeUndefined();
      expect(member.schedule?.recurrence?.offsetMax).toBeUndefined();
      expect(rows[0].timing?.repeat?.boundsDuration).toBeUndefined();
      expect(rows[0].additionalInstruction?.some(instruction => instruction.coding?.length)).toBeFalsy();
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
        expect(text.split(fixture.phrase)).toHaveLength(2);
        expect(text).not.toContain("with meals");
      }
      const expected = fixture.frequency === 2
        ? ["2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00", "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"]
        : ["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"];
      expect(nextDueDoses(input, { ...timing, limit: expected.length })).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: expected.length, unit: "tab" });
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    { tail: "at 08:00 daily", repeat: { timeOfDay: ["08:00:00"] }, clock: true },
    { tail: ", at bedtime daily", repeat: { when: ["HS"] } },
    { tail: "and before breakfast daily", repeat: { when: ["ACM"] } }
  ])("releases the independently governed timing after an unknown meal: $tail", fixture => {
    const source = "Take 1 tablet before a heavy meal " + fixture.tail;
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
      expect(course.stages.flatMap(stage => stage.administrations)).toHaveLength(1);
      expect(rows).toHaveLength(1);
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[0].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d", ...fixture.repeat });
      expect(rows[0].timing?.repeat?.when ?? []).not.toContain("C");
      for (const locale of ["en", "th"] as const)
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase()
          .split("before a heavy meal")).toHaveLength(2);
      if (fixture.clock) expect(nextDueDoses(input, { ...timing, limit: 2 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
      ]);
      else expect(nextDueDoses(input, { ...timing, limit: 2 })).toHaveLength(2);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("keeps the independent interval after an unknown meal", () => {
    const source = "Take 1 tablet before a heavy meal every 8 hours", parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input), row = projectCanonicalCourse(course).fhir[0];
      expect(row.timing?.repeat).toMatchObject({ period: 8, periodUnit: "h" });
      expect(row.timing?.repeat?.when).toBeUndefined();
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(nextDueDoses(input, { ...timing, limit: 6 })).toEqual([
        "2027-01-01T00:00:00+00:00", "2027-01-01T08:00:00+00:00", "2027-01-01T16:00:00+00:00",
        "2027-01-02T00:00:00+00:00", "2027-01-02T08:00:00+00:00", "2027-01-02T16:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 6, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it("keeps an authored course bound outside an unknown meal", () => {
    const source = "Take 1 tablet before a heavy meal for 7 days", parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input), row = projectCanonicalCourse(course).fhir[0];
      expect(row.timing?.repeat?.boundsDuration).toMatchObject({ value: 7, code: "d" });
      expect(row.timing?.repeat?.when).toBeUndefined();
      expect(row.timing?.repeat?.frequency).toBeUndefined();
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase())
        .toContain("before a heavy meal");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it("keeps a separately authored administration after an unknown meal", () => {
    const source = "Take 1 tablet before a heavy meal; take 2 tablets at bedtime", parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
      expect(course.stages.flatMap(stage => stage.administrations)).toHaveLength(2);
      expect(rows).toHaveLength(2);
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[0].timing?.repeat?.when).toBeUndefined();
      expect(rows[1].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 2, unit: "tab" });
      expect(rows[1].timing?.repeat?.when).toEqual(["HS"]);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
    }
  });
});


describe("qualified meal event alternatives", () => {
  it.each([
    { source: "Take 1 tablet 30 minutes before a light meal or bedtime daily", phrase: "30 minutes before a light meal or bedtime" },
    { source: "Take 1 tablet 30 minutes before the clinic meal or bedtime daily", phrase: "30 minutes before the clinic meal or bedtime", options: clinicMeal },
    { source: "Take 1 tablet before a light meal or bedtime daily", phrase: "before a light meal or bedtime" },
    { source: "Take 1 tablet before the clinic meal or bedtime daily", phrase: "before the clinic meal or bedtime", options: clinicMeal },
    { source: "Take 1 tablet at bedtime or before a light meal daily", phrase: "at bedtime or before a light meal" },
    { source: "Take 1 tablet bedtime or a light meal daily", phrase: "bedtime or a light meal" },
    { source: "Take 1 tablet before a light meal or after dinner daily", phrase: "before a light meal or after dinner" },
    { source: "Take 1 tablet before a light meal or at bedtime daily", phrase: "before a light meal or at bedtime" },
    { source: "Take 1 tablet before a light meal or bedtime or breakfast daily", phrase: "before a light meal or bedtime or breakfast" },
    { source: "Take 1 tablet daily before a light meal or bedtime", phrase: "before a light meal or bedtime" },
    { source: "Take 1 tablet 30 minutes before a light meal or bedtime daily for 7 days", phrase: "30 minutes before a light meal or bedtime", days: 7 },
    { source: "1 tablet 30 minutes before a light meal or bedtime daily", phrase: "30 minutes before a light meal or bedtime" }
  ])("retains a complete unresolved alternative without a definite event: $source", fixture => {
    const parsed = parseSig(fixture.source, fixture.options), original = JSON.stringify(parsed);
    const savedOptions = JSON.stringify(fixture.options);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations), rows = projectCanonicalCourse(course).fhir;
      expect(members).toHaveLength(1);
      expect(rows).toHaveLength(1);
      const member = members[0];
      expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.anchors).toBeUndefined();
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
      expect(member.schedule?.recurrence?.offset).toBeUndefined();
      expect(member.schedule?.recurrence?.offsetMin).toBeUndefined();
      expect(member.schedule?.recurrence?.offsetMax).toBeUndefined();
      expect(member.choice).toBeUndefined();
      if (fixture.days) expect(rows[0].timing?.repeat?.boundsDuration).toMatchObject({ value: fixture.days, code: "d" });
      else expect(rows[0].timing?.repeat?.boundsDuration).toBeUndefined();
      expect(rows[0].additionalInstruction?.some(instruction => instruction.coding?.length)).toBeFalsy();
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
        expect(text.split(fixture.phrase)).toHaveLength(2);
        expect(text).not.toContain("with meals");
      }
      const days = fixture.days ?? 2;
      const due = Array.from({ length: days }, (_, index) => `2027-01-${("0" + (index + 1)).slice(-2)}T08:00:00+00:00`);
      expect(nextDueDoses(input, { ...timing, limit: days })).toEqual(due);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: days, durationUnit: "d" }))
        .toMatchObject({ totalUnits: days, unit: "tab", quantityKind: "scheduled" });
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(original);
    expect(JSON.stringify(fixture.options)).toBe(savedOptions);
  });

  it("keeps the existing branch policy for fully executable event alternatives", () => {
    const source = "Take 1 tablet before breakfast or bedtime daily", parsed = parseSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations), rows = projectCanonicalCourse(course).fhir;
      expect(members).toHaveLength(2);
      expect(rows.map(row => row.timing?.repeat?.when)).toEqual([["ACM"], ["HS"]]);
      expect(() => nextDueDoses(input, { ...timing, limit: 4 })).toThrow(/alternativeChoices/);
      expect(() => calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toThrow(/alternativeChoices/);
      const choices = members.map(member => member.choice!);
      expect(choices.every(choice => choice.groupId === choices[0].groupId)).toBe(true);
      expect(new Set(choices.map(choice => choice.branchId)).size).toBe(2);
      for (const choice of choices) {
        const alternativeChoices = { [choice.groupId]: choice.branchId };
        expect(nextDueDoses(input, { ...timing, alternativeChoices, limit: 2 })).toHaveLength(2);
        expect(calculateTotalUnits({ dosage: input, ...timing, alternativeChoices, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 2, unit: "tab" });
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("keeps actual event conjunction executable at both authored anchors", () => {
    const source = "Take 1 tablet before breakfast and bedtime daily", parsed = parseSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
      expect(course.stages.flatMap(stage => stage.administrations)).toHaveLength(1);
      expect(rows).toHaveLength(1);
      expect(rows[0].timing?.repeat?.when).toEqual(["ACM", "HS"]);
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(nextDueDoses(input, { ...timing, limit: 4 })).toHaveLength(4);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 4, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});

describe("measured disjunctive event ownership", () => {
  it.each([
    "1 tab po tid; take 1 hour before or 2 hours after meals",
    "Take 1 tablet three times daily; take 1 hour before or 2 hours after meals"
  ])("requires selection of a measured meal branch before scheduling: %s", (source) => {
    const parsed = parseSig(source), snapshot = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const query = { ...timing, eventClock: { CM: "08:00", CD: "12:00", CV: "18:00" }, limit: 3 };
      expect(() => nextDueDoses(input, query))
        .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
      expect(() => nextDueDosesDetailed(input, query))
        .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members.map(member => member.schedule?.recurrence)).toMatchObject([
        { frequency: 3, period: 1, periodUnit: "d", anchors: ["AC"], offset: 60 },
        { frequency: 3, period: 1, periodUnit: "d", anchors: ["PC"], offset: 120 }
      ]);
      expect(new Set(members.map(member => member.choice?.groupId)).size).toBe(1);
      expect(new Set(members.map(member => member.choice?.branchId)).size).toBe(2);
      for (const [index, member] of members.entries()) {
        expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
        expect(member.route?.coding?.[0].code).toBe("26643006");
        const choice = member.choice!;
        const selected = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
        const expected = (index === 0 ? ["07:00", "11:00", "17:00"] : ["10:00", "14:00", "20:00"])
          .map(clock => `2027-01-01T${clock}:00+00:00`);
        expect(nextDueDoses(input, selected)).toEqual(expected);
        const detailed = nextDueDosesDetailed(input, selected);
        expect(detailed.map(dose => dose.time)).toEqual(expected);
        expect(detailed.map(dose => dose.administration.amounts?.[0]?.quantity?.value)).toEqual([1, 1, 1]);
        expect(calculateTotalUnits({ dosage: input, ...selected, durationValue: 1, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 3, unit: "tab" });
      }
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("before meals");
      expect(en).toContain("after meals");
      expect(en).not.toContain("1 hour 1 tablet");
      expect(en).toBe("choose one: take 1 tablet orally three times daily 1 hour before meals or take 1 tablet orally three times daily 2 hours after meals.");
      expect(th).toBe("เลือกอย่างใดอย่างหนึ่ง: รับประทานครั้งละ 1 เม็ด วันละ 3 ครั้ง ก่อนอาหาร 1 ชั่วโมง หรือ รับประทานครั้งละ 1 เม็ด วันละ 3 ครั้ง หลังอาหาร 2 ชั่วโมง.");
      expect(th).toContain("ก่อนอาหาร");
      expect(th).toContain("หลังอาหาร");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(snapshot);
  });
});


describe("selected meal nominal in measured alternatives", () => {
  const options: ParseOptions = { instructionConceptMap: {
    "breakfast with milk": { code: "breakfast-with-milk", display: "breakfast with milk", role: AdviceArgumentRole.MealState }
  } };

  it.each(["Take 1 tablet daily; take ", "Take 1 tablet "])("keeps the complete configured meal choice as authored timing: %s", lead => {
    const phrase = "1 hour before or 2 hours after breakfast with milk";
    const source = lead + phrase;
    const parsed = parseSig(source, options), original = JSON.stringify(parsed), originalOptions = JSON.stringify(options);
    const restated = lead === "Take 1 tablet daily; take ";
    const inputs = [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))];
    if (restated) inputs.push(JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext))));
    for (const input of inputs) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      if (restated) {
        // The authored cadence is visible for review. This provider meal
        // is not a computable breakfast clock on which to schedule either arm.
        expect(members[0].schedule).toBeUndefined();
        const provisional = members[0].provisionalSchedule?.recurrence;
        expect(provisional).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        expect(provisional?.anchors?.length ?? 0).toBe(0);
        expect(provisional?.offset).toBeUndefined();
        const query = { ...timing, eventClock: { CM: "08:00" as const } };
        expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([]);
        expect(() => calculateTotalUnits({ ...query, dosage: input, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toThrow(expect.objectContaining({ code: "timing-required" }));
      }
      expect(members[0].schedule?.recurrence?.courseLength).toBeUndefined();
      expect(members[0].schedule?.recurrence?.anchors).toBeUndefined();
      expect(members[0].schedule?.recurrence?.offset).toBeUndefined();
      expect(members[0].choice).toBeUndefined();
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
        expect(text.split(phrase)).toHaveLength(2);
        expect(text).not.toContain("take with milk");
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
    expect(JSON.stringify(options)).toBe(originalOptions);
  });

  it("retains both executable offsets for ordinary breakfast", () => {
    const source = "Take 1 tablet daily; take 1 hour before or 2 hours after breakfast";
    const parsed = parseSig(source, options);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members.map(member => member.schedule?.recurrence)).toMatchObject([
        { frequency: 1, period: 1, periodUnit: "d", anchors: ["ACM"], offset: 60 },
        { frequency: 1, period: 1, periodUnit: "d", anchors: ["PCM"], offset: 120 }
      ]);
      expect(new Set(members.map(member => member.choice?.groupId)).size).toBe(1);
      expect(new Set(members.map(member => member.choice?.branchId)).size).toBe(2);
      expect(() => nextDueDoses(input, { ...timing, limit: 2 })).toThrow(/alternativeChoices/);
      for (const [index, member] of members.entries()) {
        const choice = member.choice!;
        expect(nextDueDoses(input, { ...timing, eventClock: { CM: "08:00" }, limit: 1,
          alternativeChoices: { [choice.groupId]: choice.branchId } }))
          .toEqual([index ? "2027-01-01T10:00:00+00:00" : "2027-01-01T07:00:00+00:00"]);
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});

describe("registered accompaniment alternatives", () => {
  it.each([
    { source: "Take 1 tablet daily with food or milk", locale: "en", alternative: true, en: "food or milk", th: "อาหารหรือนม" },
    { source: "Take 1 tablet daily with food", locale: "en", alternative: false, en: "", th: "" },
    { source: "กินครั้งละ 1 เม็ด วันละครั้ง พร้อมอาหารหรือนม", locale: "th", alternative: true, en: "food or milk", th: "อาหารหรือนม" },
    { source: "กินครั้งละ 1 เม็ด วันละครั้ง พร้อมอาหาร", locale: "th", alternative: false, en: "", th: "" },
    { source: "Take 1 tablet daily with milk or food", locale: "en", alternative: true, en: "milk or food", th: "นมหรืออาหาร" },
    { source: "กินครั้งละ 1 เม็ด วันละครั้ง พร้อมนมหรืออาหาร", locale: "th", alternative: true, en: "milk or food", th: "นมหรืออาหาร" },
    { source: "Take 1 tablet daily with food or with milk.", locale: "en", alternative: true,
      en: "food or milk", th: "อาหารหรือนม", nominal: "food or with milk" },
    { source: "Take 1 tablet daily with milk or with food.", locale: "en", alternative: true,
      en: "milk or food", th: "นมหรืออาหาร", nominal: "milk or with food" },
    { source: "รับประทาน 1 เม็ดทุกวันพร้อมนมหรือพร้อมอาหาร", locale: "th", alternative: true,
      en: "milk or food", th: "นมหรืออาหาร", nominal: "นมหรือพร้อมอาหาร" },
    { source: "รับประทาน 1 เม็ดทุกวันพร้อมอาหารหรือพร้อมนม", locale: "th", alternative: true,
      en: "food or milk", th: "อาหารหรือนม", nominal: "อาหารหรือพร้อมนม" },
    { source: "รับประทาน 1 เม็ดทุกวัน พร้อมนม หรือ พร้อมอาหาร", locale: "th", alternative: true,
      en: "milk or food", th: "นมหรืออาหาร", nominal: "นม หรือ พร้อมอาหาร" },
    { source: "รับประทาน 1 เม็ดทุกวัน พร้อมอาหาร หรือ พร้อมนม", locale: "th", alternative: true,
      en: "food or milk", th: "อาหารหรือนม", nominal: "อาหาร หรือ พร้อมนม" }
  ])("preserves the complete accompaniment and independent daily dose: $source", fixture => {
    const parsed = parseSig(fixture.source, { locale: fixture.locale }), snapshot = JSON.stringify(parsed);
    if (fixture.alternative) {
      const argument = parsed.meta.canonical.clauses.flatMap(clause => clause.additionalInstructions ?? [])
        .flatMap(instruction => instruction.frames ?? []).flatMap(frame => frame.args)
        .find(value => value.role === AdviceArgumentRole.Substance && value.relation === "with");
      expect.soft(argument?.components?.filter(component => component.role === "head")
        .map(component => component.coding?.code)).toEqual(fixture.en === "milk or food"
          ? ["70813002", "255620007"] : ["255620007", "70813002"]);
      expect.soft(argument?.span && fixture.source.slice(argument.span.start, argument.span.end))
        .toBe(fixture.nominal ?? (fixture.locale === "en" ? fixture.en : fixture.th));
    }
    for (const input of [parsed.meta.canonical.course!,
      structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)), structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect.soft(members[0].schedule?.recurrence?.anchors).toEqual(fixture.alternative ? undefined : ["C"]);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      if (fixture.alternative) {
        expect.soft(en.toLowerCase()).toContain(fixture.en);
        expect.soft(th).toContain(fixture.th);
        expect.soft(en.toLowerCase()).not.toContain("with meals");
      } else {
        expect(en).toBe("Take 1 tablet orally once daily with meals.");
        expect(th).toBe("รับประทานครั้งละ 1 เม็ด วันละครั้ง พร้อมอาหาร.");
      }
      const query = { ...timing, eventClock: { C: "13:15" }, limit: 1 };
      const due = nextDueDosesDetailed(input, query);
      expect.soft(due.map(value => value.time)).toEqual([
        fixture.alternative ? "2027-01-01T08:00:00+00:00" : "2027-01-01T13:15:00+00:00"
      ]);
      expect.soft(due[0].origins.some(origin => origin.kind === "anchor" && origin.code === "C"))
        .toBe(!fixture.alternative);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 1, unit: "tab", quantityKind: "scheduled" });
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(snapshot);
  });
});


describe("registered shared meal relation alternatives", () => {
  it.each(["With or after food", "After or with food"])(
    "preserves the whole relation choice without selecting a meal clock: %s", phrase => {
      const source = "Take 1 tablet daily. " + phrase;
      const parsed = parseSig(source), snapshot = JSON.stringify(parsed);
      const query = { ...timing, eventClock: { C: "13:15", CM: "08:00", PC: "17:45", HS: "21:00" } };
      for (const input of [parsed.meta.canonical.course!,
        JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
        expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        expect(members[0].schedule?.recurrence?.anchors ?? []).toEqual([]);
        expect(members[0].choice).toBeUndefined();
        const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
        const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(english).toMatch(/(?:with or after|after or with) food/u);
        expect(thai).toMatch(/(?:พร้อมหรือหลัง|หลังหรือพร้อม)อาหาร/u);
        const due = nextDueDosesDetailed(input, { ...query, limit: 2 });
        expect(due.map(dose => dose.time)).toEqual([
          "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
        ]);
        expect(due.every(dose => dose.administration.amounts?.[0]?.quantity?.value === 1)).toBe(true);
        expect(due.every(dose => !dose.origins.some(origin => origin.kind === "anchor"))).toBe(true);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 2, unit: "tab", quantityKind: "scheduled" });
        expect(course.instruction).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(JSON.stringify(parsed)).toBe(snapshot);
    }
  );
});


describe("selected event alternatives retain calendar and nested choices", () => {
  it("applies an unscoped Sunday exclusion to each selected event branch", () => {
    const source = "Take 1 tablet 1 hour before or 2 hours after breakfast, except Sundays";
    const parsed = parseSig(source), snapshot = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      for (const [index, member] of members.entries()) {
        expect(member.schedule?.recurrence?.dayOfWeek).toEqual(["mon", "tue", "wed", "thu", "fri", "sat"]);
        expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
        const choice = member.choice!;
        const query = { ...timing, from: "2027-01-03T00:00:00Z", eventClock: { CM: "08:00" }, limit: 2,
          alternativeChoices: { [choice.groupId]: choice.branchId } };
        const hour = index === 0 ? "07" : "10";
        expect(nextDueDoses(input, query)).toEqual([
          `2027-01-04T${hour}:00:00+00:00`, `2027-01-05T${hour}:00:00+00:00`
        ]);
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(snapshot);
  });

  it("retains bedtime as the third branch of an existing measured event choice", () => {
    const source = "Take 1 tablet 1 hour before or 2 hours after breakfast or at bedtime";
    const parsed = parseSig(source), snapshot = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(3);
      expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["ACM"], ["PCM"], ["HS"]]);
      expect(members.map(member => member.schedule?.recurrence?.offset)).toEqual([60, 120, undefined]);
      expect(new Set(members.map(member => member.choice?.groupId)).size).toBe(1);
      expect(new Set(members.map(member => member.choice?.branchId)).size).toBe(2);
      expect(members[0].choice?.branchId).toBe(members[1].choice?.branchId);
      expect(members[0].choice?.nested?.groupId).toBe(members[1].choice?.nested?.groupId);
      expect(members[0].choice?.nested?.branchId).not.toBe(members[1].choice?.nested?.branchId);
      expect(members[2].choice?.nested).toBeUndefined();
      const query = { ...timing, eventClock: { CM: "08:00", HS: "22:00" }, limit: 3 };
      expect(() => nextDueDoses(input, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
      const parent = members[0].choice!;
      expect(() => nextDueDoses(input, { ...query, alternativeChoices: { [parent.groupId]: parent.branchId } }))
        .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
      for (const [index, member] of members.entries()) {
        expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
        const choice = member.choice!;
        const alternativeChoices = { [choice.groupId]: choice.branchId,
          ...(choice.nested ? { [choice.nested.groupId]: choice.nested.branchId } : {}) };
        expect(nextDueDoses(input, { ...query, alternativeChoices }))
          .toEqual(["01", "02", "03"].map(day => `2027-01-${day}T${["07", "10", "22"][index]}:00:00+00:00`));
        expect(calculateTotalUnits({ dosage: input, ...query, alternativeChoices, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 2, unit: "tab" });
      }
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/bedtime/iu);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ก่อนนอน");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(snapshot);
  });
});


describe("named withholding target within selected event alternatives", () => {
  it.each([
    { nominal: "after-breakfast", selectedIndex: 1 },
    { nominal: "after breakfast", selectedIndex: 1 },
    { nominal: "before-breakfast", selectedIndex: 0 }
  ])("binds only the authored $nominal dose and retains source choice order", ({ nominal, selectedIndex }) => {
    const source = "Take 1 tablet 1 hour before or 2 hours after breakfast. Hold the " +
      nominal + " dose if systolic BP is over 100";
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["ACM"], ["PCM"]]);
      expect(members.map(member => member.schedule?.recurrence?.offset)).toEqual([60, 120]);
      expect(members[selectedIndex].predicate).toMatchObject({ kind: "not", condition: {
        kind: "measurement", name: "sbp", operation: "gt", value: 100
      } });
      expect(members[1 - selectedIndex].predicate).toBeUndefined();
      expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
      expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
      const holds = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? [])
        .filter(action => action.predicate.semanticClass === "withhold-administration");
      expect(holds).toHaveLength(1);
      for (const [index, member] of members.entries()) {
        expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
        const choice = member.choice!;
        for (const sbp of [100, 120]) {
          const query = { ...timing, eventClock: { CM: "08:00" },
            alternativeChoices: { [choice.groupId]: choice.branchId },
            evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
              evaluateMedicationCondition(condition, { sbp }) };
          const held = sbp > 100 && index === selectedIndex;
          expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual(held ? [] :
            ["01", "02"].map(day => `2027-01-${day}T${index === 0 ? "07" : "10"}:00:00+00:00`));
          expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
            .toMatchObject({ totalUnits: held ? 0 : 2, unit: "tab" });
        }
      }
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text.split("SBP")).toHaveLength(2);
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});


describe("FULL6207856110 selected meal cadence and mixed alternatives", () => {
  it("keeps a complete provider meal nominal unresolved before its stock breakfast prefix", () => {
    const options: ParseOptions = { instructionConceptMap: {
      "breakfast with milk": { code: "breakfast-with-milk", display: "breakfast with milk", role: AdviceArgumentRole.MealState }
    } };
    for (const qualified of [true, false]) {
      const source = "Take 1 tablet every other breakfast" + (qualified ? " with milk" : "");
      const parsed = parseSig(source, options), original = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!,
        JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const saved = JSON.stringify(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        const query = { ...timing, eventClock: { CM: "08:00" }, limit: 2 };
        if (qualified) {
          expect(members[0].schedule?.recurrence?.anchors).toBeUndefined();
          expect(members[0].schedule?.recurrence?.period).not.toBe(2);
          expect(nextDueDoses(input, query)).toEqual([]);
          expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: "d" })).toThrow(/no executable frequency/);
          for (const locale of ["en", "th"]) {
            expect(formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase())
              .toContain("every other breakfast with milk");
          }
        } else {
          expect(members[0].schedule?.recurrence).toMatchObject({ period: 2, periodUnit: "d", anchors: ["CM"] });
          expect(nextDueDoses(input, query)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-03T08:00:00+00:00"]);
          expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: "d" }))
            .toMatchObject({ totalUnits: 2, unit: "tab" });
        }
        expect(course.instruction).toBe(source);
        expect(JSON.stringify(input)).toBe(saved);
      }
      expect(JSON.stringify(parsed)).toBe(original);
    }
  });

  it.each(["before", "with"] as const)("retains an unmeasured %s branch beside the selected measured alternative", relation => {
    const source = "Take 1 tablet " + relation + " or 30 minutes after breakfast";
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([[relation === "before" ? "ACM" : "CM"], ["PCM"]]);
      expect(members.map(member => member.schedule?.recurrence?.offset)).toEqual([undefined, 30]);
      expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
      expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
      const query = { ...timing, eventClock: { CM: "08:00", ACM: "07:00", PCM: "09:00" }, limit: 1 };
      expect(() => nextDueDoses(input, query)).toThrow(/Choose one branch/);
      for (const [index, member] of members.entries()) {
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        const choice = member.choice!;
        const selected = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
        expect(nextDueDoses(input, selected)).toEqual(["2027-01-01T" + (index ? "09:30" : relation === "before" ? "07:00" : "08:00") + ":00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...selected, durationValue: 4, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 4, unit: "tab" });
      }
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toMatch(locale === "en" ? /Choose one:.* or / : /เลือกอย่างใดอย่างหนึ่ง:.* หรือ /);
        expect(text).toContain("30");
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});


describe("FULL6208297780 counted complete meal nominals", () => {
  it.each(["once every", "1 or 2 times every"])("keeps the selected complete meal with %s", cadence => {
    const options: ParseOptions = { instructionConceptMap: {
      "breakfast with milk": { code: "breakfast-with-milk", display: "breakfast with milk", role: AdviceArgumentRole.MealState }
    } };
    for (const qualified of [true, false]) {
      const source = "Take 1 tablet " + cadence + " breakfast" + (qualified ? " with milk" : "");
      const parsed = parseSig(source, options), saved = JSON.stringify(parsed), savedOptions = JSON.stringify(options);
      for (const input of [parsed.meta.canonical.course!,
        JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        const recurrence = members[0].schedule?.recurrence;
        const query = { ...timing, eventClock: { CM: "08:00" }, limit: 2 };
        if (qualified) {
          expect(recurrence?.anchors).toBeUndefined();
          expect(recurrence?.period).toBeUndefined();
          expect(nextDueDoses(input, query)).toEqual([]);
          expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: "d" }))
            .toThrow(/no executable frequency/);
          for (const locale of ["en", "th"]) {
            expect(formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase())
              .toContain(cadence + " breakfast with milk");
          }
        } else {
          expect(recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d", anchors: ["CM"] });
          expect(recurrence?.frequencyMax).toBe(cadence === "once every" ? undefined : 2);
          expect(nextDueDoses(input, query)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
          expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: "d" }))
            .toMatchObject({ totalUnits: 4, unit: "tab" });
        }
        expect(course.instruction).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(JSON.stringify(parsed)).toBe(saved);
      expect(JSON.stringify(options)).toBe(savedOptions);
    }
  });
});

describe("shared measured quantities before one event governor", () => {
  it.each([
    "",
    " Skip the 1 hour before breakfast dose if systolic BP is over 100.",
    " Hold the 1 hour before breakfast dose if systolic BP is over 100."
  ])("retains two offsets and the exact selected hold: %s", tail => {
    const source = "Take 1 tablet 30 minutes or 1 hour before breakfast." + tail;
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["ACM"], ["ACM"]]);
      expect(members.map(member => member.schedule?.recurrence?.offset)).toEqual([30, 60]);
      expect(members.every(member => Boolean(member.choice))).toBe(true);
      expect(new Set(members.map(member => member.choice!.groupId)).size).toBe(1);
      expect(new Set(members.map(member => member.choice!.branchId)).size).toBe(2);
      expect(projectCanonicalCourse(course).fhir.every(row => !row.timing?.repeat?.boundsDuration)).toBe(true);
      expect(members[0].predicate).toBeUndefined();
      if (tail) expect(members[1].predicate).toMatchObject({ kind: "not", condition: {
        kind: "measurement", name: "sbp", operation: "gt", value: 100
      } });
      else expect(members[1].predicate).toBeUndefined();
      for (const [index, member] of members.entries()) {
        expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
        for (const sbp of [100, 120]) {
          const choice = member.choice!;
          const query = { ...timing, eventClock: { CM: "08:00" },
            alternativeChoices: { [choice.groupId]: choice.branchId },
            evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
              evaluateMedicationCondition(condition, { sbp }) };
          const held = Boolean(tail) && sbp > 100 && index === 1;
          expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual(held ? [] :
            ["01", "02"].map(day => "2027-01-" + day + "T" +
              (index === 0 ? "07:30" : "07:00") + ":00+00:00"));
          expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
            .toMatchObject({ totalUnits: held ? 0 : 2, unit: "tab" });
        }
      }
      for (const locale of ["en", "th"]) for (const style of ["short", "long"] as const) {
        const text = formatSig(input, style, { locale, realizationMode: "normalized" });
        if (locale === "en") {
          expect(text).toContain("30 minutes before breakfast");
          expect(text).toContain("1 hour before breakfast");
          expect(text).not.toMatch(/for 30 minutes|x30min/u);
        } else {
          expect(text).toContain("ก่อนอาหารเช้า 30 นาที");
          expect(text).toContain("ก่อนอาหารเช้า 1 ชั่วโมง");
          expect(text).not.toContain("เป็นเวลา 30 นาที");
        }
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("retains an explicitly authored course beside the shared event choice", () => {
    const source = "Take 1 tablet 30 minutes or 1 hour before breakfast for 7 days.";
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(2);
      expect(rows.map(row => row.timing?.repeat?.offset)).toEqual([30, 60]);
      expect(rows.map(row => row.timing?.repeat?.boundsDuration)).toEqual([
        expect.objectContaining({ value: 7, code: "d" }),
        expect.objectContaining({ value: 7, code: "d" })
      ]);
      expect(course.instruction).toBe(source);
    }
  });

  it("keeps a complete provider meal nominal ahead of a contained event", () => {
    const source = "Take 1 tablet 30 minutes or 1 hour before a light breakfast for 7 days.";
    const parsed = parseSig(source, lightBreakfast), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].timing?.repeat?.when).toBeUndefined();
      expect(rows[0].timing?.repeat?.offset).toBeUndefined();
      expect(rows[0].timing?.repeat?.boundsDuration).toMatchObject({ value: 7, code: "d" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("30 minutes or 1 hour before a light breakfast");
      expect(course.instruction).toBe(source);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});


describe("measured withholding target within same event alternatives", () => {
  it.each([
    "Skip the 1 hour before breakfast dose",
    "Skip the dose 1 hour before breakfast",
    "Hold the dose 1 hour before breakfast"
  ])("binds the selected relative target: %s", tail => {
    const source = "Take 1 tablet 30 minutes before or 1 hour before breakfast. " +
      tail + " if systolic BP is over 100.";
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["ACM"], ["ACM"]]);
      expect(members.map(member => member.schedule?.recurrence?.offset)).toEqual([30, 60]);
      expect(members[0].predicate).toBeUndefined();
      expect(members[1].predicate).toMatchObject({ kind: "not", condition: {
        kind: "measurement", name: "sbp", operation: "gt", value: 100
      } });
      const holds = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? [])
        .filter(action => action.predicate.semanticClass === "withhold-administration");
      expect(holds).toHaveLength(1);
      expect(holds[0].args.some(argument => argument.role === AdviceArgumentRole.Duration)).toBe(false);
      const targetTime = holds[0].args.find(argument => argument.role === AdviceArgumentRole.Time)!;
      expect(targetTime).toMatchObject({ normalized: "CM", relation: "before", quantity: { value: 1, unit: "h" } });
      expect(source.slice(targetTime.span!.start, targetTime.span!.end)).toBe(targetTime.text);
      expect(targetTime.text).toBe("1 hour before breakfast");
      const object = holds[0].args.find(argument => argument.role === AdviceArgumentRole.Object)!;
      expect(source.slice(object.span!.start, object.span!.end)).toBe(object.text);
      expect(object.coding).toBeUndefined();
      for (const [index, member] of members.entries()) {
        expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
        const choice = member.choice!;
        for (const sbp of [100, 120]) {
          const query = { ...timing, eventClock: { CM: "08:00" },
            alternativeChoices: { [choice.groupId]: choice.branchId },
            evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
              evaluateMedicationCondition(condition, { sbp }) };
          const held = sbp > 100 && index === 1;
          expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual(held ? [] :
            ["01", "02"].map(day => "2027-01-" + day + "T" + (index === 0 ? "07:30" : "07:00") + ":00+00:00"));
          expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
            .toMatchObject({ totalUnits: held ? 0 : 2, unit: "tab" });
        }
      }
      for (const locale of ["en", "th"]) for (const style of ["short", "long"] as const) {
        const text = formatSig(input, style, { locale, realizationMode: "normalized" });
        expect(text.length).toBeGreaterThan(0);
        if (locale === "en") {
          expect(text).not.toMatch(/\bfor 1 hour\b/u);
          if (style === "long") expect(text).toMatch(/(?:Withhold|Hold) medication dose 1 hour before breakfast/u);
        } else if (style === "long") {
          expect(text).toContain("1 ชั่วโมงก่อนอาหารเช้า");
          expect(text).not.toMatch(/\b(?:dose|breakfast|hour)\b/u);
        }
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("keeps a bare target broad and complete configured nominal wording authoritative", () => {
    const prefix = "Take 1 tablet 30 minutes before or 1 hour before breakfast. ";
    const bare = parseSig(prefix + "Skip the before-breakfast dose if systolic BP is over 100.");
    for (const member of bare.meta.canonical.course!.stages.flatMap(stage => stage.administrations))
      expect(member.predicate).toMatchObject({ kind: "not", condition: { name: "sbp", value: 100 } });
    const options: ParseOptions = { instructionConceptMap: {
      "the 1 hour before breakfast dose": { code: "clinic-dose", display: "the clinic dose",
        role: AdviceArgumentRole.Object, i18n: { th: "ยาตามคำสั่งคลินิก" } }
    } };
    const source = prefix + "Skip the 1 hour before breakfast dose if systolic BP is over 100.";
    const parsed = parseSig(source, options), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      const action = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? [])
        .find(frame => frame.predicate.semanticClass === "withhold-administration");
      expect(action?.args).toEqual(expect.arrayContaining([expect.objectContaining({
        role: AdviceArgumentRole.Object, conceptId: "clinic-dose", text: "the 1 hour before breakfast dose"
      })]));
      expect(action?.args.some(argument => argument.role === AdviceArgumentRole.Time ||
        argument.role === AdviceArgumentRole.Duration)).toBe(false);
      expect(action?.relation).toBeUndefined();
      expect(members.every(member => !member.predicate)).toBe(true);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ยาตามคำสั่งคลินิก");
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});


describe("shared Event heads with a measured second alternative", () => {
  const fixtures = [
    { source: "Take 1 tablet after or 20 minutes before dinner", anchors: ["PCV", "ACV"],
      due: ["19:00", "16:40"] },
    { source: "Take 1 tablet before or 20 minutes before dinner", anchors: ["ACV", "ACV"],
      due: ["17:00", "16:40"] }
  ];
  for (const fixture of fixtures) it("keeps both selected offsets in " + fixture.source, () => {
    const parsed = parseSig(fixture.source);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      const members = course.stages[0].administrations;
      expect(members).toHaveLength(2);
      expect(members.map(member => member.schedule?.recurrence?.anchors))
        .toEqual(fixture.anchors.map(anchor => [anchor]));
      expect(members.map(member => member.schedule?.recurrence?.offset)).toEqual([undefined, 20]);
      expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
      expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
      const query = { ...timing, eventClock: { CV: "18:00", ACV: "17:00", PCV: "19:00" }, limit: 1 };
      expect(() => nextDueDoses(input, query)).toThrow(/Choose one branch/);
      for (const [index, member] of members.entries()) {
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        const choice = member.choice;
        if (!choice) throw new Error("Missing authored Event alternative");
        const selected = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
        expect(nextDueDoses(input, selected)).toEqual(["2027-01-01T" + fixture.due[index] + ":00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...selected, durationValue: 4,
          durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: 4, unit: "tab" });
      }
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toMatch(locale === "en" ? /Choose one:.* or / : /เลือกอย่างใดอย่างหนึ่ง:.* หรือ /);
        expect(text).toContain("20");
      }
      expect(course.instruction).toBe(fixture.source);
    }
  });
});

it("keeps a three-day BID course when the meal and bedtime are alternative instructions", () => {
  const source = "Take 2 tablets 15 minutes before a light meal or at bedtime BID for 3 days";
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].choice).toBeUndefined();
    expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    const row = projectCanonicalCourse(course).fhir[0];
    expect(row.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d",
      boundsDuration: { value: 3, code: "d" } });
    expect(row.timing?.repeat?.when).toBeUndefined();
    expect(row.additionalInstruction?.map(item => item.text)).toEqual(["15 minutes before a light meal or at bedtime"]);
    expect(calculateTotalUnits({ dosage: course, ...timing, durationValue: 3, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 12, unit: "tab" });
  }
});

it.each([
  ["take", [2, 2]],
  ["take 1 tablet", [2, 1, 1]]
] as const)("preserves separate authored amounts across a repeated meal qualifier starting with %s", (method, doses) => {
  const parsed = parseSig(`Take 2 tablets BID; ${method} 30 minutes before or 1 hour after meals`);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members.map(member => member.amounts?.[0].quantity?.value)).toEqual(doses);
    expect(members[0].schedule?.recurrence?.frequency).toBe(2);
    expect(members.slice(-2).map(member => member.schedule?.recurrence)).toMatchObject([
      { anchors: ["AC"], offset: 30 }, { anchors: ["PC"], offset: 60 }
    ]);
    if (doses.length === 2) expect(members[1].schedule?.recurrence?.frequency).toBe(2);
    else expect(members[0].choice).toBeUndefined();
  }
});
