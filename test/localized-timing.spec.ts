import { describe, expect, it } from "vitest";
import { filterLocalizedWhenEvents } from "../src/localized-timing";
import { EventTiming, FhirPeriodUnit, type FhirR6DosageInstruction } from "../src/types";
import { timingCodingFromSig, FHIR_GTS_TIMING_SYSTEM, SIG_TIMING_SHORTHAND_SYSTEM } from "../src/timing-summary";
import { parseSig, toDosageDetails, toFhirR5Dosages, formatSig, nextDueDoses, importCanonicalCourse } from "../src";
import { getTimingClockWindow, getTimingEventWindow } from "../src/fhir";
import { findMedicationDateListSpans, parseMedicationDateListAt } from "../src/date-interpretation";

describe("filterLocalizedWhenEvents", () => {
  it("keeps generic meal markers unless all three specific meal timings exist", () => {
    expect(
      filterLocalizedWhenEvents({
        when: [EventTiming["After Meal"], EventTiming["After Breakfast"], EventTiming["After Lunch"]]
      })
    ).toEqual([EventTiming["After Meal"], EventTiming["After Breakfast"], EventTiming["After Lunch"]]);

    expect(
      filterLocalizedWhenEvents({
        when: [EventTiming["Before Meal"], EventTiming["Before Breakfast"], EventTiming["Before Dinner"]]
      })
    ).toEqual([EventTiming["Before Meal"], EventTiming["Before Breakfast"], EventTiming["Before Dinner"]]);

    expect(
      filterLocalizedWhenEvents({
        when: [EventTiming.Meal, EventTiming.Breakfast, EventTiming.Dinner]
      })
    ).toEqual([EventTiming.Meal, EventTiming.Breakfast, EventTiming.Dinner]);
  });

  it("drops generic meal markers when breakfast, lunch, and dinner variants are all present", () => {
    expect(
      filterLocalizedWhenEvents({
        when: [
          EventTiming["After Meal"],
          EventTiming["After Breakfast"],
          EventTiming["After Lunch"],
          EventTiming["After Dinner"]
        ]
      })
    ).toEqual([
      EventTiming["After Breakfast"],
      EventTiming["After Lunch"],
      EventTiming["After Dinner"]
    ]);

    expect(
      filterLocalizedWhenEvents({
        when: [
          EventTiming["Before Meal"],
          EventTiming["Before Breakfast"],
          EventTiming["Before Lunch"],
          EventTiming["Before Dinner"]
        ]
      })
    ).toEqual([
      EventTiming["Before Breakfast"],
      EventTiming["Before Lunch"],
      EventTiming["Before Dinner"]
    ]);

    expect(
      filterLocalizedWhenEvents({
        when: [EventTiming.Meal, EventTiming.Breakfast, EventTiming.Lunch, EventTiming.Dinner]
      })
    ).toEqual([EventTiming.Breakfast, EventTiming.Lunch, EventTiming.Dinner]);
  });
});

describe("focused review complete timing identity", () => {
  it("retains the breakfast anchor beside a local daily shorthand identity", () => {
    const parsed = parseSig("Take 1 tablet QD after breakfast");
    for (const dosage of [parsed.fhir[0], parsed.fhirNext.step[0].component[0]]) {
      expect(dosage.timing?.repeat?.when).toContain(EventTiming["After Breakfast"]);
      expect(dosage.timing?.code?.coding).toContainEqual({ system: SIG_TIMING_SHORTHAND_SYSTEM, code: "QD" });
    }
    expect(timingCodingFromSig("QD", { when: [EventTiming["After Breakfast"]] }))
      .toEqual({ system: SIG_TIMING_SHORTHAND_SYSTEM, code: "QD" });
  });

  it("keeps unrestricted daily and exactly matching bedtime identities standard", () => {
    expect(timingCodingFromSig("QD")).toEqual({ system: FHIR_GTS_TIMING_SYSTEM, code: "QD" });
    expect(timingCodingFromSig("BED", { when: [EventTiming["Before Sleep"]] }))
      .toEqual({ system: FHIR_GTS_TIMING_SYSTEM, code: "BED" });
  });
});


