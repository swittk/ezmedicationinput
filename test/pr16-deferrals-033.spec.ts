import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src/index";
import { importCanonicalCourse } from "../src/adapters/canonical-course";

describe("PR #16 deferred 0.3.3 native HPSG root-cause fixes", () => {
  it("sets daily frequency from uniform coordinated eventAlternatives without overriding explicit counts", () => {
    const bare = parseSig("Take 1 tablet daily 30 minutes before or 1 hour after breakfast and dinner");
    expect(bare.items.map(i => i.fhir.timing?.repeat)).toEqual([
      { frequency: 2, period: 1, periodUnit: "d", offset: 30, when: ["ACM", "ACV"] },
      { frequency: 2, period: 1, periodUnit: "d", offset: 60, when: ["PCM", "PCV"] }
    ]);

    const once = parseSig("Take 1 tablet once daily 30 minutes before or 1 hour after breakfast and dinner");
    expect(once.items.map(i => i.fhir.timing?.repeat?.frequency)).toEqual([1, 1]);

    const twice = parseSig("Take 1 tablet twice daily 30 minutes before or 1 hour after breakfast and dinner");
    expect(twice.items.map(i => i.fhir.timing?.repeat?.frequency)).toEqual([2, 2]);

    const single = parseSig("Take 1 tablet daily 30 minutes before or 1 hour after breakfast");
    expect(single.items.map(i => i.fhir.timing?.repeat?.frequency)).toEqual([1, 1]);

    const weekly = parseSig("Take 1 tablet every week 30 minutes before or 1 hour after breakfast and dinner");
    expect(weekly.items.map(i => i.fhir.timing?.repeat?.periodUnit)).toEqual(["wk", "wk"]);
    expect(weekly.items.map(i => i.fhir.timing?.repeat?.frequency)).toEqual([undefined, undefined]);
  });

  it("propagates meal nominal ellipsis under coordinated directional heads in Thai", () => {
    const choice = parseSig("รับประทาน 1 เม็ด ก่อนหรือหลังอาหารเช้าและเย็น");
    expect(choice.items.map(i => i.fhir.timing?.repeat?.when)).toEqual([
      ["ACM", "ACV"],
      ["PCM", "PCV"]
    ]);

    const bare = parseSig("รับประทาน 1 เม็ด อาหารเช้าและเย็น");
    expect(bare.items.map(i => i.fhir.timing?.repeat?.when)).toEqual([["MORN", "C", "EVE"]]);
  });

  it("admits a leading comma separator before calendar exclusions without dropping coordinated clock exceptions", () => {
    const daily = parseSig("Take 1 tablet daily, except Monday");
    const dailyAdms = importCanonicalCourse(daily.meta.canonical.course!).stages.flatMap(s => s.administrations);
    expect(dailyAdms[0].schedule?.recurrence?.dayOfWeek).toEqual(["tue", "wed", "thu", "fri", "sat", "sun"]);

    const clocked = parseSig("Take 1 tablet at 8 AM, noon and 8 PM daily, except Monday");
    const clockedAdms = importCanonicalCourse(clocked.meta.canonical.course!).stages.flatMap(s => s.administrations);
    expect(clockedAdms[0].schedule?.recurrence?.dayOfWeek).toEqual(["tue", "wed", "thu", "fri", "sat", "sun"]);
    expect(clockedAdms[0].schedule?.recurrence?.clocks).toEqual(["08:00:00", "20:00:00"]);

    const excludedClocks = parseSig("Take 1 tablet at 8 AM, noon and 8 PM daily, except the dose at 8 AM and 8 PM");
    const excludedAdms = importCanonicalCourse(excludedClocks.meta.canonical.course!).stages.flatMap(s => s.administrations);
    expect(excludedAdms[0].schedule?.recurrence?.clocks).toBeUndefined();
  });

  it("keeps bare temporal offsets before/after an activity relation out of duration role", () => {
    const choice = parseSig("Take 1 tablet daily; rinse mouth 30 minutes before or 1 hour after breakfast");
    expect(choice.longText).toBe("Take 1 tablet daily. Rinse mouth 30 minutes before or 1 hour after breakfast.");

    const before = parseSig("Take 1 tablet daily; rinse mouth 30 minutes before breakfast");
    expect(before.longText).toBe("Take 1 tablet daily. Rinse mouth 30 minutes before breakfast.");

    const after = parseSig("Take 1 tablet daily; rinse mouth 30 minutes after breakfast");
    expect(after.longText).toBe("Take 1 tablet daily. Rinse mouth 30 minutes after breakfast.");

    const explicitFor = parseSig("Take 1 tablet daily; rinse mouth for 10 minutes before breakfast");
    expect(explicitFor.longText).toBe("Take 1 tablet daily. Rinse mouth for 10 minutes before breakfast.");

    const bareFor = parseSig("Take 1 tablet daily; rinse mouth for 10 minutes");
    expect(bareFor.longText).toBe("Take 1 tablet orally once daily; Rinse mouth for 10 minutes.");

    const wait = parseSig("Take 1 tablet daily; wait 30 minutes before eating");
    // A wait duration and its activity anchor describe one authored procedure,
    // not two separate instructions or a medication timing offset.
    const start = "2027-01-01T00:00:00Z";
    const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 4,
      frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } }, durationValue: 2, durationUnit: FhirPeriodUnit.Day };
    expect(wait.longText).toMatch(/wait (?:for )?30 minutes before eating/i);
    for (const input of [wait.meta.canonical.course!, wait.fhir, wait.fhirNext, toFhirR5Dosages(wait.fhir, wait.course)]) {
      const dosage = JSON.parse(JSON.stringify(input));
      const rows = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
      const waits = rows.flatMap(r => r.syntax?.instructionGraph?.actions ?? []).filter(a => a.predicate.lemma === "wait");
      expect(waits).toHaveLength(1);
      expect(waits[0].args).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: "duration", quantity: { value: 30, unit: "min" } }),
        expect.objectContaining({ role: "activity", relation: "before", text: "eating" })
      ]));
      expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(nextDueDosesDetailed(dosage, query).filter(d => d.time < "2027-01-03").map(d => d.time.slice(0, 16)))
        .toEqual(["2027-01-01T08:00", "2027-01-02T08:00"]);
      expect(calculateTotalUnits({ dosage, ...query })).toMatchObject({ totalUnits: 2, unit: "tab" });
    }
  });
});
