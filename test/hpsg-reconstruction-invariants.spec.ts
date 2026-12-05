import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, calculateTotalUnits, formatSig, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, projectCanonicalCourse, toFhirR5Dosages, type ParseOptions
} from "../src";

const schedule = {
  orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
  frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } },
  eventClock: { C: "13:15", CM: "08:00", PC: "17:45", HS: "21:00" }
};

function publicViews(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!,
    JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
    JSON.parse(JSON.stringify(parsed.fhirNext))];
}

function assertDailyTablet(input: ReturnType<typeof publicViews>[number], source: string) {
  const course = importCanonicalCourse(input);
  const members = course.stages.flatMap(stage => stage.administrations);
  expect(members).toHaveLength(1);
  expect(members[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
  expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
  expect(members[0].schedule?.recurrence?.anchors ?? []).toEqual([]);
  expect(members[0].choice).toBeUndefined();
  expect(course.instruction).toBe(source);
  return members[0];
}

function assertIndependentDailyExecution(input: ReturnType<typeof publicViews>[number]) {
  const due = nextDueDosesDetailed(input, { ...schedule, limit: 2 });
  expect(due.map(dose => dose.time)).toEqual([
    "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
  ]);
  expect(due.every(dose => dose.administration.amounts?.[0]?.quantity?.value === 1)).toBe(true);
  expect(due.every(dose => !dose.origins.some(origin => origin.kind === "anchor"))).toBe(true);
  expect(calculateTotalUnits({ dosage: input, ...schedule, durationValue: 2, durationUnit: "d" }))
    .toMatchObject({ totalUnits: 2, unit: "tab", quantityKind: "scheduled" });
}

describe("HPSG reconstruction: independent event ownership invariants", () => {
  it.each([
    { locale: "en", prefix: "Take 1 tablet daily with ", pairs: [
      { nominal: "food or milk", codes: ["255620007", "70813002"], en: "food or milk", th: "อาหารหรือนม" },
      { nominal: "milk or food", codes: ["70813002", "255620007"], en: "milk or food", th: "นมหรืออาหาร" }
    ] },
    { locale: "th", prefix: "รับประทาน 1 เม็ด วันละครั้ง พร้อม", pairs: [
      { nominal: "อาหารหรือนม", codes: ["255620007", "70813002"], en: "food or milk", th: "อาหารหรือนม" },
      { nominal: "นมหรืออาหาร", codes: ["70813002", "255620007"], en: "milk or food", th: "นมหรืออาหาร" }
    ] }
  ])("reversing accompaniment members preserves the daily prescription in $locale", fixture => {
    for (const pair of fixture.pairs) {
      const source = fixture.prefix + pair.nominal;
      const parsed = parseSig(source, { locale: fixture.locale });
      const argument = parsed.meta.canonical.clauses.flatMap(clause => clause.additionalInstructions ?? [])
        .flatMap(instruction => instruction.frames ?? []).flatMap(frame => frame.args)
        .find(value => value.role === AdviceArgumentRole.Substance && value.relation === "with");
      expect(argument?.components?.filter(component => component.role === "head")
        .map(component => component.coding?.code)).toEqual(pair.codes);
      expect(argument?.span).toEqual({ start: source.indexOf(pair.nominal), end: source.length });
      expect(source.slice(argument!.span!.start, argument!.span!.end)).toBe(pair.nominal);

      for (const input of publicViews(parsed)) {
        assertDailyTablet(input, source);
        const rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
        expect(rows).toHaveLength(1);
        expect(rows[0].site).toBeUndefined();
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase())
          .toContain(pair.en);
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(pair.th);
        assertIndependentDailyExecution(input);
      }
    }
  });

  const clinicMeal: ParseOptions = { instructionConceptMap: {
    "clinic meal": { code: "clinic-meal", display: "clinic meal", role: AdviceArgumentRole.MealState,
      i18n: { th: "อาหารของคลินิก" } }
  } };
  it.each([
    { nominal: "a light meal", options: undefined },
    { nominal: "the clinic meal", options: clinicMeal }
  ])("neither order promotes part of a qualified event choice: $nominal", fixture => {
    for (const phrase of [
      "before " + fixture.nominal + " or at bedtime",
      "at bedtime or before " + fixture.nominal
    ]) {
      const source = "Take 1 tablet daily " + phrase, parsed = parseSig(source, fixture.options);
      for (const input of publicViews(parsed)) {
        const member = assertDailyTablet(input, source);
        expect(member.schedule?.recurrence?.offset).toBeUndefined();
        expect(member.schedule?.recurrence?.offsetMin).toBeUndefined();
        expect(member.schedule?.recurrence?.offsetMax).toBeUndefined();
        for (const locale of ["en", "th"]) {
          const preview = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
          expect(preview.split(phrase)).toHaveLength(2);
        }
        assertIndependentDailyExecution(input);
      }
    }
  });

  it.each(["With or after food", "After or with food"])(
    "shared governor alternatives remain advice rather than a definite meal clock: %s", phrase => {
      const source = "Take 1 tablet daily. " + phrase, parsed = parseSig(source);
      for (const input of publicViews(parsed)) {
        assertDailyTablet(input, source);
        const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
        const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(english).toMatch(/(?:with or after|after or with) (?:food|meals)/u);
        expect(thai).toMatch(/(?:พร้อมหรือหลัง|หลังหรือพร้อม)อาหาร/u);
        assertIndependentDailyExecution(input);
      }
    }
  );

  it.each([
    { tail: ", at 08:00", clock: true, prn: false },
    { tail: ", as needed for pain", clock: false, prn: true }
  ])("a separate cadence or PRN constituent keeps the selected accompaniment: $tail", fixture => {
    const source = "Take 1 tablet daily with food or milk" + fixture.tail, parsed = parseSig(source);
    for (const input of publicViews(parsed)) {
      const member = assertDailyTablet(input, source);
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.site).toBeUndefined();
      expect(member.asNeeded === true).toBe(fixture.prn);
      if (fixture.clock) {
        expect(row.timing?.repeat?.timeOfDay).toEqual(["08:00:00"]);
        const due = nextDueDosesDetailed(input, { ...schedule, limit: 1 });
        expect(due.map(dose => dose.time)).toEqual(["2027-01-01T08:00:00+00:00"]);
      } else {
        expect(row.asNeededFor?.[0]).toMatchObject({ coding: [{ code: "22253000" }] });
      }
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("food or milk");
      expect(th).toContain("อาหารหรือนม");
      if (fixture.prn) expect(en).toContain("as needed for pain");
    }
  });

  it("adding an independent eye regimen preserves the first dose, site and event attachment", () => {
    const first = "Instill 1 drop in the left eye before breakfast daily";
    for (const source of [first, first + "; instill 2 drops in the right eye at bedtime daily"]) {
      const parsed = parseSig(source), combined = source !== first;
      for (const input of publicViews(parsed)) {
        const course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
        expect(rows).toHaveLength(combined ? 2 : 1);
        expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "drop" });
        expect(rows[0].site?.coding?.[0]?.code).toBe("1290031003");
        expect(rows[0].timing?.repeat?.when).toEqual(["ACM"]);
        if (combined) {
          expect(rows[1].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 2, unit: "drop" });
          expect(rows[1].site?.coding?.[0]?.code).toBe("1290032005");
          expect(rows[1].timing?.repeat?.when).toEqual(["HS"]);
        }
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(en).toContain("left eye");
        expect(th).toContain("ตาซ้าย");
        if (combined) {
          expect(en).toContain("right eye");
          expect(th).toContain("ตาขวา");
        }
        expect(course.instruction).toBe(source);
      }
    }
  });

  it("negative meal-state advice cannot become affirmative meal timing", () => {
    const source = "Take 1 tablet daily; do not take on an empty stomach", parsed = parseSig(source);
    const frames = parsed.meta.canonical.clauses.flatMap(clause => clause.additionalInstructions ?? [])
      .flatMap(instruction => instruction.frames ?? []);
    expect(frames).toContainEqual(expect.objectContaining({
      polarity: "negate", args: expect.arrayContaining([
        expect.objectContaining({ role: AdviceArgumentRole.MealState, conceptId: "empty_stomach" })
      ])
    }));
    for (const input of publicViews(parsed)) {
      assertDailyTablet(input, source);
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.additionalInstruction?.flatMap(instruction => instruction.coding ?? [])
        .some(coding => coding.code === "717154004")).not.toBe(true);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      expect(en).toMatch(/do not take[^.]*empty stomach/u);
      assertIndependentDailyExecution(input);
    }
  });
});