describe("focused review prepared date grammar", () => {
  it("retains date values and source spans on repeated scans and anchored reads", () => {
    const source = "Take 1 tablet on January 5, 2026 and January 6, 2026";
    for (let pass = 0; pass < 2; pass++) {
      const spans = findMedicationDateListSpans(source);
      expect(spans).toHaveLength(1);
      expect(spans[0].events.map(event => event.isoDate)).toEqual(["2026-01-05", "2026-01-06"]);
      expect(source.slice(spans[0].start, spans[0].end)).toBe(spans[0].sourceText);
      expect(parseMedicationDateListAt(source, source.indexOf("on "))?.events)
        .toEqual(spans[0].events);
      expect(parseMedicationDateListAt("2026-01-05", 0)?.events[0].isoDate).toBe("2026-01-05");
      expect(parseMedicationDateListAt("January 5, 2026 and January 6, 2026", 0, undefined, true)?.events)
        .toEqual(spans[0].events);
    }
  });
});


describe("restricted generated timing identity", () => {
  it("keeps authored calendar dates beside a local AM identity", () => {
    const parsed = parseSig("Take 1 tablet AM on January 5, 2026 and January 7, 2026");
    const dates = ["2026-01-05", "2026-01-07"];
    expect(parsed.meta.canonical.course!.stages[0].administrations[0].schedule?.explicitEvents).toEqual(dates);
    for (const dosage of [parsed.fhir[0], parsed.fhirNext.step[0].component[0]]) {
      expect(dosage.timing?.event).toEqual(dates);
      expect(dosage.timing?.code).toEqual({
        coding: [{ system: SIG_TIMING_SHORTHAND_SYSTEM, code: "AM" }], text: "AM"
      });
    }
  });

  it.each([
    { source: "Take 1 tablet q3h while awake.", field: "eventWindow" as const,
      window: { start: EventTiming.Wake, end: EventTiming["Before Sleep"] }, read: getTimingEventWindow },
    { source: "Take 1 tablet q3h from 07:00 to 19:00 for 7 days.", field: "clockWindow" as const,
      window: { start: "07:00:00", end: "19:00:00", endInclusive: true }, read: getTimingClockWindow }
  ])("retains the restricting window beside local Q3H: $source", fixture => {
    const parsed = parseSig(fixture.source);
    expect(parsed.meta.canonical.course!.stages[0].administrations[0].schedule?.recurrence?.[fixture.field])
      .toEqual(fixture.window);
    for (const dosage of [parsed.fhir[0], parsed.fhirNext.step[0].component[0]]) {
      expect(fixture.read(dosage.timing?.repeat)).toEqual(fixture.window);
      expect(dosage.timing?.code).toEqual({
        coding: [{ system: SIG_TIMING_SHORTHAND_SYSTEM, code: "Q3H" }], text: "Q3H"
      });
    }
  });

  it.each([
    ["Take 1 tablet AM", "AM"],
    ["Take 1 tablet q3h", "Q3H"],
    ["Take 1 tablet q3h for 7 days", "Q3H"]
  ])("keeps unrestricted timing or course bounds alone standard: %s", (source, code) => {
    const parsed = parseSig(source);
    for (const dosage of [parsed.fhir[0], parsed.fhirNext.step[0].component[0]]) {
      expect(dosage.timing?.code?.coding).toEqual([{ system: FHIR_GTS_TIMING_SYSTEM, code }]);
    }
  });

  it("preserves an independently authored standard coding with explicit dates", () => {
    const code = { coding: [{ system: FHIR_GTS_TIMING_SYSTEM, code: "QD" }], text: "Clinician-authored daily code" };
    const input = { timing: { code, event: ["2026-01-05", "2026-01-07"],
      repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } } };
    const before = structuredClone(input);
    const r6 = toDosageDetails([input]);
    expect(r6.step[0].component[0].timing?.code).toEqual(code);
    expect(toFhirR5Dosages(r6)[0].timing?.code).toEqual(code);
    expect(input).toEqual(before);
  });
});


