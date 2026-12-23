import { describe, expect, it } from "vitest";
import {
  formatSig,
  parseSig as parsePublicSig, importCanonicalCourse, projectCanonicalCourse,
  calculateTotalUnits,
  fromFhirDosage,
  getDosageAlternativeChoice,
  getInstructionActionLocaleAdapter,
  nextDueDoses,
  registerInstructionActionLocaleAdapter,
  TIMING_OFFSET_EXACT_EXTENSION_URL,
  TIMING_OFFSET_MIN_EXTENSION_URL,
  toDosageDetails,
  toFhirR5Dosages
} from "../src";
import { parseSig } from "./helpers/r5-parser";
import { AdviceArgumentRole, FhirPeriodUnit, RouteCode, type FhirR6DosageInstruction, type ParseOptions } from "../src/types";

describe("exact instants and measured external activities", () => {
  it.each([false, true])("retains the complete instants alongside a possible date-only event: %s", partial => {
    const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4 };
    const instants = ["2027-01-01T17:15:00Z", "2027-01-03T13:45:00Z"];
    const event = partial ? [instants[0], "2027-01-02", instants[1]] : instants;
    const row = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { event, repeat: {
        frequency: 1, period: 1, periodUnit: "d" as const, extension: [{
          url: "urn:ezmedicationinput:StructureDefinition:medication-timing-activity-window",
          extension: [
            { url: "relation", valueCode: "after" },
            { url: "activity", valueCodeableConcept: { text: "exercise" } },
            { url: "offset", valueQuantity: { value: 30, system: "http://unitsofmeasure.org", code: "min" } }
          ]
        }]
      } }
    };
    const r6 = { step: [{ component: [JSON.parse(JSON.stringify(row))] }] };
    for (const dosage of [importCanonicalCourse(row), JSON.parse(JSON.stringify(row)), r6]) {
      const before = JSON.stringify(dosage);
      const [member] = importCanonicalCourse(dosage).stages[0].administrations;
      expect(member.schedule?.explicitEvents).toEqual(event);
      expect(member.schedule?.recurrence?.activityTiming).toMatchObject([{ relation: "after", offset: 30 }]);
      expect(nextDueDoses(dosage, query)).toEqual(["2027-01-01T17:15:00+00:00", "2027-01-03T13:45:00+00:00"]);
      const supply = { ...query, dosage, durationValue: 4, durationUnit: "d" as const };
      if (partial) expect(() => calculateTotalUnits(supply)).toThrow(expect.objectContaining({ code: "timing-required" }));
      else expect(calculateTotalUnits(supply)).toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(calculateTotalUnits({ ...supply, durationValue: 1 })).toMatchObject({ totalUnits: 1, unit: "tab" });
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });
});

describe("daily meal cardinality on explicit dates", () => {
  it("excludes unselected meals when proving a ranged offset disjoint from supply", () => {
    const row = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { event: ["2027-01-01"], repeat: { frequency: 1, period: 1,
        periodUnit: "d" as const, when: ["AC"], extension: [
          { url: TIMING_OFFSET_MIN_EXTENSION_URL, valueInteger: 30 },
          { url: "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-max", valueInteger: 60 }
        ] } } };
    const query = { orderedAt: "2026-12-31T00:00:00Z", from: "2027-01-01T17:30:00Z",
      timeZone: "UTC", eventClock: { CM: "08:00", CD: "12:30", CV: "18:30" },
      durationValue: 30, durationUnit: "min" as const };
    const before = JSON.stringify(row);
    expect(calculateTotalUnits({ ...query, dosage: row })).toMatchObject({ totalUnits: 0, unit: "tab" });
    expect(() => calculateTotalUnits({ ...query, dosage: row, from: "2027-01-01T07:00:00Z" }))
      .toThrow(expect.objectContaining({ code: "timing-required" }));

    const specific = { ...row, timing: { ...row.timing, repeat: { ...row.timing.repeat, when: ["ACM"] } } };
    const exact = { ...row, timing: { ...row.timing, repeat: {
      ...row.timing.repeat, extension: undefined, offset: 30
    } } };
    const authored = { ...row, timing: { ...row.timing, event: ["2027-01-01T17:45:00Z"] } };
    for (const [dosage, totalUnits] of [[specific, 0], [exact, 0], [authored, 1]] as const) {
      const saved = JSON.stringify(dosage);
      expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits, unit: "tab" });
      expect(JSON.stringify(dosage)).toBe(saved);
    }
    const returned = projectCanonicalCourse(importCanonicalCourse(row)).fhir[0];
    expect(returned.timing?.event).toEqual(row.timing.event);
    expect(returned.timing?.repeat).toMatchObject(row.timing.repeat);
    expect(JSON.stringify(row)).toBe(before);
  });

  it.each([
    ["2026-01-05", "2026-01-05T07:30:00+00:00"],
    ["2026-01-05T12:15:00Z", "2026-01-05T12:15:00+00:00"]
  ])("keeps one daily meal opportunity without replacing an authored instant: %s", (event, expected) => {
    const row = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { event: [event], repeat: { frequency: 1, period: 1,
        periodUnit: "d" as const, when: ["AC"] } } };
    const r6 = { step: [{ component: [JSON.parse(JSON.stringify(row))] }] };
    const query = { from: "2026-01-05T00:00:00Z", orderedAt: "2026-01-05T00:00:00Z",
      timeZone: "UTC", eventClock: { CM: "08:00", CD: "12:30", CV: "18:30" },
      mealOffsets: { AC: -30 }, limit: 5 };
    for (const dosage of [row, r6, importCanonicalCourse(row)]) {
      const before = JSON.stringify(dosage);
      expect(nextDueDoses(dosage, query)).toEqual([expected]);
      expect(calculateTotalUnits({ ...query, dosage, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 1, unit: "tab" });
      const returned = projectCanonicalCourse(importCanonicalCourse(dosage)).fhir[0];
      expect(returned.timing?.event).toEqual([event]);
      expect(returned.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d", when: ["AC"] });
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });
});

