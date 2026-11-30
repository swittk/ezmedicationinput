import { describe, expect, it } from "vitest";
import { filterLocalizedWhenEvents } from "../src/localized-timing";
import { EventTiming } from "../src/types";
import { timingCodingFromSig, FHIR_GTS_TIMING_SYSTEM, SIG_TIMING_SHORTHAND_SYSTEM } from "../src/timing-summary";
import { parseSig } from "../src";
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
