import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, calculateTotalUnits, formatSig, importCanonicalCourse,
  nextDueDoses, parseSig, projectCanonicalCourse, type ParseOptions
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