describe("cadence and measured external activities", () => {
  const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2,
    frequencyDefaults: { byFrequency: { "freq:1/d": ["11:00"], "freq:2/d": ["10:00", "18:00"] } } };

  it.each([
    ["Take 1 tablet daily 15 minutes before exercise.", 15, 3, "tab"],
    ["Apply 1 g to skin within 30 minutes after bathing BID", 30, 6, "g"]
  ])("keeps undated Activity as untimed capacity in %s", (source, minutes, amount, unit) => {
    const parsed = parsePublicSig(source);
    for (const dosage of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(dosage);
      const [member] = importCanonicalCourse(dosage).stages[0].administrations;
      const [placement] = member.schedule!.recurrence!.activityTiming!;
      expect(placement.offset ?? placement.offsetMax).toBe(minutes);
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(calculateTotalUnits({ ...query, dosage, durationValue: 3, durationUnit: "d" }))
        .toMatchObject({ totalUnits: amount, unit, quantityKind: "maximum" });
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });

  it.each([
    { source: "Take 1 tablet daily 30 minutes after dialysis.", code: "108241001" },
    { source: "รับประทาน 1 เม็ด วันละครั้ง หลังฟอกเลือด 30 นาที", code: "302497006" },
    { source: "Take 1 tablet daily at 08:00 30 minutes after dialysis.", code: "108241001", clock: true }
  ])("keeps the registered dialysis placement on its authored cadence: $source", ({ source, code, clock }) => {
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.instruction).toBe(source);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.amounts[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({
        frequency: 1, period: 1, periodUnit: "d",
        activityTiming: [{ relation: "after", offset: 30, activity: { coding: { code } } }]
      });
      expect(member.schedule?.recurrence?.clocks).toEqual(clock ? ["08:00:00"] : undefined);
      expect(nextDueDoses(input, query)).toEqual(clock
        ? ["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"] : []);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 3, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 3, unit: "tab", quantityKind: clock ? "scheduled" : "maximum" });
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it("retains the authored knee on a morning reapplication", () => {
    const source = "Apply 1 g to the left knee in the morning and reapply 30 minutes after swimming";
    const parsed = parsePublicSig(source);
    for (const dosage of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(dosage), course = importCanonicalCourse(dosage);
      const rows = projectCanonicalCourse(course).fhir;
      expect(course.instruction).toBe(source);
      expect(rows.map(row => row.site?.text)).toEqual(["left knee", "left knee"]);
      expect(rows.map(row => row.doseAndRate?.[0].doseQuantity)).toEqual([
        expect.objectContaining({ value: 1, unit: "g" }), expect.objectContaining({ value: 1, unit: "g" })
      ]);
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });

  it.each([
    { source: "Apply 1 g every 2 hours and reapply 30 minutes after swimming.", sites: [undefined, undefined] },
    { source: "Apply 1 g to the left knee every 2 hours and reapply 30 minutes after swimming.",
      sites: ["left knee", "left knee"] },
    { source: "Apply 1 g to the left knee every 2 hours and reapply to the right knee 30 minutes after swimming.",
      sites: ["left knee", "right knee"] }
  ])("preserves the elapsed cadence and site alongside a measured reapplication: $source", ({ source, sites }) => {
    const parsed = parsePublicSig(source);
    for (const dosage of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(dosage);
      const rows = projectCanonicalCourse(importCanonicalCourse(dosage)).fhir;
      expect(rows.map(row => row.site?.text)).toEqual(sites);
      expect(rows.map(row => row.doseAndRate?.[0].doseQuantity)).toEqual([
        expect.objectContaining({ value: 1, unit: "g" }), expect.objectContaining({ value: 1, unit: "g" })
      ]);
      expect(nextDueDoses(dosage, query)).toEqual(["2027-01-01T00:00:00+00:00", "2027-01-01T02:00:00+00:00"]);
      expect(JSON.stringify(dosage)).toBe(saved);
    }
  });
});

describe("relative event-offset grammar", () => {
  it.each([
    {
      source: "กินยา 1 เม็ด เช้าเย็นหลังอาหาร 7 วัน",
      when: ["PCM", "PCV"]
    },
    {
      source: "กินยา 1 เม็ด วันละ 2 ครั้ง หลังอาหาร 7 วัน",
      when: ["PC"]
    }
  ])("keeps a Thai seven-day course outside the meal event offset: $source", ({ source, when }) => {
    const parsed = parseSig(source, { locale: "th" });
    const clause = parsed.meta.canonical.clauses[0];

    expect(clause?.rawText).toBe(source);
    expect(clause?.dose).toEqual({ value: 1, unit: "tab" });
    expect(clause?.schedule).toMatchObject({
      frequency: 2,
      period: 1,
      periodUnit: "d",
      duration: 7,
      durationUnit: "d",
      when
    });
    expect(clause?.schedule?.offset).toBeUndefined();
    expect(parsed.fhir.timing?.repeat).toMatchObject({
      frequency: 2,
      period: 1,
      periodUnit: "d",
      boundsDuration: { value: 7, code: "d" },
      when
    });
    expect(parsed.fhir.timing?.repeat?.offset).toBeUndefined();
    expect(parsed.meta.leftoverText).toBeUndefined();

    const strictR5 = toFhirR5Dosages(parsed.fhirNext);
    const restoredR6 = toDosageDetails(strictR5);
    for (const repeat of [
      strictR5[0]?.timing?.repeat,
      restoredR6.step[0]?.component[0]?.timing?.repeat
    ]) {
      expect(repeat).toMatchObject({
        frequency: 2,
        period: 1,
        periodUnit: "d",
        boundsDuration: { value: 7, code: "d" },
        when
      });
      expect(repeat?.offset).toBeUndefined();
    }
    const reopened = fromFhirDosage(parsed.fhir);
    expect(reopened.meta.canonical.clauses[0]?.schedule).toMatchObject({
      frequency: 2,
      duration: 7,
      durationUnit: "d",
      when
    });
    expect(reopened.meta.canonical.clauses[0]?.schedule?.offset).toBeUndefined();

    const english = formatSig(parsed.fhirNext, "long", { locale: "en" });
    const thai = formatSig(parsed.fhirNext, "long", { locale: "th" });
    expect(english).toMatch(/twice daily/iu);
    expect(english).toMatch(/after (?:breakfast.*dinner|meals)/iu);
    expect(english).toMatch(/for 7 days/iu);
    expect(thai).toMatch(/วันละ 2 ครั้ง/u);
    expect(thai).toMatch(/หลังอาหาร/u);
    expect(thai).toMatch(/7 วัน/u);
    if (when.length === 2) {
      expect(nextDueDoses(parsed.fhir, {
        timeZone: "UTC",
        eventClock: { PCM: "08:30", PCV: "19:00" },
        orderedAt: "2024-01-01T06:00:00Z",
        from: "2024-01-01T06:00:00Z",
        limit: 3
      })).toEqual([
        "2024-01-01T08:30:00+00:00",
        "2024-01-01T19:00:00+00:00",
        "2024-01-02T08:30:00+00:00"
      ]);
    }
  });

  it.each([
    ["กินยา 1 เม็ด เช้าและเย็นก่อนอาหาร 3 วัน", 2, ["ACM", "ACV"], 3],
    ["กินยา 1 เม็ด เช้ากลางวันเย็นหลังอาหาร 5 วัน", 3, ["PCM", "PCD", "PCV"], 5],
    ["Take 1 tablet morning and evening after meals for 7 days", 2, ["PCM", "PCV"], 7]
  ] as const)("scopes a shared meal relation over typed dayparts: %s",
    (source, frequency, when, duration) => {
      const parsed = parseSig(source, { locale: /[ก-๙]/u.test(source) ? "th" : "en" });
      expect(parsed.meta.canonical.clauses[0]?.schedule).toMatchObject({
        frequency, period: 1, periodUnit: "d", when, duration, durationUnit: "d"
      });
      expect(parsed.fhir.timing?.repeat?.offset).toBeUndefined();
      expect(parsed.meta.leftoverText).toBeUndefined();
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        const member = course.stages[0].administrations[0], row = projectCanonicalCourse(course).fhir[0];
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(row.timing?.repeat).toMatchObject({ frequency, period: 1, periodUnit: "d", when });
        expect(row.timing?.repeat?.boundsDuration).toMatchObject({ value: duration, code: "d" });
        const options = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
          eventClock: { ACM: "08:00", ACV: "19:00", PCM: "08:30", PCD: "12:30", PCV: "19:00" } };
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: duration, durationUnit: "d" }))
          .toMatchObject({ totalUnits: frequency * duration, unit: "tab" });
        expect(nextDueDoses(input, { ...options, limit: frequency })).toHaveLength(frequency);
        expect(JSON.stringify(input)).toBe(before);
      }
    });

  it("keeps explicit meal and non-meal offsets distinct from course duration", () => {
    const afterMeal = parseSig("กินยา 1 เม็ด หลังอาหาร 30 นาที", { locale: "th" });
    expect(afterMeal.meta.canonical.clauses[0]?.schedule).toMatchObject({
      when: ["PC"], offset: 30
    });
    expect(afterMeal.meta.canonical.clauses[0]?.schedule?.duration).toBeUndefined();

    const beforeMeal = parseSig("กินยา 1 เม็ด ก่อนอาหารครึ่งชั่วโมง", { locale: "th" });
    expect(beforeMeal.meta.canonical.clauses[0]?.schedule).toMatchObject({
      when: ["AC"], offset: 30
    });
    expect(beforeMeal.meta.canonical.clauses[0]?.schedule?.duration).toBeUndefined();

    for (const [source, field] of [
      ["Take after meals at least 1 day", "offsetMin"],
      ["Take after meals at most 1 day", "offsetMax"]
    ] as const) {
      const boundedMealDay = parseSig(source);
      expect(boundedMealDay.meta.canonical.clauses[0]?.schedule).toMatchObject({
        when: ["PC"], [field]: 1440
      });
      expect(boundedMealDay.meta.canonical.clauses[0]?.schedule?.duration).toBeUndefined();
      expect(boundedMealDay.meta.leftoverText).toBeUndefined();
    }

    const nonMealDayOffset = parseSig("Take 1 tablet 2 days before exercise");
    expect(nonMealDayOffset.meta.canonical.clauses[0]?.schedule?.activityTiming?.[0])
      .toMatchObject({ relation: "before", activity: { text: "exercise" }, offset: 2880 });
    expect(nonMealDayOffset.meta.canonical.clauses[0]?.schedule?.duration).toBeUndefined();
    expect(nonMealDayOffset.meta.leftoverText).toBeUndefined();
  });

  it.each([
    "Take 1 tablet daily for an additional 7 days",
    "กินยา 1 เม็ด วันละครั้ง อีก 7 วัน"
  ])("keeps a preposed quantity modifier inside its duration constituent: %s", source => {
    const parsed = parseSig(source, { locale: /[ก-๙]/u.test(source) ? "th" : "en" });
    expect(parsed.meta.canonical.clauses[0]?.schedule).toMatchObject({
      frequency: 1,
      period: 1,
      periodUnit: "d",
      duration: 7,
      durationUnit: "d"
    });
    expect(parsed.fhir.timing?.repeat?.boundsDuration).toMatchObject({ value: 7, code: "d" });
    expect(parsed.meta.leftoverText).toBeUndefined();
  });

  it.each([
    ["Take before meals at least half an hour", "offsetMin", 30],
    ["take before meals at least half hour", "offsetMin", 30],
    ["take before meals at least 0.5 hour", "offsetMin", 30],
    ["take before meals half an hour", "offset", 30],
    ["take before meals half hour", "offset", 30],
    ["take before meals half a day", "offset", 720],
    ["take before meals half day", "offset", 720],
    ["take before meals half a minute", "offset", 0.5],
    ["take before meals half minute", "offset", 0.5]
  ] as const)("parses %s compositionally", (source, field, value) => {
    const parsed = parseSig(source);
    const schedule = parsed.meta.canonical.clauses[0]?.schedule;
    expect(schedule?.[field]).toBe(value);
    expect(schedule?.when).toEqual(["AC"]);
    expect(schedule?.duration).toBeUndefined();
    expect(parsed.meta.leftoverText).toBeUndefined();
  });

  it.each([
    ["take 1 cap 30 min before breakfast", "offset", 30],
    ["take 1 cap half an hour before breakfast", "offset", 30],
    ["take 1 cap at least half an hour before breakfast", "offsetMin", 30]
  ] as const)("parses quantity-first event offsets in %s", (source, field, value) => {
    const parsed = parseSig(source);
    const clause = parsed.meta.canonical.clauses[0];
    const schedule = clause?.schedule;
    expect(clause?.dose).toEqual({ value: 1, unit: "cap" });
    expect(schedule?.[field]).toBe(value);
    expect(schedule?.when).toEqual(["ACM"]);
    expect(schedule?.duration).toBeUndefined();
    expect(parsed.meta.leftoverText).toBeUndefined();
  });

  it("preserves sub-minute exact offsets without writing an invalid FHIR offset", () => {
    const parsed = parseSig("take before meals half a minute");
    expect(parsed.longText).toBe("Take the medication orally 30 seconds before meals.");
    expect(parsed.fhir.timing?.repeat?.offset).toBeUndefined();
    expect(parsed.fhir.timing?.repeat?.extension).toContainEqual({
      url: TIMING_OFFSET_EXACT_EXTENSION_URL,
      valueDecimal: 0.5
    });

    const restored = fromFhirDosage(parsed.fhir);
    expect(restored.meta.canonical.clauses[0]?.schedule?.offset).toBe(0.5);
    expect(formatSig(parsed.fhir, "long", { locale: "en" }))
      .toBe("Take the medication orally 30 seconds before meals.");
  });

  it("preserves fractional minimum offsets losslessly", () => {
    const parsed = parseSig("take before meals at least half a minute");
    expect(parsed.meta.canonical.clauses[0]?.schedule?.offsetMin).toBe(0.5);
    expect(parsed.fhir.timing?.repeat?.extension).toContainEqual({
      url: TIMING_OFFSET_MIN_EXTENSION_URL,
      valueDecimal: 0.5
    });
    expect(fromFhirDosage(parsed.fhir).meta.canonical.clauses[0]?.schedule?.offsetMin).toBe(0.5);
    expect(parsed.longText).toBe("Take the medication orally at least 30 seconds before meals.");
  });

  it("schedules precise sub-minute offsets at second resolution", () => {
    const parsed = parseSig("take before meals half a minute");
    expect(nextDueDoses(parsed.fhir, {
      timeZone: "UTC",
      eventClock: { CM: "08:00", CD: "12:30", CV: "18:30" },
      orderedAt: "2024-01-01T06:00:00Z",
      from: "2024-01-01T07:00:00Z",
      limit: 3
    })).toEqual([
      "2024-01-01T07:59:30+00:00",
      "2024-01-01T12:29:30+00:00",
      "2024-01-01T18:29:30+00:00"
    ]);
  });

  it.each([
    ["Inject 5 units immediately after meals", "en", "immediately after meals"],
    ["กินหลังอาหารทันที", "th", "หลังอาหารทันที"]
  ])("realizes a zero event offset as immediacy, not an invented measurement: %s", (source, locale, expected) => {
    const parsed = parseSig(source, { locale });
    expect(parsed.fhir.timing?.repeat?.offset).toBe(0);
    expect(parsed.fhir.timing?.repeat?.when).toContain("PC");
    const shown = formatSig(parsed.fhir, "long", { locale });
    expect(shown.toLowerCase()).toContain(expected.toLowerCase());
    expect(shown).not.toMatch(/0 (?:seconds|วินาที)/iu);
    expect(fromFhirDosage(parsed.fhir).meta.canonical.clauses[0]?.schedule?.offset).toBe(0);
  });

  it.each([
    "Take 1 tablet twice daily immediately after breakfast and dinner",
    "Take 1 tablet twice daily immediately after breakfast and immediately after dinner"
  ])("shares zero distance across explicitly coordinated meal events, not a stat dose: %s", source => {
    const parsed = parseSig(source);
    expect(parsed.fhir.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    expect(parsed.fhir.timing?.repeat).toMatchObject({
      frequency: 2, period: 1, periodUnit: "d", offset: 0, when: ["PCM", "PCV"]
    });
    expect(parsed.fhir.timing?.repeat?.when).not.toContain("IMD");
    expect(parsed.meta.leftoverText).toBeUndefined();
    const shown = formatSig(parsed.fhir, "long", {locale: "en"});
    expect(shown.toLowerCase()).toContain("immediately after");
    expect(shown).not.toContain("0 seconds");
  });

  it("keeps immediate after-breakfast OR after-dinner as selectable alternatives", () => {
    const parsed = parseSig("Take 1 tablet twice daily immediately after breakfast or dinner");
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items.map(row => row.fhir.timing?.repeat?.when)).toEqual([["PCM"], ["PCV"]]);
    const membership = parsed.items.map(row => getDosageAlternativeChoice(row.fhir));
    expect(membership[0]?.groupId).toBe(membership[1]?.groupId);
    expect(membership[0]?.branchId).not.toBe(membership[1]?.branchId);
    expect(parsed.items.map(row => row.fhir.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([1, 1]);
    expect(parsed.meta.leftoverText).toBeUndefined();
  });

  it.each([
    ["Take 1 tablet once daily immediately after breakfast or dinner",
      ["PCM", "PCV"], [0, 0]],
    ["Take 1 tablet once daily 15 minutes before breakfast or dinner",
      ["ACM", "ACV"], [15, 15]],
    ["Take 1 tablet once daily immediately after breakfast or with dinner",
      ["PCM", "CV"], [0, undefined]],
    ["Take 1 tablet once daily 15 minutes before breakfast or immediately after dinner",
      ["ACM", "PCV"], [15, 0]],
    ["Take 1 tablet once daily before breakfast or after dinner",
      ["ACM", "PCV"], [undefined, undefined]]
  ] as const)("inherits only OMITTED event-local relation and offset: %s",
    (source, when, offsets) => {
      const parsed = parseSig(source);
      expect(parsed.items).toHaveLength(2);
      const rows = parsed.items.map(item => item.fhir);
      expect(rows.map(row => row.timing?.repeat?.when)).toEqual([[when[0]], [when[1]]]);
      expect(rows.map(row => row.timing?.repeat?.offset)).toEqual([...offsets]);
      const alternatives = rows.map(getDosageAlternativeChoice);
      expect(alternatives[0]?.groupId).toBe(alternatives[1]?.groupId);
      expect(alternatives[0]?.branchId).not.toBe(alternatives[1]?.branchId);
      for (const row of rows) {
        expect(row.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
        expect(fromFhirDosage(row).fhir.timing?.repeat?.when).toEqual(row.timing?.repeat?.when);
        expect(fromFhirDosage(row).fhir.timing?.repeat?.offset).toBe(row.timing?.repeat?.offset);
      }
      expect(parsed.meta.leftoverText).toBeUndefined();
    }
  );

  it.each([
    ["กินยา 1 เม็ด ทันทีหลังอาหารเช้าหรือเย็น", ["PCM", "PCV"], [0, 0]],
    ["กินยา 1 เม็ด 15 นาทีก่อนอาหารเช้าหรือเย็น", ["ACM", "ACV"], [15, 15]],
    ["กินยา 1 เม็ด ทันทีหลังอาหารเช้าหรืออาหารเย็น", ["PCM", "PCV"], [0, 0]],
    ["กินยา 1 เม็ด หลังอาหารเช้าหรือเย็น", ["PCM", "PCV"], [undefined, undefined]],
    ["กินยา 1 เม็ด เช้าหรือเย็น", ["MORN", "EVE"], [undefined, undefined]]
  ] as const)("licenses nominal meal-head ellipsis ONLY under a typed meal phrase: %s",
    (source, when, offsets) => {
      const parsed = parseSig(source, { locale: "th" });
      expect(parsed.items).toHaveLength(2);
      expect(parsed.items.map(item => item.fhir.timing?.repeat?.when)).toEqual([[when[0]], [when[1]]]);
      expect(parsed.items.map(item => item.fhir.timing?.repeat?.offset)).toEqual([...offsets]);
      const choices = parsed.items.map(item => getDosageAlternativeChoice(item.fhir));
      expect(choices[0]?.groupId).toBe(choices[1]?.groupId);
      expect(choices[0]?.branchId).not.toBe(choices[1]?.branchId);
      expect(parsed.items.map(item => item.fhir.doseAndRate?.[0]?.doseQuantity?.value))
        .toEqual([1, 1]);
      expect(parsed.meta.leftoverText).toBeUndefined();
      for (const item of parsed.items) {
        expect(fromFhirDosage(item.fhir).fhir.timing?.repeat?.when).toEqual(
          item.fhir.timing?.repeat?.when
        );
      }
    });
  it("keeps bound qualifiers out of body-site parsing", () => {
    for (const source of [
      "take before meals at least 0.5 hour",
      "take before meals at most 0.5 hour"
    ]) {
      const parsed = parseSig(source);
      expect(parsed.fhir.site).toBeUndefined();
      expect(parsed.meta.leftoverText).toBeUndefined();
    }
  });
});


describe("indefinite singular course quantities", () => {
  it.each([["a day", "d"], ["a week", "wk"], ["a month", "mo"]] as const)(
    "binds for %s as an explicit one-unit course", (phrase, unit) => {
      const parsed = parseSig("Take 1 tablet twice daily for " + phrase);
      expect(parsed.items).toHaveLength(1);
      const row = parsed.items[0].fhir;
      expect(row.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row.timing?.repeat).toMatchObject({
        frequency: 2, period: 1, periodUnit: "d",
        boundsDuration: { value: 1, code: unit }
      });
      expect(parsed.meta.leftoverText).toBeUndefined();
      expect(row.asNeeded).not.toBe(true);
      expect(row.asNeededFor).toBeUndefined();
      expect(toFhirR5Dosages(toDosageDetails([row]))[0].timing?.repeat?.boundsDuration)
        .toMatchObject({ value: 1, code: unit });
      expect(fromFhirDosage(row).meta.canonical.clauses[0]?.schedule)
        .toMatchObject({ duration: 1, durationUnit: unit });
    }
  );

  it("keeps a subsequent eye-dose phase when its duration uses an indefinite article", () => {
    const parsed = parseSig("1 drop OD q2h for 7 days then QID for a week");
    const rows = parsed.items.map(item => item.fhir);
    expect(rows).toHaveLength(2);
    expect(rows.map(row => row.site?.text)).toEqual(["right eye", "right eye"]);
    expect(rows[0].timing?.repeat).toMatchObject({ period: 2, periodUnit: "h", boundsDuration: { value: 7, code: "d" } });
    expect(rows[1].timing?.repeat).toMatchObject({ frequency: 4, boundsDuration: { value: 1, code: "wk" } });
    expect(rows.map(row => row.asNeeded)).toEqual([undefined, undefined]);
    expect(parsed.meta.leftoverText).toBeUndefined();
    const strict = toFhirR5Dosages(toDosageDetails(rows));
    expect(strict.map(row => row.timing?.repeat?.boundsDuration?.code)).toEqual(["d", "wk"]);
  });
});

describe("coordinated meal events keep explicit relation scope", () => {
  it.each([
    ["Take 1 tablet twice daily 30 minutes before breakfast and dinner", "en"],
    ["Take 1 tablet before breakfast and dinner 30 minutes twice daily", "en"],
    ["กินยา 1 เม็ด วันละสองครั้ง 30 นาที ก่อนอาหารเช้าและเย็น", "th"],
    ["กินยา 1 เม็ด วันละสองครั้ง ก่อนอาหารเช้าและเย็น 30 นาที", "th"]
  ])("applies the authored offset to both meal events: %s", (source, locale) => {
    const parsed = parsePublicSig(source, { locale });
    const start = "2027-01-01T00:00:00Z";
    const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 2,
      eventClock: { CM: "08:00", CV: "18:30" } };
    for (const dosage of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence).toMatchObject({
        frequency: 2, period: 1, periodUnit: "d", anchors: ["ACM", "ACV"], offset: 30
      });
      expect(nextDueDoses(dosage, query)).toEqual([
        "2027-01-01T07:30:00+00:00", "2027-01-01T18:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ ...query, dosage, durationValue: 2, durationUnit: "d" }).totalUnits).toBe(4);
    }
  });

  it.each([
    ["Take 1 tablet before breakfast and after dinner for 7 days.", ["ACM", "PCV"], ["07:30", "19:00"], 14],
    ["Take 1 tablet after breakfast and before dinner for 7 days.", ["PCM", "ACV"], ["08:30", "18:00"], 14],
    ["รับประทาน 1 เม็ดก่อนอาหารเช้าและหลังอาหารเย็น 7 วัน", ["ACM", "PCV"], ["07:30", "19:00"], 14],
    ["Take 1 tablet before breakfast and dinner for 7 days.", ["ACM", "ACV"], ["07:30", "18:00"], 14],
    ["Take 1 tablet before breakfast, after lunch and dinner for 7 days.", ["ACM", "PCD", "PCV"], ["07:30", "13:00", "19:00"], 21]
  ])("preserves each overt relation and only inherits omitted ones: %s", (source, expectedWhen, times, supply) => {
    const parsed = parseSig(source as string);
    expect(parsed.fhir.timing?.repeat?.when).toEqual(expectedWhen);
    const opts = {
      orderedAt: "2026-11-02T00:00:00+07:00", from: "2026-11-02T00:00:00+07:00", timeZone: "Asia/Bangkok",
      eventClock: { CM: "08:00", CD: "12:30", CV: "18:30" },
      mealOffsets: { ACM: -30, PCM: 30, ACD: -30, PCD: 30, ACV: -30, PCV: 30 }
    };
    for (const dosage of [parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      const actual = nextDueDoses(dosage, { ...opts, limit: 3 })
        .filter(at => at.startsWith("2026-11-02")).map(at => at.slice(11, 16));
      expect(actual).toEqual(times);
      expect(calculateTotalUnits({ dosage, ...opts, durationValue: 7, durationUnit: "d" }).totalUnits).toBe(supply);
    }
  });
});

describe("weekday exclusions are stable at sentence boundaries", () => {
  it.each(["", ".", "!", "?", ";"])("keeps Sunday excluded with terminal %s", end => {
    const parsed = parseSig("Take 1 tablet every day except Sunday" + end);
    for (const dosage of [parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      const dates = nextDueDoses(dosage, { orderedAt: "2026-11-02T00:00:00+07:00",
        from: "2026-11-08T00:00:00+07:00", timeZone: "Asia/Bangkok", limit: 7 }).map(at => at.slice(0, 10));
      expect(dates).not.toContain("2026-11-08");
      expect(dates).not.toContain("2026-11-15");
      expect(dates[0]).toBe("2026-11-09");
    }
  });
});

describe("upper event bound constituent ownership", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const timing = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
    eventClock: { AC: "08:00", PC: "08:30", PCM: "08:30", HS: "22:00", WAKE: "07:00" },
    frequencyDefaults: { byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] },
      byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } } };
  it.each([
    { source: "Take 1 tablet within 30 minutes before meals BID", anchor: "AC", offset: 30, frequency: 2 },
    { source: "Take 1 tablet within 30 minutes after meals BID", anchor: "PC", offset: 30, frequency: 2 },
    { source: "รับประทาน 1 เม็ด ภายใน 30 นาทีหลังอาหาร วันละ 2 ครั้ง", anchor: "PC", offset: 30, frequency: 2 },
    { source: "Take 1 tablet within 1 hour before bedtime daily", anchor: "HS", offset: 60, frequency: 1 },
    { source: "Take 1 tablet daily within 30 minutes after breakfast", anchor: "PCM", offset: 30, frequency: 1 },
    { source: "Take 1 tab. within 30 minutes after meals BID", anchor: "PC", offset: 30, frequency: 2 },
    { source: "Take 1 tablet within 30 minutes before meals BID for 7 days", anchor: "AC", offset: 30, frequency: 2, days: 7 },
    { source: "รับประทาน 1 เม็ด ภายใน 30 นาทีหลังอาหาร วันละ 2 ครั้ง นาน 7 วัน", anchor: "PC", offset: 30, frequency: 2, days: 7 }
  ])("keeps the full upper bound outside site and course nouns: $source", fixture => {
    const parsed = parsePublicSig(fixture.source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const recurrence = members[0].schedule?.recurrence;
      expect.soft(recurrence).toMatchObject({ offsetMax: fixture.offset, anchors: [fixture.anchor], frequency: fixture.frequency });
      expect.soft(recurrence?.offset).toBeUndefined();
      expect.soft(recurrence?.offsetMin).toBeUndefined();
      const row = projectCanonicalCourse(course).fhir[0];
      expect.soft(row.site).toBeUndefined();
      if (fixture.days) {
        expect.soft(recurrence?.courseLength?.value).toBe(fixture.days);
        expect.soft(recurrence?.courseLength?.code ?? recurrence?.courseLength?.unit).toBe("d");
        expect.soft(row.timing?.repeat?.boundsDuration).toMatchObject({ value: fixture.days, code: "d" });
      } else {
        expect.soft(recurrence?.courseLength).toBeUndefined();
        expect.soft(row.timing?.repeat?.boundsDuration).toBeUndefined();
      }
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect.soft(en).toContain("at most ");
      expect.soft(th).toContain("ไม่เกิน ");
      expect.soft(en).not.toContain("at the within");
      expect.soft(th).not.toMatch(/ที่\s*(?:within|ภายใน)/u);
      expect.soft(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(() => nextDueDoses(input, { ...timing, limit: 2 }))
        .toThrow(expect.objectContaining({ code: "timing-required" }));
      expect(() => calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toThrow(expect.objectContaining({ code: "timing-required" }));
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    ["pain", "22253000"], ["fever", "386661006"], ["headache", "25064002"]
  ])("preserves the registered PRN head before a bound: %s", (symptom, code) => {
    const source = "Take 1 tablet PRN for " + symptom + " within 30 minutes after meals";
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const row = projectCanonicalCourse(course).fhir[0];
      expect.soft(row.site).toBeUndefined();
      expect.soft(row.asNeededFor?.[0]).toMatchObject({ text: symptom, coding: [{ code }] });
      expect.soft(course.stages[0].administrations[0].schedule?.recurrence).toMatchObject({ anchors: ["PC"], offsetMax: 30 });
      expect.soft(row.timing?.repeat?.boundsDuration).toBeUndefined();
      expect.soft(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("as needed for " + symptom);
      expect.soft(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).not.toContain("within");
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([["skin", "181469002"], ["affected area", undefined]])(
    "preserves the complete site before a bounded activity: %s", (site, code) => {
      const source = "Apply 1 g to " + site + " within 30 minutes after bathing BID";
      const parsed = parsePublicSig(source);
      for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        const row = projectCanonicalCourse(course).fhir[0];
        expect.soft(row.site?.text).toBe(site);
        expect.soft(row.site?.coding?.[0]?.code).toBe(code);
        expect.soft(course.stages[0].administrations[0].schedule?.recurrence?.activityTiming)
          .toMatchObject([{ relation: "after", offsetMax: 30, activity: { text: "bathing" } }]);
        expect.soft(row.timing?.repeat?.boundsDuration).toBeUndefined();
        expect.soft(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("at most 30 minutes after bathing");
        expect.soft(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).not.toContain("within");
        expect.soft(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 4, unit: "g" });
        expect(JSON.stringify(input)).toBe(before);
      }
    });

  function retainsBoundedCadenceForReview(source: string, event: string) {
    const parsed = parsePublicSig(source);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const row = projectCanonicalCourse(course).fhir[0];
      expect.soft(row.site).toBeUndefined();
      expect.soft(row.timing?.repeat?.boundsDuration).toBeUndefined();
      const administration = course.stages[0].administrations[0];
      expect(administration.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(administration.provisionalSchedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(administration.schedule).toBeUndefined();
      for (const locale of ["en", "th"]) {
        const display = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
        expect(display).toContain(event);
        expect(display.split(event)).toHaveLength(2);
      }
      expect(nextDueDoses(input, { ...timing, limit: 2 })).toEqual([]);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  }

  it("retains an unregistered event-anchor connector without making its bound a course", () => {
    retainsBoundedCadenceForReview("Take 1 tablet within 30 minutes of waking daily", "within 30 minutes of waking");
  });

  it("does not make an uncoded bounded event's cadence independently executable", () => {
    retainsBoundedCadenceForReview("Take 1 tablet within 2 hours of headache onset daily", "within 2 hours of headache onset");
  });
});


describe("opaque bounded-event adjunct boundaries", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  it.each([
    { source: "Take 1 tablet within 30 minutes of waking PRN for pain", opaque: "within 30 minutes of waking", code: "22253000" },
    { source: "Take 1 tablet within 2 hours of headache onset PRN", opaque: "within 2 hours of headache onset", code: undefined },
    { source: "Take 1 tablet within 2 hours of headache onset as needed for migraine", opaque: "within 2 hours of headache onset", code: "37796009" },
    { source: "รับประทาน 1 เม็ด ภายใน 30 นาทีหลังตื่นนอน เมื่อปวด", opaque: "ภายใน 30 นาทีหลังตื่นนอน", code: "22253000" },
    { source: "Take 1 tablet within 30 minutes after meals PRN for pain", opaque: undefined, code: "22253000" },
    { source: "รับประทาน 1 เม็ด ภายใน 30 นาทีหลังอาหาร เมื่อปวด", opaque: undefined, code: "22253000" }
  ])("retains the independent structured PRN after a bounded nominal: $source", fixture => {
    const parsed = parsePublicSig(fixture.source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const row = projectCanonicalCourse(course).fhir[0];
      expect.soft(members[0].asNeeded).toBe(true);
      expect.soft(row.asNeeded).toBe(true);
      if (fixture.code) expect.soft(row.asNeededFor?.[0]?.coding?.[0]?.code).toBe(fixture.code);
      expect.soft(row.site).toBeUndefined();
      expect.soft(row.timing?.repeat?.boundsDuration).toBeUndefined();
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      for (const locale of ["en", "th"]) {
        const preview = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect.soft(preview).toContain(locale === "en" ? "as needed" : "ใช้เมื่อ");
        if (fixture.opaque) expect.soft(preview.toLowerCase()).toContain(fixture.opaque);
      }
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  const boundedCadenceQuery = {
    from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
    frequencyDefaults: { byFrequency: { "freq:2/d": ["08:00", "20:00"] } }
  };
  it.each([
    { source: "Apply 1 g to left knee BID within 30 minutes of waking", unit: "g", site: "82169009",
      phrase: "within 30 minutes of waking" },
    { source: "Take 1 tablet orally BID within 30 minutes of waking", unit: "tab", route: RouteCode["Oral route"],
      phrase: "within 30 minutes of waking" },
    { source: "ทายา 1 กรัม ที่เข่าซ้าย วันละ 2 ครั้ง ภายใน 30 นาทีหลังตื่นนอน", unit: "g", site: "82169009",
      phrase: "ภายใน 30 นาทีหลังตื่นนอน" },
    { source: "Take 1 tablet orally BID within 2 hours of headache onset", unit: "tab", route: RouteCode["Oral route"],
      phrase: "within 2 hours of headache onset" }
  ])("keeps post-cadence unresolved timing with its measured dose: $source", ({ source, unit, site, route, phrase }) => {
    const parsed = parsePublicSig(source);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const dosage of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const course = importCanonicalCourse(dosage);
      const administrations = course.stages.flatMap(stage => stage.administrations);
      expect(administrations).toHaveLength(1);
      const row = projectCanonicalCourse(course).fhir[0];
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit });
      if (site) expect(row.site?.coding?.[0]?.code).toBe(site);
      if (route) expect(row.route?.coding?.[0]?.code).toBe(route);
      expect(row.timing?.repeat?.boundsDuration).toBeUndefined();
      const preview = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      expect(preview).toContain("twice daily");
      expect(preview).toContain(phrase);
      expect(nextDueDoses(dosage, boundedCadenceQuery)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage, ...boundedCadenceQuery, durationValue: 2, durationUnit: "d" }))
        .toThrow(expect.objectContaining({ code: "timing-required" }));
    }
  });
  it("keeps a separate explicit dose due after unresolved post-cadence timing", () => {
    const parsed = parsePublicSig("Apply 1 g to left knee BID within 30 minutes of waking. Take 2 tablets at 20:00 daily.");
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const dosage of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const administrations = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(administrations.map(member => member.amounts?.[0]?.quantity.value)).toEqual([1, 2]);
      expect(nextDueDoses(dosage, { ...boundedCadenceQuery, limit: 2 }))
        .toEqual(["2027-01-01T20:00:00+00:00", "2027-01-02T20:00:00+00:00"]);
      expect(() => calculateTotalUnits({ dosage, ...boundedCadenceQuery, durationValue: 2, durationUnit: "d" }))
        .toThrow(expect.objectContaining({ code: "timing-required" }));
    }
  });

  it.each([
    [1, 2, 3, 4].map(g => `Apply ${g} g to left knee BID within 30 minutes of waking.`).join(" "),
    [1, 2, 3, 4].map(g => `ทายา ${g} กรัม ที่เข่าซ้าย วันละ 2 ครั้ง ภายใน 30 นาทีหลังตื่นนอน.`).join(" ")
  ])("keeps each independently written post-cadence unresolved timing with its own Amount: %s", source => {
    const parsed = parsePublicSig(source);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const dosage of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const administrations = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(administrations.map(member => member.amounts?.[0]?.quantity.value)).toEqual([1, 2, 3, 4]);
      expect(nextDueDoses(dosage, boundedCadenceQuery)).toEqual([]);
    }
  });

  it("keeps a following typed administration site outside the opaque nominal", () => {
    const source = "Apply 1 g within 30 minutes of waking to left knee BID", parsed = parsePublicSig(source);
    const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
      frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
    const r6 = fresh(parsed.fhirNext);
    for (const input of [fresh(parsed.meta.canonical.course!), fresh(parsed.fhir), r6, fresh(toFhirR5Dosages(r6))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const row = projectCanonicalCourse(course).fhir[0], member = course.stages[0].administrations[0];
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "g" });
      expect(member.provisionalSchedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(member.schedule).toBeUndefined();
      expect.soft(row.site).toMatchObject({ text: "left knee", coding: [{ code: "82169009" }] });
      expect.soft(row.timing?.repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect.soft(row.timing?.repeat?.boundsDuration).toBeUndefined();
      expect.soft(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase()).toContain("within 30 minutes of waking");
      expect.soft(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("เข่าซ้าย");
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    // A bare BID is executable with configured rounds; those rounds
    // cannot substitute for the authored but unresolved waking constraint.
    const unqualified = parsePublicSig("Apply 1 g to left knee BID").meta.canonical.course!;
    expect(nextDueDoses(unqualified, query)).toEqual([
      "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
      "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ dosage: unqualified, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 4, unit: "g" });
  });

  it.each([
    "Take 1 tablet within 2 hours of headache onset max 2 tablets per day",
    "Take 1 tablet within 2 hours of headache onset, max 2 tablets per day"
  ])("retains the complete independently authored maximum: %s", source => {
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const row = projectCanonicalCourse(course).fhir[0];
      expect.soft(row.maxDosePerPeriod).toMatchObject([{
        numerator: { value: 2, unit: "tab" }, denominator: { value: 1, code: "d" }
      }]);
      expect.soft(course.stages[0].administrations[0].limits).toBeDefined();
      expect.soft(row.timing?.repeat?.boundsDuration).toBeUndefined();
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      expect.soft(en).toContain("within 2 hours of headache onset");
      expect.soft(en).not.toContain("; day");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("ranged bounded-event constituent retention", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const timing = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
    eventClock: { AC: "08:00", PC: "08:30" },
    frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
  it.each([
    ["Take 1 tablet within 30-60 minutes before meals BID", "within 30-60 minutes before meals", "tab", undefined],
    ["Take 1 tablet BID within 30-60 minutes before meals for 5 days", "within 30-60 minutes before meals", "tab", 5],
    ["Apply 1 g within 30-60 minutes after bathing BID", "within 30-60 minutes after bathing", "g", undefined],
    ["รับประทาน 1 เม็ด ภายใน 30-60 นาทีก่อนอาหาร วันละ 2 ครั้ง", "ภายใน 30-60 นาทีก่อนอาหาร", "tab", undefined]
  ])("retains the complete measured Event as review-only without substituting a clock: %s",
    (source, phrase, unit, days) => {
      const parsed = parsePublicSig(source);
      expect(parsed.meta.leftoverText).toBeFalsy();
      for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
        const course = importCanonicalCourse(input);
        const administrations = course.stages.flatMap(stage => stage.administrations);
        expect(administrations).toHaveLength(1);
        const [administration] = administrations;
        expect(administration.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit });
        expect(administration.schedule).toBeUndefined();
        expect(administration.provisionalSchedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
        expect(administration.provisionalSchedule?.recurrence?.courseLength?.value).toBe(days);
        const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
        expect(text.split(phrase)).toHaveLength(2);
        expect(nextDueDoses(input, { ...timing, limit: 2 })).toEqual([]);
      }
    });

  it.each(["; then take", ". Take"])(
    "does not turn the first authored window into a bare anchor across %s", link => {
      const phrase = "within 30-60 minutes before meals";
      const source = "Take 1 tablet " + phrase + " BID" + link + " 2 tablets at 20:00 daily.";
      const parsed = parsePublicSig(source);
      expect(parsed.meta.leftoverText).toBeFalsy();
      for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
        const administrations = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(administrations).toHaveLength(2);
        const [window, evening] = administrations;
        expect(window.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(window.provisionalSchedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
        expect(window.schedule).toBeUndefined();
        expect(evening.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "tab" });
        expect(evening.schedule?.recurrence?.clocks?.map(clock => clock.slice(0, 5))).toEqual(["20:00"]);
        const output = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
        expect(output.split(phrase)).toHaveLength(2);
        const due = nextDueDoses(input, { ...timing, limit: 4 });
        expect(due.every(time => time.includes("T20:00:00"))).toBe(true);
      }
    });

  it("keeps PRN and the maximum beside one retained ranged event", () => {
    const source = "Take 1 tablet within 30 to 60 minutes before meals BID as needed for pain max 2 tablets per day";
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const row = projectCanonicalCourse(course).fhir[0], member = course.stages[0].administrations[0];
      expect(member.asNeeded).toBe(true);
      expect(row.asNeededFor?.[0]?.coding?.[0]?.code).toBe("22253000");
      expect(row.maxDosePerPeriod).toMatchObject([{
        numerator: { value: 2, unit: "tab" }, denominator: { value: 1, code: "d" }
      }]);
      expect(row.site).toBeUndefined();
      expect(member.schedule?.recurrence?.offset).toBeUndefined();
      expect(member.schedule?.recurrence?.anchors).toBeUndefined();
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      expect(en).toContain("as needed for pain");
      expect(en.split("within 30 to 60 minutes before meals")).toHaveLength(2);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([
    { source: "Take 1 tablet within 30-60 minutes before meals BID", phrase: "within 30-60 minutes before meals", unit: "tab" },
    { source: "Take 1 tablet within 30 to 60 minutes before meals BID", phrase: "within 30 to 60 minutes before meals", unit: "tab" },
    { source: "Take 1 tablet within 1-2 hours after meals BID", phrase: "within 1-2 hours after meals", unit: "tab" },
    { source: "รับประทาน 1 เม็ด ภายใน 30-60 นาทีก่อนอาหาร วันละ 2 ครั้ง", phrase: "ภายใน 30-60 นาทีก่อนอาหาร", unit: "tab" },
    { source: "Apply 1 g within 30-60 minutes after bathing BID", phrase: "within 30-60 minutes after bathing", unit: "g" },
    { source: "Take 1 tablet within 30 minutes to 1 hour before meals BID", phrase: "within 30 minutes to 1 hour before meals", unit: "tab" },
    { source: "Take 1 tablet before meals within 30-60 minutes BID", phrase: "before meals within 30-60 minutes", unit: "tab" },
    { source: "Take 1 tablet within 30-60 minutes of waking BID for 7 days", phrase: "within 30-60 minutes of waking", unit: "tab", days: 7 },
    { source: "Take 1 tablet 30-60 minutes before meals BID", phrase: "30-60 minutes before meals", unit: "tab" },
    { source: "Take 1 tablet 15 to 30 minutes before breakfast BID", phrase: "15 to 30 minutes before breakfast", unit: "tab" },
    { source: "Take 1 tablet 1-2 hours after meals BID", phrase: "1-2 hours after meals", unit: "tab" },
    { source: "รับประทาน 1 เม็ด 30-60 นาที ก่อนอาหาร วันละ 2 ครั้ง", phrase: "30-60 นาที ก่อนอาหาร", unit: "tab" },
    { source: "Take 1 tablet BID within 30-60 minutes before meals for 5 days", phrase: "within 30-60 minutes before meals", unit: "tab", days: 5 },
    { source: "Take 1 tablet BID 30-60 minutes before meals for 5 days", phrase: "30-60 minutes before meals", unit: "tab", days: 5 },
    { source: "Take 1 tablet after meals within 30-60 minutes BID", phrase: "after meals within 30-60 minutes", unit: "tab" },
    { source: "Take 1 tablet within 1-2 hours after taking BID", phrase: "within 1-2 hours after taking", unit: "tab" },
    { source: "Take 1 tablet within 1-2 hours before taking BID", phrase: "within 1-2 hours before taking", unit: "tab" }
  ])("keeps an ambiguous bound uncoded without inventing anatomy or an exact offset: $source", fixture => {
    const parsed = parsePublicSig(fixture.source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const row = projectCanonicalCourse(course).fhir[0];
      expect.soft(members[0].schedule).toBeUndefined();
      const recurrence = members[0].provisionalSchedule?.recurrence;
      expect.soft(row.site).toBeUndefined();
      expect.soft(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: fixture.unit });
      expect.soft(recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect.soft(recurrence?.offset).toBeUndefined();
      expect.soft(recurrence?.offsetMin).toBeUndefined();
      expect.soft(recurrence?.offsetMax).toBeUndefined();
      expect.soft(recurrence?.anchors ?? []).toEqual([]);
      expect.soft(recurrence?.activityTiming).toBeUndefined();
      if (fixture.days) {
        expect.soft(recurrence?.courseLength?.value).toBe(fixture.days);
        expect.soft(recurrence?.courseLength?.code ?? recurrence?.courseLength?.unit).toBe("d");
        expect.soft(row.timing?.repeat?.boundsDuration).toMatchObject({ value: fixture.days, code: "d" });
      } else {
        expect.soft(recurrence?.courseLength).toBeUndefined();
        expect.soft(row.timing?.repeat?.boundsDuration).toBeUndefined();
      }
      for (const locale of ["en", "th"]) {
        const preview = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
        expect.soft(preview).toContain(fixture.phrase);
        expect.soft(preview.split(fixture.phrase)).toHaveLength(2);
      }
      // The authored window qualifies this dose. A BID default must not
      // silently turn the same instruction into fixed-clock administrations.
      expect.soft(nextDueDoses(input, { ...timing, limit: 2 })).toEqual([]);
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});


describe("independent dose and event ranges", () => {
  it("keeps the authored dose range and finite course beside an opaque event range", () => {
    const source = "Take 1-2 tablets 30-60 minutes before meals BID for 5 days";
    const parsed = parsePublicSig(source), original = JSON.stringify(parsed);
    const r6 = structuredClone(parsed.fhirNext);
    for (const input of [structuredClone(parsed.meta.canonical.course!), structuredClone(parsed.fhir), r6,
      structuredClone(toFhirR5Dosages(r6))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const row = projectCanonicalCourse(course).fhir[0], member = course.stages[0].administrations[0];
      expect(member.schedule).toBeUndefined();
      const recurrence = member.provisionalSchedule?.recurrence;
      expect(row.doseAndRate?.[0]?.doseQuantity).toBeUndefined();
      expect(row.doseAndRate?.[0]?.doseRange).toMatchObject({
        low: { value: 1, unit: "tab" }, high: { value: 2, unit: "tab" }
      });
      expect(recurrence?.courseLength?.value).toBe(5);
      expect(recurrence?.courseLength?.code ?? recurrence?.courseLength?.unit).toBe("d");
      expect(recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(recurrence?.anchors ?? []).toEqual([]);
      expect(recurrence?.offset).toBeUndefined();
      expect(recurrence?.offsetMin).toBeUndefined();
      expect(recurrence?.offsetMax).toBeUndefined();
      const query = {
        orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
        frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } }
      };
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
      for (const locale of ["en", "th"]) {
        const preview = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
        expect(preview.split("30-60 minutes before meals")).toHaveLength(2);
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});

describe("ranged event source without an independent cadence", () => {
  it.each([
    ["Take 1 tablet 30-60 minutes before meals", "30-60 minutes before meals"],
    ["Take 1 tablet 1-2 hours after meals", "1-2 hours after meals"],
    ["Take 1 tablet 15 to 30 minutes before breakfast", "15 to 30 minutes before breakfast"],
    ["Take 1 tablet between 30 and 60 minutes before breakfast", "between 30 and 60 minutes before breakfast"],
    ["รับประทาน 1 เม็ด 30-60 นาที ก่อนอาหาร", "30-60 นาที ก่อนอาหาร"],
    ["กิน 1 เม็ด ระหว่าง 30 ถึง 60 นาที ก่อนอาหารเช้า", "ระหว่าง 30 ถึง 60 นาที ก่อนอาหารเช้า"],
    ["กิน 1 เม็ด ระหว่าง 30 และ 60 นาที ก่อนอาหารเช้า", "ระหว่าง 30 และ 60 นาที ก่อนอาหารเช้า"],
    ["Take 1 tablet after meals within 30-60 minutes", "after meals within 30-60 minutes"],
    ["Take 1 tablet within 1-2 hours after taking", "within 1-2 hours after taking"],
    ["Take 1 tablet within 1-2 hours before taking", "within 1-2 hours before taking"]
  ])("retains one complete non-executable offset phrase without inventing dose or course: %s", (source, phrase) => {
    const parsed = parsePublicSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const row = projectCanonicalCourse(course).fhir[0], recurrence = course.stages[0].administrations[0].schedule?.recurrence;
      expect.soft(row.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect.soft(row.doseAndRate?.[0]?.doseRange).toBeUndefined();
      expect.soft(row.site).toBeUndefined();
      expect.soft(row.timing?.repeat?.boundsDuration).toBeUndefined();
      expect.soft(recurrence?.offset).toBeUndefined();
      expect.soft(recurrence?.offsetMin).toBeUndefined();
      expect.soft(recurrence?.offsetMax).toBeUndefined();
      expect.soft(recurrence?.anchors).toBeUndefined();
      for (const locale of ["en", "th"]) {
        const preview = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
        expect.soft(preview).toContain(phrase);
        expect.soft(preview.split(phrase)).toHaveLength(2);
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});

describe("typed adjuncts after opaque event sources", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  it.each([
    { source: "หยอด 1 หยด ภายใน 30 นาทีหลังตื่นนอน ตาขวา", opaque: "ภายใน 30 นาทีหลังตื่นนอน", unit: "drop", site: "right eye", route: RouteCode["Ophthalmic route"] },
    { source: "Apply 1 drop within 30 minutes of waking right eye", opaque: "within 30 minutes of waking", unit: "drop", site: "right eye", route: RouteCode["Ophthalmic route"] },
    { source: "Apply 1 drop within 30 minutes of waking in left eye", opaque: "within 30 minutes of waking", unit: "drop", site: "left eye", route: RouteCode["Ophthalmic route"] },
    { source: "Take 1 tablet within 30 minutes of waking by mouth", opaque: "within 30 minutes of waking", unit: "tab", route: RouteCode["Oral route"] },
    { source: "Take 1 tablet within 30 minutes of waking with water", opaque: "within 30 minutes of waking", unit: "tab", route: RouteCode["Oral route"], advice: "Take with water", thai: "น้ำ" },
    { source: "Take 1 tablet within 30 minutes of waking without food", opaque: "within 30 minutes of waking", unit: "tab", route: RouteCode["Oral route"], advice: "Take without food", thai: "โดยไม่มี อาหาร" }
  ])("retains the following selected site, route or accompaniment: $source", fixture => {
    const parsed = parsePublicSig(fixture.source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const row = projectCanonicalCourse(course).fhir[0], member = course.stages[0].administrations[0];
      expect.soft(row.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: fixture.unit });
      expect.soft(row.route?.coding?.[0]?.code).toBe(fixture.route);
      if (fixture.site) expect.soft(row.site).toMatchObject({
        text: fixture.site, coding: [{ code: fixture.site === "right eye" ? "1290032005" : "1290031003" }]
      });
      else expect.soft(row.site).toBeUndefined();
      expect.soft(row.timing?.repeat?.boundsDuration).toBeUndefined();
      expect.soft(member.schedule?.recurrence?.offsetMax).toBeUndefined();
      const opaque = row.additionalInstruction?.filter(instruction => instruction.text?.toLowerCase().startsWith(fixture.opaque));
      expect.soft(opaque?.map(instruction => instruction.text?.toLowerCase())).toEqual([fixture.opaque]);
      if (fixture.advice) expect.soft(row.additionalInstruction).toContainEqual(expect.objectContaining({ text: fixture.advice }));
      for (const locale of ["en", "th"]) {
        const preview = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
        expect.soft(preview).toContain(fixture.opaque);
        expect.soft(preview.split(fixture.opaque)).toHaveLength(2);
        if (locale === "th" && fixture.thai) expect.soft(preview).toContain(fixture.thai);
      }
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});

describe("registered and unknown Activity range boundaries", () => {
  const cases: Array<{ source: string; phrase: string; fragments?: string[]; options?: ParseOptions }> = [
    { source: "Take 1 tablet within 1-2 hours before care review BID",
      phrase: "within 1-2 hours before care review", options: { instructionConceptMap: {
        "care review": { code: "care-review", display: "care review", role: AdviceArgumentRole.Activity,
          coding: { system: "https://example.test/activity", code: "review" } }
      } } },
    { source: "Take 1 tablet within 1-2 hours before unlisted care BID",
      phrase: "within 1-2 hours before unlisted care", fragments: ["within 1-2 hours", "before unlisted care"] }
  ];
  it.each(cases)("preserves the complete authored range without inventing an executable Activity: $source", fixture => {
    const parsed = parsePublicSig(fixture.source, fixture.options), original = JSON.stringify(parsed);
    const timing = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
      frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
    const r6 = structuredClone(parsed.fhirNext);
    for (const input of [structuredClone(parsed.meta.canonical.course!), structuredClone(parsed.fhir), r6,
      structuredClone(toFhirR5Dosages(r6))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages.flatMap(stage => stage.administrations)).toHaveLength(1);
      const member = course.stages[0].administrations[0], row = projectCanonicalCourse(course).fhir[0];
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row.site).toBeUndefined();
      expect(member.schedule).toBeUndefined();
      const recurrence = member.provisionalSchedule?.recurrence;
      expect(recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(recurrence?.activityTiming).toBeUndefined();
      expect(recurrence?.anchors ?? []).toEqual([]);
      expect(recurrence?.offset).toBeUndefined();
      expect(recurrence?.offsetMin).toBeUndefined();
      expect(recurrence?.offsetMax).toBeUndefined();
      expect(row.timing?.repeat?.boundsDuration).toBeUndefined();
      for (const locale of ["en", "th"]) {
        const preview = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
        for (const fragment of fixture.fragments ?? [fixture.phrase])
          expect(preview.split(fragment)).toHaveLength(2);
      }
      expect(nextDueDoses(input, { ...timing, limit: 4 })).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});

describe("complete qualified MealState timing ownership", () => {
  const options: ParseOptions = { instructionConceptMap: {
    "clinic meal": { code: "clinic-meal", display: "clinic meal", role: AdviceArgumentRole.MealState,
      i18n: { th: "อาหารของคลินิก" } },
    "a clinic meal": { code: "clinic-meal", display: "clinic meal", role: AdviceArgumentRole.MealState,
      i18n: { th: "อาหารของคลินิก" } }
  } };
  const timing = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
    frequencyDefaults: { byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] },
      byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } } };
  const fixtures = [false, true].flatMap(timed => [
    { source: "Swallow 1 tablet before the clinic meal with water" + (timed ? " daily" : ""),
      options, meal: "clinic meal", thMeal: "อาหารของคลินิก", frequency: timed ? 1 : undefined },
    { source: "Swallow 1 tablet after a clinic meal with water" + (timed ? " BID" : ""),
      options, meal: "clinic meal", thMeal: "อาหารของคลินิก", frequency: timed ? 2 : undefined },
    { source: "Swallow 1 tablet after a light meal with water" + (timed ? " BID" : ""),
      meal: "light meal", thMeal: "light meal", frequency: timed ? 2 : undefined },
    { source: "Swallow 1 tablet before a light meal with water" + (timed ? " daily" : ""),
      meal: "light meal", thMeal: "light meal", frequency: timed ? 1 : undefined }
  ]);
  it.each(fixtures)("keeps the selected meal and water once without a generic meal anchor: $source", fixture => {
    const parsed = parsePublicSig(fixture.source, fixture.options), original = JSON.stringify(parsed);
    const savedOptions = JSON.stringify(fixture.options);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages.flatMap(stage => stage.administrations)).toHaveLength(1);
      const member = course.stages[0].administrations[0], row = projectCanonicalCourse(course).fhir[0];
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence?.anchors).toBeUndefined();
      expect(member.schedule?.recurrence?.frequency).toBe(fixture.frequency);
      expect(row.timing?.repeat?.boundsDuration).toBeUndefined();
      for (const locale of ["en", "th"]) {
        const preview = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
        expect(preview.split(locale === "en" ? fixture.meal : fixture.thMeal)).toHaveLength(2);
        expect(preview.split(locale === "en" ? "water" : "น้ำ")).toHaveLength(2);
        expect(preview).not.toContain("with meals");
        if (locale === "en") expect(preview).not.toMatch(/\. take /u);
      }
      if (fixture.frequency) {
        expect(nextDueDoses(input, { ...timing, limit: fixture.frequency * 2 })).toHaveLength(fixture.frequency * 2);
        expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: fixture.frequency * 2, unit: "tab" });
      }
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(original);
    expect(JSON.stringify(fixture.options)).toBe(savedOptions);
  });

  it.each([
    { phrase: "30 minutes before a light meal", frequency: 1, cadence: "daily" },
    { phrase: "30 minutes after a light meal", frequency: 2, cadence: "BID" },
    { phrase: "30 minutes before the clinic meal", frequency: 1, cadence: "daily", options },
    { phrase: "within 1-2 hours after a light meal", frequency: 2, cadence: "BID", reviewOnly: true }
  ])("retains a qualified meal offset without turning it into treatment duration: $phrase", fixture => {
    const source = "Take 1 tablet " + fixture.phrase + " with water " + fixture.cadence;
    const parsed = parsePublicSig(source, fixture.options), original = JSON.stringify(parsed);
    const r6 = structuredClone(parsed.fhirNext);
    const forms = [parsed.meta.canonical.course!, structuredClone(parsed.fhir), r6];
    if (fixture.reviewOnly) forms.push(structuredClone(toFhirR5Dosages(r6)));
    for (const input of forms) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages.flatMap(stage => stage.administrations)).toHaveLength(1);
      const member = course.stages[0].administrations[0], row = projectCanonicalCourse(course).fhir[0];
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row.timing?.repeat?.boundsDuration).toBeUndefined();
      const recurrence = fixture.reviewOnly ? member.provisionalSchedule?.recurrence : member.schedule?.recurrence;
      expect(recurrence).toMatchObject({ frequency: fixture.frequency, period: 1, periodUnit: "d" });
      if (fixture.reviewOnly) {
        expect(member.schedule).toBeUndefined();
        expect(recurrence?.anchors ?? []).toEqual([]);
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/with water/iu);
      } else expect(recurrence?.anchors).toBeUndefined();
      expect(recurrence?.offset).toBeUndefined();
      expect(recurrence?.offsetMin).toBeUndefined();
      expect(recurrence?.offsetMax).toBeUndefined();
      for (const locale of ["en", "th"]) {
        const preview = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
        expect(preview).toContain(fixture.phrase);
        expect(preview.split(fixture.phrase)).toHaveLength(2);
        expect(preview).not.toContain("with meals");
      }
      const due = nextDueDoses(input, { ...timing, limit: fixture.frequency * 2 });
      const supply = () => calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: FhirPeriodUnit.Day });
      if (fixture.reviewOnly) {
        expect(due).toEqual([]);
        expect(supply).toThrowError(expect.objectContaining({ code: "timing-required" }));
      } else {
        expect(due).toHaveLength(fixture.frequency * 2);
        expect(supply()).toMatchObject({ totalUnits: fixture.frequency * 2, unit: "tab" });
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each(["with a meal", "before a meal", "after a meal"])(
    "keeps unqualified generic meals at their existing event owner: %s", adjunct => {
      const parsed = parsePublicSig("Take 1 tablet daily " + adjunct);
      const expected = adjunct.startsWith("before") ? "AC" : adjunct.startsWith("after") ? "PC" : "C";
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence?.anchors)
          .toEqual([expected]);
      }
    });

  it("keeps the ordinary complete event's exact offset executable", () => {
    const parsed = parsePublicSig("Take 1 tablet 30 minutes before breakfast with water daily");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, anchors: ["ACM"], offset: 30 });
      expect(nextDueDoses(input, { ...timing, eventClock: { ACM: "08:00" }, limit: 2 }))
        .toEqual(["2027-01-01T07:30:00+00:00", "2027-01-02T07:30:00+00:00"]);
    }
  });
});

describe("quantified Activity ownership against dose and course fallbacks", () => {
  const options: ParseOptions = { instructionConceptMap: {
    "care review": { code: "care-review", display: "care review", role: AdviceArgumentRole.Activity,
      coding: { system: "https://example.test/activity", code: "review" } }
  } };
  const timing = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
    frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] },
      byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
  it.each([
    ["รับประทาน 1 เม็ด 30 นาทีก่อนตรวจพิเศษ", "before"],
    ["รับประทาน 1 เม็ด 30 นาที หลังตรวจพิเศษ", "after"]
  ])("selects one offset for a complete configured Activity over adjacent tokens %s", (source, relation) => {
    const parsed = parsePublicSig(source, { instructionConceptMap: {
      "care review": { ...options.instructionConceptMap!["care review"], localeAliases: { th: ["ตรวจพิเศษ"] } }
    } });
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(member.courseLength).toBeUndefined();
      expect(member.schedule?.recurrence?.activityTiming).toMatchObject([{
        relation, offset: 30, activity: { coding: { code: "review" } }
      }]);
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toContain("30 minutes " + relation + " care review");
      expect(text.split("care review")).toHaveLength(2);
    }
  });

  it.each([
    { source: "Take 1 tablet 30-60 minutes before unlisted care BID", quantity: "30-60", activity: "unlisted care" },
    { source: "Take 1 tablet 1-2 hours after clinic check BID", quantity: "1-2", activity: "clinic check" },
    { source: "Take 1 tablet 30 to 60 minutes before unlisted care BID", quantity: "30 to 60", activity: "unlisted care" },
    { source: "รับประทาน 1 เม็ด 1-2 ชั่วโมง ก่อนตรวจพิเศษ วันละ 2 ครั้ง", quantity: "1-2", activity: "ตรวจพิเศษ" },
    { source: "Take 1 tablet within 1-2 hours before unlisted care BID", quantity: "1-2", activity: "unlisted care" }
  ])("does not make an unknown Activity's time range into a medication dose: $source", fixture => {
    const parsed = parsePublicSig(fixture.source), savedParsed = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages.flatMap(stage => stage.administrations)).toHaveLength(1);
      const member = course.stages[0].administrations[0], row = projectCanonicalCourse(course).fhir[0];
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row.doseAndRate?.[0].doseRange).toBeUndefined();
      expect(row.timing?.repeat?.boundsDuration).toBeUndefined();
      expect(member.courseLength).toBeUndefined();
      expect(member.schedule).toBeUndefined();
      const recurrence = member.provisionalSchedule?.recurrence;
      expect(recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(recurrence?.activityTiming).toBeUndefined();
      expect(recurrence?.anchors ?? []).toEqual([]);
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
        expect(text.split(fixture.quantity)).toHaveLength(2);
        expect(text).toContain(fixture.activity);
      }
      expect(nextDueDoses(input, { ...timing, limit: 4 })).toEqual([]);
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(savedParsed);
  });

  it.each([
    { source: "Take 1 tablet 30 minutes before dialysis BID", relation: "before", offset: 30, activity: "dialysis", en: "30 minutes before dialysis", th: "ก่อนการฟอกไต 30 นาที" },
    { source: "Take 1 tablet 1 hour after dialysis BID", relation: "after", offset: 60, activity: "dialysis", en: "1 hour after dialysis", th: "หลังการฟอกไต 1 ชั่วโมง" },
    { source: "Take 1 tablet 30 minutes before showering BID", relation: "before", offset: 30, activity: "showering", en: "30 minutes before showering", th: "ก่อนการอาบน้ำ 30 นาที" },
    { source: "Take 1 tablet 30 minutes before driving BID", relation: "before", offset: 30, activity: "driving", en: "30 minutes before driving", th: "ก่อนการขับรถ 30 นาที" },
    { source: "Take 1 tablet 1 hour before care review BID", relation: "before", offset: 60, activity: "care review", en: "1 hour before care review", th: "care review 1 ชั่วโมง", options },
    { source: "รับประทาน 1 เม็ด 30 นาที ก่อนฟอกไต วันละ 2 ครั้ง", relation: "before", offset: 30, activity: "dialysis", en: "30 minutes before dialysis", th: "ก่อนการฟอกไต 30 นาที" },
    { source: "รับประทาน 1 เม็ด 1 ชั่วโมง หลังฟอกไต วันละ 2 ครั้ง", relation: "after", offset: 60, activity: "dialysis", en: "1 hour after dialysis", th: "หลังการฟอกไต 1 ชั่วโมง" }
  ])("retains a registered Activity offset without inventing a short treatment course: $source", fixture => {
    const parsed = parsePublicSig(fixture.source, fixture.options), savedParsed = JSON.stringify(parsed);
    const savedOptions = JSON.stringify(fixture.options);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages.flatMap(stage => stage.administrations)).toHaveLength(1);
      const member = course.stages[0].administrations[0], row = projectCanonicalCourse(course).fhir[0];
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row.timing?.repeat?.boundsDuration).toBeUndefined();
      expect(member.courseLength).toBeUndefined();
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.activityTiming).toMatchObject([{
        relation: fixture.relation, offset: fixture.offset, activity: { text: fixture.activity }
      }]);
      expect(member.schedule?.recurrence?.anchors).toBeUndefined();
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
        expect(text.split(fixture[locale])).toHaveLength(2);
      }
      expect(nextDueDoses(input, { ...timing, limit: 4 })).toEqual([]);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 4, unit: "tab", quantityKind: "maximum" });
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(savedParsed);
    expect(JSON.stringify(fixture.options)).toBe(savedOptions);
  });

  it.each(["dialysis", "unlisted care"])("keeps an explicit course lead beside an Activity: %s", activity => {
    const source = "Take 1 tablet BID for 7 days before " + activity;
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), row = projectCanonicalCourse(course).fhir[0];
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row.timing?.repeat?.boundsDuration).toMatchObject({ value: 7, code: "d" });
      const writtenActivity = course.stages[0].administrations[0].schedule?.recurrence?.activityTiming;
      if (activity === "dialysis") {
        expect(writtenActivity).toMatchObject([{ relation: "before", activity: { text: "dialysis" } }]);
        // The written duration and BID do not date dialysis. Neither a
        // course relative to it nor a local instruction can authorize
        // generating the clinic's generic BID times without its anchor.
        expect(nextDueDoses(input, { ...timing, limit: 4 })).toEqual([]);
      } else {
        expect(nextDueDoses(input, { ...timing, limit: 4 })).toHaveLength(4);
      }
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 4, unit: "tab" });
      expect(course.instruction).toBe(source);
    }
  });

  it("retains a genuine dose range and its independently authored course", () => {
    const parsed = parsePublicSig("Take 1-2 tablets BID for 7 days");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.doseAndRate?.[0].doseRange).toMatchObject({
        low: { value: 1, unit: "tab" }, high: { value: 2, unit: "tab" }
      });
      expect(row.timing?.repeat?.boundsDuration).toMatchObject({ value: 7, code: "d" });
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 8, unit: "tab" });
    }
  });
});