describe("signed exact event offset realization", () => {
  it.each([
    { event: EventTiming.Noon, offset: -30, en: "30 minutes before noon", th: "ก่อนเที่ยง 30 นาที", clock: "11:30:00" },
    { event: EventTiming.Noon, offset: 30, en: "30 minutes after noon", th: "หลังเที่ยง 30 นาที", clock: "12:30:00" },
    { event: EventTiming["Before Breakfast"], offset: -30, en: "30 minutes after breakfast", th: "หลังอาหารเช้า 30 นาที", clock: "08:30:00" },
    { event: EventTiming["Before Breakfast"], offset: 30, en: "30 minutes before breakfast", th: "ก่อนอาหารเช้า 30 นาที", clock: "07:30:00" },
    { event: EventTiming.Breakfast, offset: -30, en: "30 minutes before breakfast", th: "ก่อนอาหารเช้า 30 นาที", clock: "07:30:00" },
    { event: EventTiming.Breakfast, offset: 30, en: "30 minutes after breakfast", th: "หลังอาหารเช้า 30 นาที", clock: "08:30:00" },
    { event: EventTiming.Noon, offset: 0, en: "at noon", th: "ตอนเที่ยง", clock: "12:00:00" },
    { event: EventTiming["Before Breakfast"], offset: 0, en: "immediately before breakfast", th: "ก่อนอาหารเช้าทันที", clock: "08:00:00" },
    { event: EventTiming.Breakfast, offset: 0, en: "with breakfast", th: "พร้อมอาหารเช้า", clock: "08:00:00" },
    { event: EventTiming.Noon, offset: -0.5, en: "30 seconds before noon", th: "ก่อนเที่ยง 30 วินาที", clock: "11:59:30" },
  ])("keeps $event offset $offset faithful in execution and both locale previews", fixture => {
    const url = "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-exact";
    const source: FhirR6DosageInstruction = { step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, when: [fixture.event],
        extension: [{ url, ...(Number.isInteger(fixture.offset) ? { valueInteger: fixture.offset } : { valueDecimal: fixture.offset }) }] } }
    }] }] };
    const before = JSON.stringify(source);
    const rows = toFhirR5Dosages(source);
    for (const input of [source, rows]) {
      expect(formatSig(input, "long", { locale: "en" })).toContain(fixture.en);
      expect(formatSig(input, "long", { locale: "th" })).toContain(fixture.th);
      expect(nextDueDoses(input, { from: "2026-01-05T00:00:00Z", orderedAt: "2026-01-05T00:00:00Z",
        timeZone: "UTC", limit: 1, eventClock: { NOON: "12:00", CM: "08:00" } })).toEqual(["2026-01-05T" + fixture.clock + "+00:00"]);
    }
    const projected = toDosageDetails(rows).step?.[0].component?.[0].timing?.repeat;
    for (const repeat of [rows[0].timing?.repeat, projected]) {
      const retainedOffset = repeat?.extension?.find(x => x.url === url);
      if (fixture.offset < 0 || !Number.isInteger(fixture.offset) || fixture.event === EventTiming.Breakfast) {
        expect(repeat?.offset).toBeUndefined();
        expect(retainedOffset).toMatchObject(Number.isInteger(fixture.offset)
          ? { valueInteger: fixture.offset } : { valueDecimal: fixture.offset });
      } else {
        expect(repeat?.offset).toBe(fixture.offset);
      }
    }
    expect(JSON.stringify(source)).toBe(before);
  });
});