describe("qualified meal and bounded offset constituent boundaries", () => {
  const timing = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
    frequencyDefaults: { byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] },
      byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } } };
  const options: ParseOptions = { instructionConceptMap: {
    "clinic meal": { code: "clinic-meal", display: "clinic meal", role: AdviceArgumentRole.MealState,
      i18n: { th: "อาหารของคลินิก" } }
  } };
  it.each([
    { source: "Take 1 tablet 30 minutes before a light meal daily", frequency: 1, phrase: "30 minutes before a light meal" },
    { source: "Take 1 tablet 30 minutes after a light meal BID", frequency: 2, phrase: "30 minutes after a light meal" },
    { source: "Take 1 tablet 30 minutes after a light meal with milk BID for 7 days", frequency: 2,
      phrase: "30 minutes after a light meal", days: 7, companion: "milk" },
    { source: "Take 1 tablet 30 minutes before a light meal daily for 7 days", frequency: 1, phrase: "30 minutes before a light meal", days: 7 },
    { source: "1 tablet 30 minutes before a light meal daily", frequency: 1, phrase: "30 minutes before a light meal" },
    { source: "1 tablet 30 minutes before a light meal with water daily", frequency: 1, phrase: "30 minutes before a light meal" },
    { source: "Take 1 tablet 30 minutes before a light meal with water daily", frequency: 1, phrase: "30 minutes before a light meal" },
    { source: "Take 1 tablet 30 minutes before the clinic meal daily", frequency: 1, phrase: "30 minutes before the clinic meal", options },
    { source: "1 tablet 30 minutes before the protocol meal daily", frequency: 1, phrase: "30 minutes before the protocol meal",
      options: { instructionConceptMap: { "the protocol meal": { code: "protocol-meal", display: "protocol meal",
        role: AdviceArgumentRole.MealState } } } }
  ])("keeps a complete qualified offset outside the course: $source", fixture => {
    const parsed = parsePublicSig(fixture.source, fixture.options), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages.flatMap(stage => stage.administrations)).toHaveLength(1);
      const member = course.stages[0].administrations[0], row = projectCanonicalCourse(course).fhir[0];
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: fixture.frequency, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.anchors).toBeUndefined();
      expect(member.schedule?.recurrence?.offset).toBeUndefined();
      expect(member.schedule?.recurrence?.offsetMin).toBeUndefined();
      expect(member.schedule?.recurrence?.offsetMax).toBeUndefined();
      if (fixture.days) expect(row.timing?.repeat?.boundsDuration).toMatchObject({ value: fixture.days, code: "d" });
      else expect(row.timing?.repeat?.boundsDuration).toBeUndefined();
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      if (fixture.companion) expect(text.split(fixture.companion)).toHaveLength(2);
      expect(text.split(fixture.phrase)).toHaveLength(2);
      expect(text).not.toContain("with meals");
      const days = fixture.days ?? 2, count = days * fixture.frequency;
      expect(nextDueDoses(input, { ...timing, limit: count })).toHaveLength(count);
      expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: days, durationUnit: "d" }))
        .toMatchObject({ totalUnits: count, unit: "tab" });
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each(["without food", "without a light meal", "without a light meal with water"])(
    "keeps independent cadence after a complete negative accompaniment: %s", phrase => {
      const source = "Take 1 tablet " + phrase + " daily", parsed = parsePublicSig(source), original = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const saved = JSON.stringify(input), course = importCanonicalCourse(input), row = projectCanonicalCourse(course).fhir[0];
        expect(course.stages).toHaveLength(1);
        expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
        const member = course.stages[0].administrations[0];
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        expect(row.timing?.repeat?.when).toBeUndefined();
        expect(row.timing?.repeat?.boundsDuration).toBeUndefined();
        const preview = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
        expect(preview.split(phrase)).toHaveLength(2);
        if (phrase === "without a light meal with water") {
          const advice = member.syntax?.additionalInstructions?.[0];
          expect(advice?.frames).toMatchObject([{
            relation: "without", sourceText: phrase,
            args: [
              { role: AdviceArgumentRole.MealState, conceptId: "light_meal" },
              { role: AdviceArgumentRole.Substance, conceptId: "water", relation: "with" }
            ]
          }]);
          const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
          expect(thai.match(/1 เม็ด/gu)).toHaveLength(1);
          expect(thai.match(/น้ำ/gu)).toHaveLength(1);
        }
        if (phrase === "without a light meal") {
          const advice = member.syntax?.additionalInstructions?.[0];
          expect(advice?.frames).toMatchObject([{
            relation: "without", sourceText: phrase,
            args: [{ role: AdviceArgumentRole.MealState, conceptId: "light_meal" }]
          }]);
          expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })
            .match(/1 เม็ด/gu)).toHaveLength(1);
        }
        expect(nextDueDoses(input, { ...timing, limit: 2 })).toHaveLength(2);
        expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 2, unit: "tab" });
        expect(JSON.stringify(input)).toBe(saved);
      }
      expect(JSON.stringify(parsed)).toBe(original);
    });

  it.each([
    ["at least", "offsetMin"], ["at most", "offsetMax"], ["up to", "offsetMax"],
    ["no less than", "offsetMin"], ["no more than", "offsetMax"]
  ] as const)("preserves the selected %s bound for registered or unknown Activity", (bound, field) => {
    for (const activity of ["dialysis", "unlisted care"]) {
      const phrase = bound + " 30 minutes before " + activity, source = "Take 1 tablet " + phrase + " BID";
      const parsed = parsePublicSig(source), original = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const saved = JSON.stringify(input), course = importCanonicalCourse(input), row = projectCanonicalCourse(course).fhir[0];
        expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
        expect(row.timing?.repeat?.boundsDuration).toBeUndefined();
        expect(course.stages[0].administrations[0].schedule?.recurrence)
          .toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
        const known = activity === "dialysis";
        const placement = course.stages[0].administrations[0].schedule?.recurrence?.activityTiming;
        if (known) expect(placement).toMatchObject([{ relation: "before", [field]: 30, activity: { text: "dialysis" } }]);
        else expect(placement).toBeUndefined();
        for (const locale of ["en", "th"] as const) {
          const rendered = !known ? phrase : locale === "en"
            ? (field === "offsetMin" ? "at least" : "at most") + " 30 minutes before dialysis"
            : "ก่อนการฟอกไต" + (field === "offsetMin" ? "อย่างน้อย" : "ไม่เกิน") + " 30 นาที";
          const text = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
          expect(text.split(rendered)).toHaveLength(2);
        }
        expect(nextDueDoses(input, { ...timing, limit: 4 })).toHaveLength(known ? 0 : 4);
        expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 4, unit: "tab", quantityKind: known ? "maximum" : "scheduled" });
        expect(JSON.stringify(input)).toBe(saved);
      }
      expect(JSON.stringify(parsed)).toBe(original);
    }
  });

  it.each([
    { bound: "at least", field: "offsetMin" },
    { bound: "at most", field: "offsetMax" },
    { bound: "up to", field: "offsetMax" }
  ])("keeps the registered event's selected $bound bound", fixture => {
    const parsed = parsePublicSig("Take 1 tablet " + fixture.bound + " 30 minutes before breakfast BID");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), recurrence = course.stages[0].administrations[0].schedule?.recurrence;
      expect(recurrence).toMatchObject({ anchors: ["ACM"], [fixture.field]: 30 });
      expect(recurrence?.offset).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase())
        .toContain((fixture.field === "offsetMin" ? "at least" : "at most") + " 30 minutes before breakfast");
      expect(course.instruction).toBe("Take 1 tablet " + fixture.bound + " 30 minutes before breakfast BID");
    }
  });

  it.each(["เดินทาง", "ตรวจพิเศษ", "ฟอกไต"])("keeps a registered Thai PRN clause outside the %s Activity", activity => {
    const source = "รับประทาน 1 เม็ด 30 นาที ก่อน" + activity + " เมื่อมีอาการ", parsed = parsePublicSig(source);
    const original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input), row = projectCanonicalCourse(course).fhir[0];
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row.asNeeded).toBe(true);
      expect(row.timing?.repeat?.boundsDuration).toBeUndefined();
      const text = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(text).toContain(activity === "ฟอกไต" ? "ก่อนการฟอกไต 30 นาที" : "30 นาที ก่อน" + activity);
      expect(text.split("เมื่อมีอาการ")).toHaveLength(2);
      expect(nextDueDoses(input, { ...timing, limit: 2 })).toEqual([]);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});


describe("registered Activity articles retain complete temporal ownership", () => {
  it.each(["dialysis", "care review"])("does not retain a separate article fragment before %s", activity => {
    const options: ParseOptions | undefined = activity === "care review" ? { instructionConceptMap: {
      "care review": { code: "care-review", display: "care review", role: AdviceArgumentRole.Activity }
    } } : undefined;
    const source = "Take 1 tablet before the " + activity;
    const parsed = parsePublicSig(source, options), control = parsePublicSig("Take 1 tablet before " + activity, options);
    const original = JSON.stringify(parsed);
    const inputs = [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))];
    const controls = [control.meta.canonical.course!, JSON.parse(JSON.stringify(control.fhir)),
      JSON.parse(JSON.stringify(control.fhirNext))];
    for (let index = 0; index < inputs.length; index++) {
      const input = inputs[index], saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const row = projectCanonicalCourse(course).fhir[0];
      expect(course.stages.flatMap(stage => stage.administrations)).toHaveLength(1);
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(course.stages[0].administrations[0].schedule?.recurrence?.activityTiming)
        .toEqual(importCanonicalCourse(controls[index]).stages[0].administrations[0].schedule?.recurrence?.activityTiming);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe(formatSig(controls[index], "long", { locale: "en", realizationMode: "normalized" }));
      const thaiActivity = activity === "dialysis" ? "การฟอกไต" : activity;
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe(`รับประทานครั้งละ 1 เม็ด ก่อน${thaiActivity}.`);
      expect(formatSig(controls[index], "long", { locale: "th", realizationMode: "normalized" }))
        .toBe(`รับประทานครั้งละ 1 เม็ด ก่อน${thaiActivity}.`);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each(["the unlisted care", "the surgery"])("retains the complete unknown article-bearing Activity %s", activity => {
    const source = "Take 1 tablet before " + activity + " BID", parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), row = projectCanonicalCourse(course).fhir[0];
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(course.stages[0].administrations[0].schedule?.recurrence?.activityTiming).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase())
        .toContain("before " + activity);
    }
  });
});