describe("grouped meal offsets retain every meal anchor", () => {
  const exactUrl = "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-exact";
  const minUrl = "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-min";
  const maxUrl = "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-max";
  const beforeMeals = [EventTiming["Before Breakfast"], EventTiming["Before Dinner"]];
  it.each([
    { name: "positive before-meal offset", when: beforeMeals, offset: { offset: 30 },
      en: "30 minutes before breakfast and dinner", th: "ก่อนอาหารเช้า และเย็น 30 นาที" },
    { name: "negative before-meal offset", when: beforeMeals,
      offset: { extension: [{ url: exactUrl, valueInteger: -30 }] },
      en: "30 minutes after breakfast and dinner", th: "หลังอาหารเช้า และเย็น 30 นาที" },
    { name: "neutral meal offset", when: [EventTiming.Breakfast, EventTiming.Dinner],
      offset: { extension: [{ url: exactUrl, valueInteger: 30 }] },
      en: "30 minutes after breakfast and dinner", th: "หลังอาหารเช้า และเย็น 30 นาที" },
    { name: "no offset", when: beforeMeals, offset: {},
      en: "before breakfast and dinner", th: "ก่อนอาหารเช้า และเย็น" },
    { name: "bounded before-meal offset", when: beforeMeals,
      offset: { extension: [{ url: minUrl, valueInteger: 15 }, { url: maxUrl, valueInteger: 30 }] },
      en: "15–30 minutes before breakfast and dinner", th: "ก่อนอาหารเช้า และเย็น 15–30 นาที" }
  ])("preserves both meal targets for $name through native, R5 and R6 previews", fixture => {
    const source: FhirR6DosageInstruction = { step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day,
        when: fixture.when, ...fixture.offset } }
    }] }] };
    const before = JSON.stringify(source), rows = toFhirR5Dosages(source);
    const projected = toDosageDetails(rows);
    for (const input of [source, rows, projected]) {
      const saved = JSON.stringify(input);
      expect(formatSig(input, "long", { locale: "en", groupMealTimingsByRelation: true })).toContain(fixture.en);
      expect(formatSig(input, "long", { locale: "th", groupMealTimingsByRelation: true })).toContain(fixture.th);
      expect(JSON.stringify(input)).toBe(saved);
    }
    for (const repeat of [rows[0].timing?.repeat, projected.step?.[0].component?.[0].timing?.repeat]) {
      expect(repeat?.when).toEqual(fixture.when);
      if (fixture.offset.extension) expect(repeat?.extension).toEqual(expect.arrayContaining(fixture.offset.extension));
    }
    expect(JSON.stringify(source)).toBe(before);
  });
});


describe("clock summary with month-day restrictions", () => {
  it.each([{ days: [] }, { days: [1, 15] }])("infers daily clocks only without month days $days", ({ days }) => {
    const source: FhirR6DosageInstruction = { step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { timeOfDay: ["08:00:00"], extension: days.map(day => ({
        url: "http://hl7.org/fhir/StructureDefinition/timing-dayOfMonth", valuePositiveInt: day
      })) } }
    }] }] };
    for (const input of [source, toFhirR5Dosages(source), importCanonicalCourse(source)]) {
      const before = JSON.stringify(input);
      const en = formatSig(input, "long", { locale: "en", includeTimesPerDaySummary: true });
      const th = formatSig(input, "long", { locale: "th", includeTimesPerDaySummary: true });
      expect(en).toContain("8:00 am"); expect(th).toContain("08:00");
      if (days.length) {
        expect(en).toContain("on days 1 and 15 of each month");
        expect(th).toContain("วันที่ 1 และ 15 ของทุกเดือน");
        expect(en).not.toContain("daily"); expect(th).not.toContain("วันละครั้ง");
      } else {
        expect(en).toContain("once daily"); expect(th).toContain("วันละครั้ง");
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});