// An independently prescribed dose remains reviewable even when no exact
// relative time is executable. The initial quantity alone is incomplete.
function expectUnresolvedFollowUp(calculate: () => unknown): void {
  expect(calculate).toThrowError(expect.objectContaining({
    name: "MedicationQuantityCalculationError", code: "timing-required",
    message: expect.stringContaining("relative follow-up dose")
  }));
}

describe("selected measured follow-up qualifiers remain local", () => {
  const anchor = "7 days after the first dose";
  const prefix = "Take 2 tablets once, then take 1 tablet " + anchor;
  const thaiPrefix = "รับประทาน 2 เม็ด ครั้งเดียว แล้วรับประทาน 1 เม็ด หลังครั้งแรก 7 วัน";
  const attribution = "as directed by the clinic", thaiAttribution = "ตามคำแนะนำของคลินิก";
  const purpose = "for severe pain", thaiPurpose = "สำหรับอาการปวดมาก";
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC" };
  it.each([
    { source: prefix + "." },
    { source: prefix + " as directed.", attribution: "as directed" },
    { source: prefix + ", as directed.", attribution: "as directed" },
    { source: `${prefix} ${attribution}.`, attribution },
    { source: `${thaiPrefix} ${thaiAttribution}`, attribution: thaiAttribution },
    { source: `${prefix} ${attribution} for 3 days.`, attribution, duration: true },
    { source: `${prefix} for 3 days ${attribution}.`, attribution, duration: true },
    { source: `${thaiPrefix} ${thaiAttribution} นาน 3 วัน`, attribution: thaiAttribution, duration: true },
    { source: `${prefix} ${attribution} if nausea persists.`, attribution, condition: "if nausea persists" },
    { source: `${prefix} ${purpose}.`, purpose },
    { source: `${thaiPrefix} ${thaiPurpose}`, purpose: thaiPurpose },
    { source: `${prefix} ${purpose} if nausea persists.`, purpose, condition: "if nausea persists" },
    { source: `${prefix} ${attribution} ${purpose}.`, attribution, purpose },
    { source: `${prefix} ${purpose} for 3 days.`, purpose, duration: true },
    { source: `${prefix} ${purpose} for 3 days ${attribution}.`, purpose, duration: true, attribution },
    { source: `${thaiPrefix} ${thaiPurpose} นาน 3 วัน ${thaiAttribution}`,
      purpose: thaiPurpose, duration: true, attribution: thaiAttribution },
    { source: prefix + " if nausea persists.", condition: "if nausea persists" },
    { source: prefix + ", if advised by the clinic.", condition: "if advised by the clinic" },
    { source: prefix + " with water if nauseated.", condition: "if nauseated" },
    { source: prefix + " when pain starts.", condition: "when pain starts" },
    { source: prefix + " if SBP > 160.", condition: "if SBP > 160" },
    { source: prefix + " if nausea persists, call the clinic.", condition: "if nausea persists", fronted: true },
    { source: "รับประทาน 2 เม็ด ครั้งเดียว แล้วรับประทาน 1 เม็ด หลังครั้งแรก 7 วัน ถ้ายังคลื่นไส้", condition: "ถ้ายังคลื่นไส้" },
    { source: prefix + " for 3 days.", duration: true },
    { source: prefix + " with water for 3 days.", duration: true },
    { source: prefix + " for 3 days only if nausea persists.", duration: true,
      condition: "if nausea persists", authoredCondition: "only if nausea persists", persistentNausea: true },
    { source: "รับประทาน 2 เม็ด ครั้งเดียว แล้วรับประทาน 1 เม็ด หลังครั้งแรก 7 วัน นาน 3 วัน", duration: true }
  ])("preserves the initial dose and selected follow-up: $source", fixture => {
    const parsed = parsePublicSig(fixture.source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const initial = members[0];
      expect(initial.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(initial.asNeeded).not.toBe(true);
      expect(initial.predicate).toBeUndefined();
      expect(initial.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(initial.schedule?.recurrence?.frequency).toBeUndefined();
      const graph = initial.syntax?.instructionGraph;
      const followUp = graph?.actions.find(action => action.args.some(arg =>
        arg.role === AdviceArgumentRole.Time && arg.conceptId === "after-first-administration" && arg.quantity));
      expect(followUp?.args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: 1, unit: "tab" } }),
        expect.objectContaining({ role: AdviceArgumentRole.Time, conceptId: "after-first-administration",
          quantity: { value: 7, unit: "d" } })
      ]));
      if (fixture.duration) expect(followUp?.args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Duration, quantity: { value: 3, unit: "d" }
      }));
      if (fixture.condition) {
        const relation = graph?.relations?.find(item => item.text?.includes(fixture.condition!));
        expect(relation).toBeDefined();
        expect(graph?.actions[relation!.toActionIndex!]?.predicate.lemma).toBe(fixture.fronted ? "call" : "take");
        if (fixture.persistentNausea) {
          expect(relation?.condition).toMatchObject({
            coding: { system: "http://snomed.info/sct", code: "422587007" }, aspect: "persists"
          });
          expect(relation?.condition).not.toHaveProperty("components", expect.arrayContaining([
            expect.objectContaining({ coding: expect.objectContaining({ code: "130965009" }) })
          ]));
        }
      }
      for (const value of [false, true]) {
        expect(nextDueDoses(input, { ...query, limit: 4, evaluateCondition: () => value }))
          .toEqual(["2027-01-01T00:00:00+00:00"]);
        expectUnresolvedFollowUp(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 14, durationUnit: "d",
          evaluateCondition: () => value }));
      }
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toMatch(/^Take 2 tablets orally once[;.]/u);
      expect(en).toContain("1 tablet");
      expect(en.match(/7 days after the first (?:dose|administration)/gu)).toHaveLength(1);
      if (fixture.duration) expect(en.match(/3 days/gu)).toHaveLength(1);
      if (fixture.authoredCondition) expect(en).toContain(fixture.authoredCondition);
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      if (fixture.persistentNausea) {
        expect(graph?.relations?.find(item => item.text === fixture.authoredCondition)?.restrictive).toBe(true);
        expect(th).toContain("เฉพาะเมื่อยังคลื่นไส้");
      }
      if (fixture.fronted) {
        expect(en.match(/the clinic/giu)).toHaveLength(1);
        expect(th.match(/คลินิก/gu)).toHaveLength(1);
        expect(th).not.toMatch(/the clinic/iu);
      }
      if (fixture.attribution) {
        const start = fixture.source.indexOf(fixture.attribution);
        const selected = followUp?.args.filter(arg => arg.text === fixture.attribution);
        expect(selected).toEqual([expect.objectContaining({ role: AdviceArgumentRole.Manner,
          text: fixture.attribution, span: { start, end: start + fixture.attribution.length } })]);
        if (!fixture.condition) expect(graph?.relations?.some(item => item.kind === "if")).not.toBe(true);
        expect(en.split(fixture.attribution)).toHaveLength(2);
        expect(th.split(fixture.attribution)).toHaveLength(2);
        expect(en.indexOf(fixture.attribution)).toBeGreaterThan(en.indexOf("1 tablet"));
        expect(th.indexOf(fixture.attribution)).toBeGreaterThan(th.indexOf("หลังครั้งแรก"));
        expect(th).toContain("รับประทาน 1 เม็ด");
        if (fixture.duration) expect(th).toMatch(/3\s*วัน/u);
      }
      if (fixture.purpose) {
        const start = fixture.source.indexOf(fixture.purpose);
        expect(followUp?.args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Free, relation: "for", text: fixture.purpose,
          span: { start, end: start + fixture.purpose.length }
        }));
        expect(en.split(fixture.purpose)).toHaveLength(2);
        expect(th.split(fixture.purpose)).toHaveLength(2);
        expectUnresolvedFollowUp(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 14, durationUnit: "d" }));
      }
      expect(th).toContain("หลังครั้งแรก");
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each(["only if nausea persists", "unless nausea persists"])(
    "keeps the explicit postfix guard on the dose before a recipient: %s", guard => {
      const source = prefix + " " + guard + ", call the clinic.";
      const parsed = parsePublicSig(source);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
          JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
        const relation = graph.relations!.find(item => item.text === guard)!;
        expect(graph.actions[relation.toActionIndex].predicate.lemma).toBe("take");
        expect(graph.actions.filter(action => action.predicate.lemma === "call")).toHaveLength(1);
      }
    });

  it.each([
    { source: prefix + " without milk.", material: "milk" },
    { source: thaiPrefix + " โดยไม่มีนม", material: "นม" },
    { source: prefix + " without milk for 3 days.", material: "milk", duration: true },
    { source: prefix + " for 3 days without milk if nausea persists.", material: "milk", duration: true }
  ])("binds the material and local bound to the measured follow-up: $source", fixture => {
    const source = fixture.source, parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), initial = course.stages[0].administrations[0];
      expect(initial.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(initial.amounts[0]?.quantity).toMatchObject({ value: 2, unit: "tab" });
      const graph = initial.syntax!.instructionGraph!;
      expect(graph.sourceText).toBe(source);
      const args = graph.actions.find(action => action.args.some(arg =>
        arg.conceptId === "after-first-administration"))!.args;
      const start = source.lastIndexOf(fixture.material);
      expect(args.filter(arg => arg.relation === "without")).toEqual([expect.objectContaining({
        role: "substance", text: fixture.material, span: { start, end: start + fixture.material.length }
      })]);
      if (fixture.duration) expect(args.filter(arg => arg.role === "duration")).toEqual([
        expect.objectContaining({ quantity: { value: 3, unit: "d" } })
      ]);
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th.split("โดยไม่มีนม")).toHaveLength(2);
      expect(nextDueDoses(input, { ...query, limit: 4 })).toEqual(["2027-01-01T00:00:00+00:00"]);
      expectUnresolvedFollowUp(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 14, durationUnit: "d" }));
    }
  });

  it.each([
    ["food", "food"], ["milk", "milk"], ["food or milk", "clinic-compound"], ["milk or food", "clinic-reverse"]
  ])("retains caller substance coding and the complete nominal after without %s", (text, code) => {
    const source = prefix + " without " + text + ".";
    const coding = { system: "urn:clinic:material", code: "special" };
    const options: ParseOptions = { instructionConceptMap: { [text]: {
      code, role: AdviceArgumentRole.Substance, display: "selected " + text, coding, i18n: { th: "ตัวอย่าง" }
    } } };
    const parsed = parsePublicSig(source, options);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const initial = importCanonicalCourse(input).stages[0].administrations[0];
      const action = initial.syntax!.instructionGraph!.actions.find(value =>
        value.args.some(arg => arg.conceptId === "after-first-administration"))!;
      const start = source.lastIndexOf(text);
      expect(action.args.filter(value => value.relation === "without")).toEqual([
        expect.objectContaining({ role: "substance", text, conceptId: code, coding: expect.objectContaining(coding),
          span: { start, end: start + text.length } })
      ]);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }).split("โดยไม่มีตัวอย่าง")).toHaveLength(2);
    }
  });

  it.each([
    { tail: "on Mondays and Thursdays at 08:00", nominal: "Mondays", th: "วันจันทร์", second: "Thursdays" },
    { tail: "on Monday at 08:00", nominal: "Monday", th: "วันจันทร์" },
    { tail: "after breakfast at 08:00", nominal: "breakfast", th: "หลังอาหารเช้า" },
    { tail: "with food at 08:00", nominal: "food", th: "พร้อมอาหาร" },
    { tail: "on Monday at 08:00 for 3 days", nominal: "Monday", th: "วันจันทร์", bound: true },
    { tail: "for 3 days on Monday at 08:00", nominal: "Monday", th: "วันจันทร์", bound: true },
    { tail: "on Monday at 08:00, then take 2 tablets once", nominal: "Monday", th: "วันจันทร์", later: true }
  ])("selects the complete follow-up time and clock together: $tail", fixture => {
    const source = prefix + " " + fixture.tail + ".", parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(fixture.later ? 2 : 1);
      for (const member of members) {
        expect(member.amounts[0]?.quantity).toMatchObject({ value: 2, unit: "tab" });
        const { provenance, ...recurrence } = member.schedule!.recurrence!;
        expect(recurrence).toEqual({ count: 1 });
        if (provenance) expect(provenance).toMatchObject({ count: 1 });
      }
      const graph = members[0].syntax!.instructionGraph!;
      const action = graph.actions.find(value => value.args.some(arg => arg.conceptId === "after-first-administration"))!;
      expect(action.args).toContainEqual(expect.objectContaining({ role: "amount", quantity: { value: 1, unit: "tab" } }));
      for (const text of [fixture.nominal, ...(fixture.second ? [fixture.second] : []), "08:00"]) {
        const start = source.indexOf(text, prefix.length);
        expect(action.args.filter(value => value.text === text)).toEqual([expect.objectContaining({
          role: "time", span: { start, end: start + text.length },
          ...(text === "08:00" ? { normalized: "08:00:00" } : {})
        })]);
      }
      if (fixture.bound) expect(action.args.filter(arg => arg.role === "duration")).toEqual([
        expect.objectContaining({ quantity: { value: 3, unit: "d" } })
      ]);
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      for (const fragment of ["หลังครั้งแรก", fixture.th, "08:00"]) expect(th.split(fragment)).toHaveLength(2);
      if (fixture.later) expect(() => nextDueDoses(input, { ...query, limit: 4 }))
        .toThrowError(expect.objectContaining({ code: "timing-required", message: expect.stringContaining("dependent treatment stage") }));
      else expect(nextDueDoses(input, { ...query, limit: 4 })).toEqual(["2027-01-01T00:00:00+00:00"]);
      expectUnresolvedFollowUp(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 14, durationUnit: "d" }));
    }
  });

  it.each([
    { tail: "each morning", text: "each morning", time: "MORN", en: "every morning", th: "ทุกเช้า" },
    { tail: "every morning", text: "every morning", time: "MORN", en: "every morning", th: "ทุกเช้า" },
    { tail: "ทุกเช้า", text: "ทุกเช้า", time: "MORN", en: "every morning", th: "ทุกเช้า", thai: true },
    { tail: "each night", text: "each night", time: "NIGHT", en: "every night", th: "ทุกคืน" },
    { tail: "every breakfast", text: "every breakfast", time: "CM", en: "every breakfast", th: "ทุกมื้อเช้า" },
    { tail: "each morning for 3 days", text: "each morning", time: "MORN", en: "every morning", th: "ทุกเช้า", bound: true },
    { tail: "for 3 days each morning", text: "each morning", time: "MORN", en: "every morning", th: "ทุกเช้า", bound: true }
  ])("keeps the quantified Event on the referenced dose: $tail", fixture => {
    const source = fixture.thai ? thaiPrefix + " " + fixture.tail : prefix + " " + fixture.tail + ".";
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const initial = importCanonicalCourse(input).stages[0].administrations[0];
      const { provenance, ...recurrence } = initial.schedule!.recurrence!;
      expect(recurrence).toEqual({ count: 1 });
      const action = initial.syntax!.instructionGraph!.actions.find(value =>
        value.args.some(arg => arg.conceptId === "after-first-administration"))!;
      const start = source.indexOf(fixture.text);
      expect(action.args.filter(arg => arg.normalized === fixture.time)).toEqual([expect.objectContaining({
        role: "time", text: fixture.text, authoredPhrase: true, span: { start, end: start + fixture.text.length }
      })]);
      if (fixture.bound) expect(action.args.filter(arg => arg.role === "duration")).toEqual([
        expect.objectContaining({ quantity: { value: 3, unit: "d" } })
      ]);
      for (const locale of ["th", "en"] as const) {
        const line = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(line.split(fixture[locale])).toHaveLength(2);
      }
      expect(nextDueDoses(input, { ...query, limit: 4 })).toEqual(["2027-01-01T00:00:00+00:00"]);
      expectUnresolvedFollowUp(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 14, durationUnit: "d" }));
    }
  });

  it("keeps the same symptom as a PRN reason on a standalone dose", () => {
    const parsed = parsePublicSig("Take 1 tablet for severe pain.");
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const [member] = importCanonicalCourse(input).stages[0].administrations;
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.asNeeded).toBe(true);
      expect(nextDueDoses(input, query)).toEqual([]);
    }
  });

  it.each([
    { source: "Take 2 tablets once if pulse < 60, then take 1 tablet 7 days after the first dose for severe pain.",
      predicateText: "pulse < 60", name: "pulse", operation: "lt", value: 60, governsInitial: true, purpose },
    { source: "รับประทาน 2 เม็ด ครั้งเดียว ถ้าความดันตัวบน > 160 แล้วรับประทาน 1 เม็ด หลังครั้งแรก 7 วัน",
      predicateText: "ความดันตัวบน > 160", name: "sbp", operation: "gt", value: 160, governsInitial: true },
    { source: "Take 2 tablets once; if pulse < 60, take 1 tablet 7 days after the first dose for severe pain.",
      predicateText: "pulse < 60", name: "pulse", operation: "lt", value: 60, governsInitial: false, purpose }
  ])("keeps the measured guard with its authored dose: $source", fixture => {
    const parsed = parsePublicSig(fixture.source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const [initial] = members;
      expect(initial.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      if (fixture.governsInitial) {
        expect(initial.predicate).toMatchObject({
          kind: "measurement", name: fixture.name, operation: fixture.operation, value: fixture.value
        });
      } else expect(initial.predicate).toBeUndefined();
      const graph = initial.syntax?.instructionGraph;
      const followUp = graph?.actions.find(action => action.args.some(arg => arg.conceptId === "after-first-administration"));
      expect(followUp?.args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: 1, unit: "tab" } }),
        expect.objectContaining({ role: AdviceArgumentRole.Time, conceptId: "after-first-administration",
          quantity: { value: 7, unit: "d" } })
      ]));
      if (fixture.purpose) expect(followUp?.args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Free, text: fixture.purpose
      }));
      const followUpGuard = graph?.relations?.find(relation => relation.text?.includes(fixture.predicateText) &&
        graph.actions[relation.toActionIndex!] === followUp);
      expect(Boolean(followUpGuard)).toBe(!fixture.governsInitial);
      for (const value of [false, true]) {
        const scheduled = value || !fixture.governsInitial;
        const rules = { ...query, evaluateCondition: () => value };
        expect(nextDueDoses(input, { ...rules, limit: 4 }))
          .toEqual(scheduled ? ["2027-01-01T00:00:00+00:00"] : []);
        const supply = () => calculateTotalUnits({ dosage: input, ...rules, durationValue: 14, durationUnit: "d" });
        if (scheduled) expectUnresolvedFollowUp(supply);
        else expect(supply()).toMatchObject({ totalUnits: 0, unit: "tab" });
      }
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("admits a registered locale's authored attribution on the selected follow-up", () => {
    const stock = getInstructionActionLocaleAdapter("en");
    const authoring = "under the ward's written plan";
    registerInstructionActionLocaleAdapter({ ...stock, directionQualifier: source =>
      source === authoring ? "attributed" : undefined });
    try {
      const parsed = parsePublicSig(`${prefix} ${authoring}.`);
      const graph = parsed.meta.canonical.course!.stages[0].administrations[0].syntax?.instructionGraph;
      const followUp = graph?.actions.find(action => action.args.some(arg => arg.conceptId === "after-first-administration"));
      expect(followUp?.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Manner, text: authoring }));
      expect(formatSig(parsed.meta.canonical.course!, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain(`${anchor} ${authoring}`);
    } finally {
      registerInstructionActionLocaleAdapter(stock);
    }
  });

  it.each([
    "7 days after the first dose adjustment",
    "7 days after the first dose adjustment as directed by the clinic"
  ])("keeps an unresolved measured anchor authored: %s", timing => {
    const source = `Take 2 tablets once, then take 1 tablet ${timing}.`;
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(members[0].schedule?.recurrence?.courseLength).toBeUndefined();
      const followUp = members[0].syntax?.instructionGraph?.actions.find(action =>
        action.args.some(arg => arg.role === AdviceArgumentRole.Time));
      const time = followUp?.args.find(arg => arg.role === AdviceArgumentRole.Time);
      const start = source.indexOf(timing);
      expect(time).toMatchObject({ text: timing, relation: "after", quantity: { value: 7, unit: "d" },
        span: { start, end: start + timing.length } });
      expect(time?.conceptId).toBeUndefined();
      expect(time?.coding).toBeUndefined();
      expect(followUp?.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Amount,
        quantity: { value: 1, unit: "tab" } }));
      for (const locale of ["en", "th"] as const) {
        const display = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(display.split(" " + timing)).toHaveLength(2);
      }
      expect(nextDueDoses(input, { ...query, limit: 4 })).toEqual(["2027-01-01T00:00:00+00:00"]);
      expectUnresolvedFollowUp(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 14, durationUnit: "d" }));
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("retains a direct numeric guard on the initial administration", () => {
    const parsed = parsePublicSig("Take 2 tablets once if pulse < 60.");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      expect(importCanonicalCourse(input).stages[0].administrations[0].predicate).toBeDefined();
      expect(nextDueDoses(input, { ...query, limit: 3, evaluateCondition: () => false })).toEqual([]);
      expect(nextDueDoses(input, { ...query, limit: 3, evaluateCondition: () => true }))
        .toEqual(["2027-01-01T00:00:00+00:00"]);
    }
  });

  it("retains onset PRN on the directly governed initial administration", () => {
    const parsed = parsePublicSig("Take 2 tablets once when pain starts.");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      expect(importCanonicalCourse(input).stages[0].administrations[0].asNeeded).toBe(true);
      expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual([]);
    }
  });
});


describe("complete maximum separates PRN from later advice", () => {
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC" };
  it.each([
    "Take 1 tablet q6h when in pain do not exceed 4 tablets per day avoid alcohol",
    "Take 1 tablet q4h when in pain, maximum 4 tablets per day, avoid alcohol",
    "รับประทาน 1 เม็ด ทุก 6 ชั่วโมง เมื่อปวด ไม่เกิน 4 เม็ดต่อวัน ห้ามดื่มแอลกอฮอล์",
    "รับประทาน 1 เม็ด ทุก 6 ชั่วโมง เมื่อปวด, ไม่เกิน 4 เม็ดต่อวัน, ห้ามดื่มแอลกอฮอล์",
    "รับประทาน 1 เม็ด ทุก 6 ชั่วโมง เมื่อปวด; ไม่เกิน 4 เม็ดต่อวัน; ห้ามดื่มแอลกอฮอล์",
    "Take 1 tablet q6h prn pain do not exceed 4 tablets per day avoid alcohol",
    "Take 1 tablet q6h when in pain max 4 tablets per day"
  ])("retains the independently typed PRN and maximum: %s", source => {
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0], row = projectCanonicalCourse(course).fhir[0];
      expect(member.asNeeded).toBe(true);
      expect(member.predicate).toBeUndefined();
      expect(row.asNeededFor?.[0]?.coding?.[0]?.code).toBe("22253000");
      expect(row.maxDosePerPeriod).toMatchObject([{
        numerator: { value: 4, unit: "tab" }, denominator: { value: 1, code: "d" }
      }]);
      // An authored PRN cadence still supplies eligible opportunities; it
      // does not claim that each optional administration is actually taken.
      const step = source.includes("q4h") ? 4 : 6;
      expect(nextDueDoses(input, { ...query, limit: 4 })).toEqual(Array.from({ length: 4 }, (_, index) =>
        `2027-01-01T${String(index * step).padStart(2, "0")}:00:00+00:00`));
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" }).totalUnits).toBe(4);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const state = source.includes("when in pain");
      expect(row.asNeededFor?.[0]?.text).toBe(state ? "in pain" : source.includes("เมื่อปวด") ? "ปวด" : "pain");
      expect(en).toContain(state ? "as needed when in pain" : "as needed for pain");
      expect(en).toContain("maximum: 4 tablets per 1 day");
      if (!source.endsWith("per day")) expect(en.toLowerCase()).toContain("alcohol");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("keeps a measured Thai PRN cap separate from the warning's own dizziness predicate", () => {
    const source = "รับประทาน 1 เม็ด ทุก 4 ชั่วโมง เมื่อปวด ไม่เกิน 4 เม็ดต่อวัน ห้ามดื่มแอลกอฮอล์ เมื่อเวียนศีรษะ";
    const result = parsePublicSig(source);
    for (const input of [result.meta.canonical.course!, JSON.parse(JSON.stringify(result.fhir)), JSON.parse(JSON.stringify(result.fhirNext))]) {
      const course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
      const graph = member.syntax?.instructionGraph;
      expect(member.amounts?.[0].quantity?.value).toBe(1);
      expect(member.asNeeded).toBe(true);
      expect(member.syntax?.prn?.reason?.text).toBe("ปวด");
      expect(member.limits).toMatchObject([{ scope: "period", amount: { value: 4, unit: "tab" }, period: { value: 1, unit: "d" } }]);
      const index = graph?.actions?.findIndex(a => a.predicate.lemma === "drink" && a.polarity === "negate");
      expect(index).toBeGreaterThanOrEqual(0);
      expect(graph?.relations).toEqual(expect.arrayContaining([expect.objectContaining({
        kind: "when", toActionIndex: index, condition: expect.objectContaining({ text: "เวียนศีรษะ" })
      })]));
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 8, quantityKind: "maximum" });
    }
  });

  it.each([
    "Take 1 tablet q6h max 4 tablets per day; avoid alcohol if nauseated",
    "Take 1 tablet q6h max 4 tablets per day; when in pain, avoid alcohol",
    "Take 1 tablet q6h max 4 tablets per day avoid alcohol"
  ])("keeps an independently governed warning off the standing dose: %s", source => {
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
      expect(member.asNeeded).not.toBe(true);
      expect(member.predicate).toBeUndefined();
      expect(projectCanonicalCourse(course).fhir[0].maxDosePerPeriod).toMatchObject([{
        numerator: { value: 4, unit: "tab" }, denominator: { value: 1, code: "d" }
      }]);
      expect(nextDueDoses(input, { ...query, limit: 4, evaluateCondition: () => false })).toEqual([
        "2027-01-01T00:00:00+00:00", "2027-01-01T06:00:00+00:00",
        "2027-01-01T12:00:00+00:00", "2027-01-01T18:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" }).totalUnits).toBe(4);
    }
  });
});

describe("prepared use retains Immediate after an independent cadence", () => {
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
    frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
  it.each([
    { cadence: "2x/day", elapsed: false },
    { cadence: "BID", elapsed: false },
    { cadence: "twice daily", elapsed: false },
    { cadence: "q12h", elapsed: true },
    { cadence: "every 12 hours", elapsed: true },
    { cadence: "วันละ 2 ครั้ง", elapsed: false }
  ])("retains the complete use with $cadence before Immediate", ({ cadence, elapsed }) => {
    const source = "Dissolve 1 tablet in water and drink " + cadence + " immediately for 7 days";
    const parsed = parsePublicSig(source), saved = JSON.stringify(parsed);
    const expected = Array.from({ length: 7 }, (_, index) => {
      const day = String(index + 1).padStart(2, "0");
      return (elapsed ? ["00", "12"] : ["08", "20"]).map(hour => `2027-01-${day}T${hour}:00:00+00:00`);
    }).flat();
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages.flatMap(stage => stage.administrations)).toHaveLength(1);
      const row = projectCanonicalCourse(course).fhir[0];
      expect(row.timing?.repeat?.when ?? []).not.toContain("IMD");
      expect(row.timing?.repeat?.boundsDuration).toMatchObject({ value: 7, code: "d" });
      expect(nextDueDoses(input, { ...query, limit: 20 })).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 14, unit: "tab" });
      expect(nextDueDoses(input, { ...query, from: "2027-01-08T00:00:00Z", limit: 3 })).toEqual([]);
      const use = course.stages[0].administrations[0].syntax?.instructionGraph?.actions.find(action =>
        action.predicate.lemma === "drink");
      expect(use?.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Time, conceptId: "immediacy",
        coding: expect.objectContaining({ system: "http://snomed.info/sct", code: "88694003" }) }));
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).match(/\bimmediately\b/giu) ?? []).toHaveLength(1);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }).match(/ทันที/gu) ?? []).toHaveLength(1);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    { source: "Take 1 tablet BID immediately", units: 5, unit: "tab" },
    { source: "Drink 5 mL solution BID immediately", units: 25, unit: "mL" }
  ])("retains a primary Immediate after cadence without a preparation: $source", fixture => {
    const parsed = parsePublicSig(fixture.source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(projectCanonicalCourse(course).fhir[0].timing?.repeat?.when).toContain("IMD");
      expect(nextDueDoses(input, { ...query, limit: 1 })).toEqual(["2027-01-01T00:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: fixture.units, unit: fixture.unit });
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});

describe("prepared use with only an Immediate time", () => {
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC" };
  it.each([
    { source: "Dissolve 1 tablet in water and drink immediately", amount: 1 },
    { source: "Mix 1 packet in water and drink immediately", amount: 1 },
    { source: "ผสมยา 1 ซองกับน้ำ 120 มิลลิลิตร แล้วดื่มทันที", amount: 1 },
    { source: "Dissolve 1 tablet in water and drink immediately on an empty stomach", amount: 1 },
    { source: "Dissolve 1 tablet in water and drink immediately for 7 days", amount: 1 },
    { source: "Dissolve 1 tablet in water and drink immediately max 2 tablets per day", amount: 1 }
  ])("keeps the sole authored time executable: $source", fixture => {
    const parsed = parsePublicSig(fixture.source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const row = projectCanonicalCourse(course).fhir[0];
      expect(row.timing?.repeat?.when).toEqual(["IMD"]);
      expect(row.timing?.repeat?.frequency).toBeUndefined();
      expect(row.doseAndRate?.[0].doseQuantity?.value).toBe(fixture.amount);
      expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual(["2027-01-01T00:00:00+00:00"]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase()).toContain("immediately");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ทันที");
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});

describe("qualified first-administration follow-up measurements", () => {
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC" };
  it.each([
    "Take 2 tablets once, then take 1 tablet at least 1 week after the first dose",
    "Take 2 tablets once, then take 1 tablet after the first dose at least 1 week",
    "รับประทาน 2 เม็ด ครั้งเดียว แล้วรับประทานอีก 1 เม็ดหลังครั้งแรกอย่างน้อย 1 สัปดาห์"
  ])("retains the complete bound on the secondary action: %s", source => {
    const parsed = parsePublicSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const initial = members[0];
      expect(initial.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(initial.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(initial.schedule?.recurrence?.frequency).toBeUndefined();
      const followUp = initial.syntax?.instructionGraph?.actions.find(action => action.args.some(argument =>
        argument.conceptId === "after-first-administration"));
      expect(followUp?.args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Amount, quantity: { value: 1, unit: "tab" }
      }));
      expect(followUp?.args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Time, conceptId: "after-first-administration",
        quantity: { value: 1, unit: "wk", comparator: ">=" }
      }));
      expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual(["2027-01-01T00:00:00+00:00"]);
      expectUnresolvedFollowUp(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 14, durationUnit: "d" }));
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("at least 1 week");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("อย่างน้อย 1 สัปดาห์");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});

describe("a registered repeat with its own measured activity", () => {
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };
  const standing = ["2027-01-01T00:00:00+00:00", "2027-01-01T02:00:00+00:00"];

  it.each([
    { repeat: "reapply", amount: 1, maximum: 13 },
    { repeat: "reapply 2 g", amount: 2, maximum: 14 }
  ])("keeps $repeat independent of the standing two-hour interval", ({ repeat, amount, maximum }) => {
    const source = `Apply 1 g every 2 hours and ${repeat} 30 minutes after swimming.`;
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      const [initial, additional] = members;
      expect(initial.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
      expect(initial.schedule?.recurrence).toMatchObject({ period: 2, periodUnit: "h" });
      expect(initial.schedule?.recurrence?.activityTiming).toBeUndefined();
      expect(additional.amounts?.[0].quantity).toMatchObject({ value: amount, unit: "g" });
      expect(additional.method).toMatchObject({ text: "Reapply", coding: [{ code: "738991002" }] });
      expect(additional.schedule?.recurrence).toMatchObject({
        count: 1, activityTiming: [{ relation: "after", offset: 30, activity: { coding: { code: "20461001" } } }]
      });
      expect(additional.schedule?.recurrence?.period).toBeUndefined();
      expect(nextDueDoses(input, query)).toEqual(standing);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: maximum, unit: "g", quantityKind: "maximum" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain(`Reapply ${amount} g topically 30 minutes after swimming`);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("หลังว่ายน้ำ 30 นาที");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("shares the registered operation and Event in Thai", () => {
    const source = "ทา 1 กรัม ทุก 2 ชั่วโมง และทาซ้ำหลังว่ายน้ำ 30 นาที";
    const parsed = parsePublicSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      const [standing, repeat] = course.stages.flatMap(stage => stage.administrations);
      expect(course.instruction).toBe(source);
      expect(standing.schedule?.recurrence?.activityTiming).toBeUndefined();
      expect(repeat.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
      expect(repeat.schedule?.recurrence).toMatchObject({ count: 1, activityTiming: [{ offset: 30 }] });
      expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00", "2027-01-01T02:00:00+00:00"]);
    }
  });

  it.each(["or reapply", "and apply"])("does not infer a repeated amount across %s", connector => {
    const parsed = parsePublicSig(`Apply 1 g every 2 hours ${connector} 30 minutes after swimming.`);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members[1].amounts?.[0]?.quantity).toBeUndefined();
    }
  });

  it("does not add an administration for a negative repeat", () => {
    const parsed = parsePublicSig("Apply 1 g every 2 hours and do not reapply 30 minutes after swimming.");
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      expect(importCanonicalCourse(input).stages.flatMap(stage => stage.administrations)).toHaveLength(1);
      expect(nextDueDoses(input, query)).toEqual(standing);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 12, unit: "g", quantityKind: "scheduled" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/do not reapply 30 minutes after swimming/iu);
    }
  });

  it("also executes a repeat whose meal time can be located", () => {
    const parsed = parsePublicSig("Apply 1 g at 08:00 and reapply 30 minutes after breakfast.");
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const options = { ...query, eventClock: { CM: "10:00" } };
      expect(nextDueDoses(input, options)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-01T10:30:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "g", quantityKind: "scheduled" });
    }
  });
});

describe("procedure-relative Stop directions", () => {
  const query = {
    from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
    frequencyDefaults: { byFrequency: { "freq:1/d": ["09:00"] } }, limit: 4
  };
  const ordinaryDays = ["2027-01-01", "2027-01-02", "2027-01-03", "2027-01-04"]
    .map(date => date + "T09:00:00+00:00");

  it.each([
    { source: "stop 3 days before surgery", anchor: "surgery" },
    { source: "หยุดยา 3 วันก่อนผ่าตัด", anchor: "ผ่าตัด" },
    { source: "หยุดใช้ 3 วันก่อนผ่าตัด", anchor: "ผ่าตัด" },
    { source: "Take 1 tablet daily; stop 3 days before the clinic procedure", anchor: "the clinic procedure", standing: true },
    { source: "รับประทาน 1 เม็ด วันละ 1 ครั้ง หยุดยา 3 วันก่อนผ่าตัด", anchor: "ผ่าตัด", standing: true },
    { source: "Take 1 tablet daily; stop 3 days before dialysis", anchor: "dialysis", thai: "การฟอกไต", known: true, standing: true },
    { source: "Take 1 tablet daily; stop 3 days after dialysis", anchor: "dialysis", thai: "การฟอกไต", known: true, standing: true, after: true }
  ])("preserves the stop directive and its event anchor: $source", ({ source, anchor, thai, standing, known, after }) => {
    const parsed = parsePublicSig(source), original = JSON.stringify(parsed);
    const relation = after ? "after" : "before";
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.instruction).toBe(source);
      expect(course.stages).toHaveLength(1);
      const [member] = course.stages[0].administrations;
      expect(course.stages[0].administrations).toHaveLength(1);
      expect(member.schedule?.recurrence?.activityTiming).toBeUndefined();
      expect(member.predicate).toBeUndefined();
      const stops = member.syntax?.instructionGraph?.actions.filter(action => action.predicate.lemma === "stop");
      expect(stops).toHaveLength(1);
      expect(stops![0].args).toEqual([
        expect.objectContaining({ role: "duration", relation, quantity: { value: 3, unit: "d" } }),
        expect.objectContaining({ role: "activity", relation, text: anchor })
      ]);
      expect(stops![0].args[1].conceptId).toBe(known ? "dialysis-procedure" : undefined);
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      const thaiPreview = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(english.split(`stop 3 days ${relation} ${anchor}`)).toHaveLength(2);
      expect(thaiPreview.split(`หยุดใช้ 3 วัน${after ? "หลัง" : "ก่อน"}${thai ?? anchor}`)).toHaveLength(2);

      if (standing) {
        expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(nextDueDoses(input, query)).toEqual(ordinaryDays);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 4, unit: "tab", quantityKind: "scheduled" });
      } else {
        expect(member.amounts).toBeUndefined();
        expect(nextDueDoses(input, query)).toEqual([]);
      }
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    ["3 days before", "before", "before"],
    ["3 days after", "after", "after"],
    ["for 3 days after", "for", "after"],
    ["within 3 days before", "within", "before"]
  ])("retains the governor of %s a registered Activity with a homographic action", (phrase, measure, anchor) => {
    const options: ParseOptions = {
      instructionConceptMap: { filtration: {
        role: AdviceArgumentRole.Activity, code: "clinic-filtration", display: "filtration"
      } },
      instructionActionMap: { filtration: {
        code: "filter", display: "Filter", semanticClass: "administration", acceptsAmount: true, definesDose: true,
        administrationMethod: { system: "urn:clinic", code: "flt", display: "Filter" }
      } }
    };
    const source = "Take 1 tablet daily; stop " + phrase + " filtration";
    const parsed = parsePublicSig(source, options);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(input);
      const [member] = course.stages[0].administrations;
      const stop = member.syntax?.instructionGraph?.actions.find(action => action.predicate.lemma === "stop");
      expect(stop?.args).toEqual([
        expect.objectContaining({ role: "duration", relation: measure, quantity: { value: 3, unit: "d" } }),
        expect.objectContaining({ role: "activity", relation: anchor, conceptId: "clinic-filtration" })
      ]);
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(nextDueDoses(input, query)).toEqual(ordinaryDays);
    }
  });

  it("keeps elapsed and terminal Stop wording independent of an event offset", () => {
    const elapsed = parsePublicSig("Stop for 3 days");
    expect(formatSig(elapsed.meta.canonical.course!, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Stop for 3 days.");
    const terminal = parsePublicSig("Take 1 tablet daily for 3 days then stop.");
    for (const input of [terminal.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(terminal.fhir, terminal.course))), JSON.parse(JSON.stringify(terminal.fhirNext))]) {
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("once daily for 3 days; then stop");
      expect(nextDueDoses(input, query)).toEqual(ordinaryDays.slice(0, 3));
    }
  });
});

describe("registered activity across supplied codings", () => {
  it.each([false, true])("retains the full hemodialysis annotation with local coding first=%s", localFirst => {
    const local = { system: "urn:clinic:activity", code: "HD", id: "local-activity" };
    const snomed = { system: "http://snomed.info/sct", code: "302497006", id: "registered-activity" };
    const activity = {
      url: "urn:ezmedicationinput:StructureDefinition:medication-timing-activity-window",
      extension: [
        { url: "relation", valueCode: "after" },
        { url: "activity", valueCodeableConcept: { coding: localFirst ? [local, snomed] : [snomed, local] } },
        { url: "offset", valueQuantity: { value: 1, unit: "hour", system: "http://unitsofmeasure.org", code: "h",
          _unit: { id: "authored-offset-unit" } } }
      ]
    };
    const input: FhirR6DosageInstruction = { step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: "d", extension: [activity] } }
    }] }] };
    const saved = structuredClone(input), native = importCanonicalCourse(input), projected = projectCanonicalCourse(native);
    const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
      limit: 2, frequencyDefaults: { byFrequency: { "freq:1/d": ["09:00"] } } };
    for (const dosage of [native, structuredClone(projected.fhir), structuredClone(projected.fhirNext)]) {
      const member = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(member.schedule?.recurrence?.activityTiming).toMatchObject([
        { relation: "after", offset: 60, activity: { text: "hemodialysis" } }
      ]);
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(calculateTotalUnits({ ...query, dosage, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab", quantityKind: "maximum" });
      const wire = projectCanonicalCourse(importCanonicalCourse(dosage));
      for (const row of [wire.fhir[0], wire.fhirNext.step[0].component[0]]) {
        expect(row.timing?.repeat?.extension?.find(item => item.url === activity.url)).toEqual(activity);
      }
    }
    expect(input).toEqual(saved);
  });

  it.each([
    { text: "Authored dialysis session", display: "Clinic dialysis", expected: "Authored dialysis session" },
    { display: "Clinic dialysis", expected: "Clinic dialysis" }
  ])("retains supplied wording ahead of terminology: $expected", ({ text, display, expected }) => {
    const input: FhirR6DosageInstruction = { step: [{ component: [{
      timing: { repeat: { extension: [{
        url: "urn:ezmedicationinput:StructureDefinition:medication-timing-activity-window",
        extension: [
          { url: "relation", valueCode: "after" },
          { url: "activity", valueCodeableConcept: { text, coding: [
            { system: "urn:clinic:activity", code: "HD" },
            { system: "http://snomed.info/sct", code: "302497006", display }
          ] } },
          { url: "offset", valueQuantity: { value: 1, code: "h", system: "http://unitsofmeasure.org" } }
        ]
      }] } }
    }] }] };
    expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence?.activityTiming)
      .toMatchObject([{ relation: "after", offset: 60, activity: { text: expected } }]);
  });
});


describe("review934 complete mixed event offsets", () => {
  it.each([["1 and a half hours", 90, "06:30"], ["1 hour", 60, "07:00"]] as const)(
    "places the complete %s quantity before breakfast", (duration, offset, clock) => {
    const source = "Take 1 tablet " + duration + " before breakfast", parsed = parsePublicSig(source);
    const options = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
      timeZone: "UTC", eventClock: { CM: "08:00" }, limit: 1 };
    expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 1, unit: "tab" });
    expect(parsed.meta.canonical.clauses[0].schedule).toMatchObject({ when: ["ACM"], offset });
    for (const dosage of [parsed, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))])
      expect(nextDueDoses(dosage, options)).toEqual([`2027-01-01T${clock}:00+00:00`]);
    expect(parsed.input).toBe(source);
  });
});


describe("selected product on a measured repeat", () => {
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC" };
  it("guards only the measured reapplication when the rash persists", () => {
    const source = "Apply 1 g every 2 hours and reapply 30 minutes after swimming if rash persists.";
    const parsed = parsePublicSig(source, undefined);
    for (const dosage of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(dosage);
      const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      const [standing, repeat] = members;
      expect(standing.predicate).toBeUndefined();
      expect(standing.schedule?.recurrence).toMatchObject({ period: 2, periodUnit: "h" });
      expect(standing.schedule?.recurrence?.activityTiming).toBeUndefined();
      expect(repeat.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "g" });
      expect(repeat.asNeeded).not.toBe(true);
      expect(repeat.predicate).toMatchObject({ kind: "state", expected: true, name: "rash persists" });
      expect(repeat.schedule?.recurrence).toMatchObject({ count: 1, activityTiming: [
        { relation: "after", offset: 30, activity: { coding: { code: "20461001" } } }
      ] });
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/if rash persists/iu);
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" })).toContain("ยังมีผื่น");
      // The swim has no timestamp. The extra gram is a supply ceiling only.
      for (const active of [false, true]) {
        const options = { ...query, evaluateCondition: () => active };
        expect(nextDueDoses(dosage, { ...options, limit: 2 })).toEqual([
          "2027-01-01T00:00:00+00:00", "2027-01-01T02:00:00+00:00"
        ]);
        expect(calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 13, unit: "g", quantityKind: "maximum" });
      }
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });

  it.each([
    { first: "Apply sunscreen", repeat: "reapply sunscreen", method: "Reapply sunscreen", thai: "ทากันแดดซ้ำ", guarded: false },
    { first: "Apply sunscreen", repeat: "reapply sunscreen", method: "Reapply sunscreen", thai: "ทากันแดดซ้ำ", guarded: true },
    { first: "Apply sunscreen", repeat: "reapply", method: "Reapply", thai: "ทาซ้ำ", guarded: false },
    { first: "Apply", repeat: "reapply sunscreen", method: "Reapply sunscreen", thai: "ทากันแดดซ้ำ", guarded: true },
    { first: "Apply", repeat: "reapply sunscreen", method: "Reapply sunscreen", thai: "ทากันแดดซ้ำ", guarded: false, comma: true }
  ])("binds a product's measured repetition after $first: $repeat, guard $guarded", fixture => {
    const source = `${fixture.first} 1 g every 2 hours${fixture.comma ? ", " : " and "}${fixture.repeat} 30 minutes after swimming${fixture.guarded ? " only if itchy" : ""}.`;
    const parsed = parsePublicSig(source);
    for (const dosage of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(dosage);
      expect(course.instruction).toBe(source);
      const applications = course.stages.flatMap(stage => stage.administrations);
      expect(applications).toHaveLength(2);
      const [standing, repeat] = applications;
      expect(standing.method).toMatchObject({ text: fixture.first, coding: [{ code: "738991002" }] });
      expect(standing.predicate).toBeUndefined();
      expect(standing.schedule?.recurrence).toMatchObject({ period: 2, periodUnit: "h" });
      expect(standing.schedule?.recurrence?.activityTiming).toBeUndefined();
      expect(repeat.method).toMatchObject({ text: fixture.method, coding: [{ code: "738991002" }] });
      expect(repeat.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "g" });
      expect(repeat.schedule?.recurrence).toMatchObject({ count: 1, activityTiming: [
        { relation: "after", offset: 30, activity: { coding: { code: "20461001" } } }
      ] });
      if (fixture.guarded) expect(repeat.predicate).toMatchObject({ kind: "state", name: "itchy", expected: true });
      else expect(repeat.predicate).toBeUndefined();
      expect(nextDueDoses(dosage, { ...query, limit: 2 })).toEqual([
        "2027-01-01T00:00:00+00:00", "2027-01-01T02:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ ...query, dosage, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 13, unit: "g", quantityKind: "maximum" });
      const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain(`${fixture.method} 1 g topically 30 minutes after swimming`);
      expect(th).toContain(fixture.thai);
      if (fixture.guarded) {
        expect(en).not.toMatch(/only only/iu);
        expect(th.match(/คัน/gu)).toHaveLength(1);
        expect(th).not.toMatch(/itchy|sunscreen/iu);
      }
      expect(th).toContain("หลังว่ายน้ำ 30 นาที");
    }
  });

  it.each([
    { first: "Apply cream 1 g", repeat: "reapply sunscreen", amount: undefined, method: "Reapply sunscreen" },
    { first: "Apply cream 1 g", repeat: "reapply sunscreen 2 g", amount: 2, method: "Reapply sunscreen" },
    { first: "Apply sunscreen 1 g", repeat: "reapply cream", amount: undefined, method: "Reapply" },
    { first: "Apply 1 g vaginally", repeat: "reapply sunscreen", amount: undefined, method: "Reapply sunscreen", route: "16857009" }
  ])("keeps differently qualified administrations outside dose ellipsis: $first and $repeat", fixture => {
    const source = `${fixture.first} every 2 hours and ${fixture.repeat} 30 minutes after swimming.`;
    const parsed = parsePublicSig(source);
    for (const dosage of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const course = importCanonicalCourse(dosage);
      expect(course.instruction).toBe(source);
      const applications = course.stages.flatMap(stage => stage.administrations);
      expect(applications).toHaveLength(2);
      const [standing, second] = applications;
      expect(standing.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "g" });
      if (fixture.route) expect(standing.route?.coding?.[0]?.code).toBe(fixture.route);
      expect(standing.schedule?.recurrence).toMatchObject({ period: 2, periodUnit: "h" });
      expect(standing.schedule?.recurrence?.activityTiming).toBeUndefined();
      expect(second.method?.text).toBe(fixture.method);
      expect(second.amounts?.[0]?.quantity?.value).toBe(fixture.amount);
      expect(second.schedule?.recurrence).toMatchObject({ activityTiming: [{ offset: 30 }] });
      expect(second.schedule?.recurrence?.period).toBeUndefined();
      expect(nextDueDoses(dosage, { ...query, limit: 2 })).toEqual([
        "2027-01-01T00:00:00+00:00", "2027-01-01T02:00:00+00:00"
      ]);
    }
  });

});

describe("selected Activity labels on course boundaries", () => {
  it("retains configured care-review translations and foreign identity through native and fresh wire", () => {
    const source = "Take 1 tablet BID starting on care review";
    const coding = { system: "https://example.test/activity", code: "review" };
    const i18n = { en: "the scheduled care review", th: "การทบทวนการดูแลตามนัด" };
    const options: ParseOptions = { instructionConceptMap: {
      "care review": { code: "care-review", display: "care review", role: AdviceArgumentRole.Activity, coding, i18n }
    } };
    const optionsBefore = JSON.stringify(options);
    const parsed = parsePublicSig(source, options), parsedBefore = JSON.stringify(parsed);
    const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4 };
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect.soft(course.stages).toHaveLength(1);
      expect.soft(course.stages[0].administrations).toHaveLength(1);
      const member = course.stages[0].administrations[0];
      const boundary = member.phaseStart ?? course.stages[0].start;
      expect.soft(boundary).toMatchObject({ anchor: "coded-event", description: "starting on care review",
        contextCode: { text: "care review", coding: [coding], i18n } });
      expect.soft(member.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect.soft(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect.soft(member.schedule?.recurrence?.calendarWindow).toBeUndefined();
      expect.soft(member.onsetDays).toBeUndefined();
      for (const locale of ["en", "th"] as const) {
        const preview = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect.soft(preview.split(i18n[locale])).toHaveLength(2);
        if (locale === "th") expect.soft(preview).not.toContain("care review");
      }
      expect.soft(() => nextDueDoses(input, query)).toThrow(/treatment-start offset|resolve|event/iu);
      expect.soft(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
        .toThrow(/treatment-start offset|resolve|event/iu);
      expect.soft(course.instruction).toBe(source);
      expect.soft(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(options)).toBe(optionsBefore);
    expect(JSON.stringify(parsed)).toBe(parsedBefore);
  });
});


describe("selected activity timing alternatives", () => {
  it.each([
    { id: "mixed", source: "Inhale 2 puffs before exercise or at bedtime",
      expected: [{ anchors: [], activities: [["before", "256235009"]] }, { anchors: ["HS"], activities: [] }] },
    { id: "mixed-reversed", source: "Inhale 2 puffs at bedtime or before exercise",
      expected: [{ anchors: ["HS"], activities: [] }, { anchors: [], activities: [["before", "256235009"]] }] },
    { id: "mixed-reversed-period", source: "Inhale 2 puffs at bedtime or before exercise.",
      expected: [{ anchors: ["HS"], activities: [] }, { anchors: [], activities: [["before", "256235009"]] }] },
    { id: "mixed-period", source: "Inhale 2 puffs before exercise or at bedtime.",
      expected: [{ anchors: [], activities: [["before", "256235009"]] }, { anchors: ["HS"], activities: [] }] },
    { id: "mixed-thai", source: "สูด 2 พัฟ ก่อนออกกำลังกายหรือก่อนนอน",
      expected: [{ anchors: [], activities: [["before", "256235009"]] }, { anchors: ["HS"], activities: [] }] },
    { id: "activity-only", source: "Inhale 2 puffs before exercise or after exercise",
      expected: [{ anchors: [], activities: [["before", "256235009"]] }, { anchors: [], activities: [["after", "256235009"]] }] },
    { id: "clock-control", source: "Inhale 2 puffs in the morning or at bedtime",
      expected: [{ anchors: ["MORN"], activities: [] }, { anchors: ["HS"], activities: [] }] }
  ])("keeps each selected timing branch and requires a choice: $id", ({ source, expected }) => {
    const parsed = parsePublicSig(source), original = JSON.stringify(parsed);
    const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
      timeZone: "UTC", eventClock: { MORN: "08:00", HS: "22:00" }, limit: 1 };
    for (const input of [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
      structuredClone(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members.map(member => member.amounts?.[0].quantity)).toMatchObject([
        { value: 2, unit: "puff" }, { value: 2, unit: "puff" }
      ]);
      expect(members.map(member => ({
        anchors: member.schedule?.recurrence?.anchors ?? [],
        activities: member.schedule?.recurrence?.activityTiming?.map(item => [item.relation, item.activity.coding?.code]) ?? []
      }))).toEqual(expected);
      expect(members.every(member => Boolean(member.choice?.groupId && member.choice?.branchId))).toBe(true);
      expect(new Set(members.map(member => member.choice!.groupId)).size).toBe(1);
      expect(new Set(members.map(member => member.choice!.branchId)).size).toBe(2);
      expect(() => nextDueDoses(input, query)).toThrow(/alternativeChoices/);
      for (const member of members) {
        const choice = member.choice!, anchor = member.schedule?.recurrence?.anchors?.[0];
        expect(nextDueDoses(input, { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } }))
          .toEqual(anchor ? ["2027-01-01T" + (anchor === "MORN" ? "08" : "22") + ":00:00+00:00"] : []);
      }
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(english).toContain(" or ");
      expect(thai).toContain("หรือ");
      const beforeExerciseCount = expected.flatMap(branch => branch.activities).filter(([relation]) => relation === "before").length;
      expect(english.split("before exercise")).toHaveLength(beforeExerciseCount + 1);
      expect(thai.split("ก่อนออกกำลังกาย")).toHaveLength(beforeExerciseCount + 1);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});


describe("complete alternate cadence before a guarded follow-up", () => {
  it.each(["every other breakfast", "every 8 hours"])("keeps the standing guard across %s", cadence => {
    const source = `Take 2 tablets ${cadence} if pulse < 60, then take 1 tablet 7 days after the first dose for severe pain.`;
    const parsed = parsePublicSig(source), snapshot = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const [member] = course.stages[0].administrations;
      expect(course.stages.flatMap(stage => stage.administrations)).toHaveLength(1);
      expect(member.amounts).toMatchObject([{ quantity: { value: 2, unit: "tab" } }]);
      expect(member.predicate).toMatchObject({ kind: "measurement", name: "pulse", operation: "lt", value: 60 });
      expect(member.schedule?.recurrence).toMatchObject(cadence === "every other breakfast"
        ? { period: 2, periodUnit: "d", anchors: ["CM"] } : { period: 8, periodUnit: "h" });
      const graph = member.syntax?.instructionGraph;
      const followUp = graph?.actions.find(action => action.args.some(arg => arg.conceptId === "after-first-administration"));
      expect(followUp?.args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: 1, unit: "tab" } }),
        expect.objectContaining({ role: AdviceArgumentRole.Time, conceptId: "after-first-administration",
          quantity: { value: 7, unit: "d" } })
      ]));
      const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-03T00:00:00Z",
        timeZone: "UTC", eventClock: { CM: "08:00" }, limit: 2 };
      expect(nextDueDoses(input, { ...query, evaluateCondition: () => false })).toEqual([]);
      expect(nextDueDoses(input, { ...query, evaluateCondition: () => true })).toHaveLength(2);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(snapshot);
  });
});

describe("selected Activity identity with a course-end clock", () => {
  it.each(["", " at 10 am"])("keeps the configured event and authored clock%s", clock => {
    const source = `Take 1 tablet daily until physiotherapy${clock}`;
    const coding = { system: "https://example.test/procedures", code: "physiotherapy" };
    const i18n = { en: "physiotherapy", th: "กายภาพบำบัด" };
    const options: ParseOptions = { instructionConceptMap: {
      physiotherapy: { role: AdviceArgumentRole.Activity, display: "physiotherapy", coding, i18n }
    } };
    const optionsBefore = JSON.stringify(options), parsed = parsePublicSig(source, options), snapshot = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const [member] = course.stages[0].administrations;
      expect(member.phaseEnd).toMatchObject({ anchor: "coded-event", description: `until physiotherapy${clock}`,
        contextCode: { text: `physiotherapy${clock}`, coding: [coding] } });
      if (clock) {
        expect(member.phaseEnd?.contextCode?.i18n).toBeUndefined();
        expect(member.phaseEnd?.contextCode?.coding?.[0]).toMatchObject({ display: "physiotherapy", i18n });
      } else expect(member.phaseEnd?.contextCode?.i18n).toEqual(i18n);
      expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
      if (clock) for (const locale of ["en", "th"]) {
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toMatch(/10(?::00)?\s*am/iu);
      }
      expect(() => nextDueDoses(input, { orderedAt: "2027-01-01T00:00:00Z",
        from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 })).toThrow(/treatment-start offset|resolve|event/iu);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(options)).toBe(optionsBefore);
    expect(JSON.stringify(parsed)).toBe(snapshot);
  });
});


describe("FULL6201939459 selected event boundary ownership", () => {
  it.each(["exercise", "the exercise"])("keeps the end of %s unresolved without inventing continuation", nominal => {
    const source = `Take 1 tablet daily until the end of ${nominal}`;
    const parsed = parsePublicSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const [member] = course.stages[0].administrations;
      expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(member.phaseEnd).toMatchObject({ anchor: "unresolved", description: `until the end of ${nominal}` });
      expect(member.phaseEnd?.contextCode).toBeUndefined();
      expect(() => nextDueDoses(input, { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
        timeZone: "UTC", limit: 3 })).toThrow(/treatment-start offset|resolve|event/iu);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each(["", " at 10 am"])("keeps the configured start event and its clock%s", clock => {
    const source = `Take 1 tablet every 6 hours starting at physiotherapy${clock}`;
    const coding = { system: "https://example.test/procedures", code: "physiotherapy" };
    const labels = { en: "physiotherapy", th: "กายภาพบำบัด" };
    const options: ParseOptions = { instructionConceptMap: {
      physiotherapy: { role: AdviceArgumentRole.Activity, display: "physiotherapy", coding, i18n: labels }
    } };
    const optionsBefore = JSON.stringify(options), parsed = parsePublicSig(source, options), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const stage = course.stages[0], [member] = stage.administrations;
      expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(member.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
      expect(stage.start).toMatchObject({ anchor: "coded-event", description: `starting at physiotherapy${clock}`,
        contextCode: { text: `physiotherapy${clock}`, coding: [coding] } });
      if (clock) {
        expect(stage.start?.contextCode?.i18n).toBeUndefined();
        expect(stage.start?.contextCode?.coding?.[0]).toMatchObject({ display: "physiotherapy", i18n: labels });
        for (const locale of ["en", "th"]) expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toContain("physiotherapy at 10 am");
      } else expect(stage.start?.contextCode?.i18n).toEqual(labels);
      expect(() => nextDueDoses(input, { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
        timeZone: "UTC", limit: 3 })).toThrow(/treatment-start offset|resolve|event/iu);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(options)).toBe(optionsBefore);
    expect(JSON.stringify(parsed)).toBe(original);
  });
});


describe("item FHIR preserves selected Activity course boundaries", () => {
  it.each(["Start", "End"] as const)("retains the event course %s without inventing a date", edge => {
    const source = edge === "Start"
      ? "Take 1 tablet every 6 hours starting at physiotherapy at 10 am"
      : "Take 1 tablet daily until physiotherapy at 10 am";
    const options: ParseOptions = { instructionConceptMap: {
      physiotherapy: { role: AdviceArgumentRole.Activity, display: "physiotherapy",
        coding: { system: "https://example.test/procedures", code: "physiotherapy" },
        i18n: { en: "physiotherapy", th: "กายภาพบำบัด" } }
    } };
    const parsed = parsePublicSig(source, options), original = JSON.stringify(parsed);
    expect(parsed.items).toHaveLength(1);
    const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2,
      frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } } };
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext)), JSON.parse(JSON.stringify(parsed.items[0].fhir))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const stage = course.stages[0], member = stage.administrations[0];
      expect(course.stages.flatMap(value => value.administrations)).toHaveLength(1);
      expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(member.schedule?.recurrence).toMatchObject(edge === "Start"
        ? { period: 6, periodUnit: "h" } : { frequency: 1, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
      expect(edge === "Start" ? stage.start ?? member.phaseStart : member.phaseEnd).toMatchObject({
        anchor: "coded-event", contextCode: { text: "physiotherapy at 10 am",
          coding: [{ system: "https://example.test/procedures", code: "physiotherapy" }] }
      });
      for (const locale of ["en", "th"]) expect(formatSig(input, "long", { locale, realizationMode: "normalized" }))
        .toContain("physiotherapy at 10 am");
      expect(() => nextDueDoses(input, query)).toThrow(/treatment-start offset|resolve|event/iu);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
        .toThrow(/treatment-start offset|resolve|event/iu);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});


describe("qualified Event offsets retain approximation", () => {
  const options: ParseOptions = { instructionConceptMap: {
    "care review": { code: "care-review", display: "care review", role: AdviceArgumentRole.Activity,
      coding: { system: "https://example.test/activity", code: "review" } }
  } };
  it.each([
    { source: "Take 1 tablet about 30 minutes before showering BID", phrase: "about 30 minutes before showering" },
    { source: "Take 1 tablet approximately 1 hour after showering BID", phrase: "approximately 1 hour after showering" },
    { source: "Take 1 tablet approx. 30 minutes before dialysis BID", phrase: "approx. 30 minutes before dialysis" },
    { source: "Take 1 tablet ~30 minutes before care review BID", phrase: "~30 minutes before care review", options },
    { source: "รับประทาน 1 เม็ด ประมาณ 30 นาที ก่อนฟอกไต วันละ 2 ครั้ง", phrase: "ประมาณ 30 นาที ก่อนฟอกไต" },
    { source: "รับประทาน 1 เม็ด ประมาณ 1 ชั่วโมง หลังฟอกไต วันละ 2 ครั้ง", phrase: "ประมาณ 1 ชั่วโมง หลังฟอกไต" },
    { source: "Take 1 tablet about 30 minutes before food BID", phrase: "about 30 minutes before food" },
    { source: "รับประทาน 1 เม็ด ประมาณ 30 นาที ก่อนอาหาร วันละ 2 ครั้ง", phrase: "ประมาณ 30 นาที ก่อนอาหาร" },
    { source: "Take 1 tablet about 30 minutes before unlisted care BID", phrase: "about 30 minutes before unlisted care" }
  ])("retains the complete qualified offset without inventing an exact timing: $source", fixture => {
    const parsed = parsePublicSig(fixture.source, fixture.options), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages.flatMap(stage => stage.administrations)).toHaveLength(1);
      const member = course.stages[0].administrations[0], row = projectCanonicalCourse(course).fhir[0];
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row.timing?.repeat?.boundsDuration).toBeUndefined();
      expect(row.asNeededBoolean).not.toBe(true);
      expect(member.courseLength).toBeUndefined();
      expect(member.schedule).toBeUndefined();
      const recurrence = member.provisionalSchedule?.recurrence;
      expect(recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(recurrence?.activityTiming).toBeUndefined();
      expect(recurrence?.anchors ?? []).toEqual([]);
      expect(recurrence?.offset).toBeUndefined();
      expect(recurrence?.offsetMin).toBeUndefined();
      expect(recurrence?.offsetMax).toBeUndefined();
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
        expect(text.split(fixture.phrase)).toHaveLength(2);
      }
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});

describe("relative dose execution boundaries", () => {
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC" };
  const initial = () => parsePublicSig("Take 2 tablets once, then take 1 tablet 7 days after the first dose.")
    .meta.canonical.course!.stages[0].administrations[0];

  it("retains an entire subsequent phase without starting it before its unresolved predecessor", () => {
    const source = "Take 2 tablets once, then take 1 tablet 7 days after the first dose twice daily; then take 2 tablets daily for 5 days";
    const result = parsePublicSig(source);
    for (const input of [result.meta.canonical.course!, JSON.parse(JSON.stringify(result.fhir)),
      JSON.parse(JSON.stringify(result.fhirNext))]) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      const [first, later] = course.stages.map(stage => stage.administrations[0]);
      expect(first.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(first.schedule?.recurrence?.count).toBe(1);
      expect(first.syntax?.instructionGraph?.actions).toContainEqual(expect.objectContaining({
        args: expect.arrayContaining([
          expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: 1, unit: "tab" } }),
          expect.objectContaining({ role: AdviceArgumentRole.Time, conceptId: "after-first-administration",
            quantity: { value: 7, unit: "d" } })
        ])
      }));
      expect(later.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(later.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      const length = later.schedule?.recurrence?.courseLength;
      expect(length?.value).toBe(5);
      // Native duration units are codes. Wire measures also retain the display unit.
      expect(length?.code ?? length?.unit).toBe("d");
      expect(() => nextDueDoses(input, { ...query, limit: 4 }))
        .toThrowError(expect.objectContaining({ code: "timing-required", message: expect.stringContaining("dependent treatment stage") }));
      expectUnresolvedFollowUp(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 14, durationUnit: "d" }));
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("keeps a treatment-anchored successor independent of the unresolved follow-up", () => {
    const later = { kind: "administration" as const, amounts: [{ quantity: { value: 3, unit: "tab" } }],
      schedule: { recurrence: { count: 1, clocks: ["08:00:00"] } } };
    const course = { kind: "course" as const, stages: [
      { administrations: [initial()] },
      { start: { anchor: "treatment-start" as const, displacement: { value: 2, unit: "d" } }, administrations: [later] }
    ] };
    expect(nextDueDoses(course, { ...query, limit: 3 })).toEqual([
      "2027-01-01T00:00:00+00:00", "2027-01-03T08:00:00+00:00"
    ]);
    expectUnresolvedFollowUp(() => calculateTotalUnits({ dosage: course, ...query, durationValue: 14, durationUnit: "d" }));
  });

  it("excludes an unselected review-only branch before calculating an exact total", () => {
    const reference = initial();
    const course = { kind: "course" as const, stages: [{ administrations: [
      { ...reference, choice: { groupId: "therapy", branchId: "relative" } },
      { kind: "administration" as const, amounts: [{ quantity: { value: 3, unit: "tab" } }],
        schedule: { recurrence: { count: 1 } }, choice: { groupId: "therapy", branchId: "single" } }
    ] }] };
    const options = { dosage: course, ...query, durationValue: 14, durationUnit: "d" as const };
    expect(calculateTotalUnits({ ...options, alternativeChoices: { therapy: "single" } }))
      .toMatchObject({ totalUnits: 3, unit: "tab", quantityKind: "scheduled" });
    expectUnresolvedFollowUp(() => calculateTotalUnits({ ...options, alternativeChoices: { therapy: "relative" } }));
  });


  it("carries an explicit clinical resolution through edited canonical and legacy wire courses", () => {
    const source = "Take 2 tablets once, then take 1 tablet 7 days after the first dose.";
    const result = parsePublicSig(source);
    const json = <T>(value: T): T => JSON.parse(JSON.stringify(value));
    // Earlier wire graphs retained the typed Amount and Time but did not
    // carry a review-status element. Absence alone cannot clear this dose.
    const legacy = <T>(value: T): T => JSON.parse(JSON.stringify(value, (key, item) =>
      key === "extension" && Array.isArray(item)
        ? item.filter(field => field.url !== "unresolvedFollowUpDose") : item));
    const units = (course: ReturnType<typeof importCanonicalCourse>) =>
      calculateTotalUnits({ dosage: course, ...query, durationValue: 14, durationUnit: "d" });
    for (const input of [result.meta.canonical.course!, json(result.fhir), json(result.fhirNext),
        legacy(result.fhir), legacy(result.fhirNext)]) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.unresolvedFollowUpDose).toBe(true);
      expectUnresolvedFollowUp(() => units(course));
      // A clinician replaces this regimen with one scheduled 3-tablet
      // administration. Keep the old typed source as immutable evidence.
      const edited = json(course);
      const current = edited.stages[0].administrations[0];
      current.amounts![0].quantity!.value = 3;
      delete current.unresolvedFollowUpDose;
      expect(units(edited)).toMatchObject({ totalUnits: 3, unit: "tab" });
      const saved = JSON.stringify(edited);
      const projected = projectCanonicalCourse(edited);
      expect(JSON.stringify(edited)).toBe(saved);
      for (const wire of [json(projected.fhir), json(projected.fhirNext)]) {
        const reopened = importCanonicalCourse(wire);
        const one = reopened.stages[0].administrations[0];
        expect(one.unresolvedFollowUpDose).toBeUndefined();
        expect(one.syntax?.instructionGraph?.primaryOwnership?.unresolvedFollowUpDose).toBe(false);
        expect(one.syntax?.instructionGraph?.actions).toContainEqual(expect.objectContaining({
          args: expect.arrayContaining([
            expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: 1, unit: "tab" } }),
            expect.objectContaining({ role: AdviceArgumentRole.Time, conceptId: "after-first-administration" })
          ])
        }));
        expect(units(reopened)).toMatchObject({ totalUnits: 3, unit: "tab" });
        expect(nextDueDoses(wire, { ...query, limit: 3 })).toEqual(["2027-01-01T00:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: wire, ...query, durationValue: 14, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 3, unit: "tab" });
        one.unresolvedFollowUpDose = true;
        const restored = projectCanonicalCourse(reopened);
        for (const next of [json(restored.fhir), json(restored.fhirNext)]) {
          const marked = importCanonicalCourse(next);
          expect(marked.stages[0].administrations[0].syntax?.instructionGraph?.primaryOwnership?.unresolvedFollowUpDose)
            .toBe(true);
          expectUnresolvedFollowUp(() => units(marked));
        }
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});
