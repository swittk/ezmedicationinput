import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src/index";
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

  it("requires a choice between an elapsed care step and a daily tablet, including its own labels", () => {
    const p = parseSig("Rinse mouth for 10 minutes or take 2 tablets daily.");
    const start = "2027-01-01T00:00:00Z";
    const q = { from: start, orderedAt: start, timeZone: "UTC", durationValue: 2, durationUnit: FhirPeriodUnit.Day };
    for (const sample of [p, ...(["en", "th"] as const).map(locale =>
      parseSig(formatSig(p.meta.canonical.course!, "long", { locale, realizationMode: "normalized" }), { locale }))]) {
      for (const wire of [sample.meta.canonical.course!, sample.fhir, sample.fhirNext, toFhirR5Dosages(sample.fhirNext)]) {
        const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
        const step = rows.find(row => row.syntax?.instructionGraph?.actions?.some(f =>
          f.predicate.lemma === "rinse_mouth" && f.args.some(a => a.role === "duration" &&
            a.quantity?.value === 10 && a.quantity.unit === "min")));
        const tablets = rows.find(row => row.amounts?.some(a => a.quantity.value === 2 && a.quantity.unit === "tab"));
        expect(step?.choice?.groupId).toBe(tablets?.choice?.groupId);
        expect(step?.choice?.branchId).not.toBe(tablets?.choice?.branchId);
        expect(() => calculateTotalUnits({ ...q, dosage: wire })).toThrowError(
          expect.objectContaining({ code: "alternative-choice-required" }));
        const selected = tablets!.choice!;
        expect(calculateTotalUnits({ ...q, dosage: wire, alternativeChoices: { [selected.groupId]: selected.branchId } }))
          .toMatchObject({ totalUnits: 4, unit: "tab" });
      }
    }
  });

  it("keeps bare temporal offsets before/after an activity relation out of duration role", () => {
    const start = "2027-01-01T00:00:00Z";
    const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 4,
      frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } }, durationValue: 2, durationUnit: FhirPeriodUnit.Day };
    for (const [source, direction, duration, choice] of [
      ["30 minutes before or 1 hour after breakfast", "before", false, true],
      ["30 minutes before breakfast", "before", false, false],
      ["30 minutes after breakfast", "after", false, false],
      ["for 10 minutes before breakfast", "before", true, false],
      ["for 10 minutes", undefined, true, false]
    ] as const) {
      const p = parseSig("Take 1 tablet daily; rinse mouth " + source);
      const samples = [p, ...(["en", "th"] as const).map(locale => parseSig(
        formatSig(p.meta.canonical.course!, "long", { locale, realizationMode: "normalized" }), { locale }))];
      for (const sample of samples) {
        expect(sample.meta.leftoverText).toBeFalsy();
        for (const raw of [sample.meta.canonical.course!, sample.fhir, sample.fhirNext, toFhirR5Dosages(sample.fhirNext)]) {
          const wire = structuredClone(raw);
          const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
          const doses = rows.filter(r => r.amounts?.length);
          expect(doses.map(r => r.amounts![0].quantity)).toMatchObject([{ value: 1, unit: "tab" }]);
          expect(doses[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
          expect(doses[0].schedule?.recurrence?.anchors ?? []).toEqual([]);
          const rinses = rows.flatMap(r => r.syntax?.instructionGraph?.actions ?? []).filter(a => a.predicate.lemma === "rinse_mouth");
          expect(rinses).toHaveLength(1);
          const times = rinses[0].args.filter(a => a.role === "time");
          const lengths = rinses[0].args.filter(a => a.role === "duration");
          if (duration) expect(lengths).toMatchObject([{ quantity: { value: 10, unit: "min" } }]);
          else expect(lengths).toEqual([]);
          if (direction) {
            expect(times).toHaveLength(1);
            expect(times[0].relation).toBe(direction);
            if (duration) expect(times[0].quantity).toBeUndefined();
            else expect(times[0].quantity).toMatchObject({ value: 30, unit: "min" });
            if (choice) expect(times[0].text).toMatch(/or 1 hour after breakfast/i);
            else expect(times[0].normalized).toBe("CM");
          } else expect(times).toEqual([]);
          expect(calculateTotalUnits({ dosage: wire, ...query })).toMatchObject({ totalUnits: 2, unit: "tab" });
          expect(nextDueDosesDetailed(wire, query).filter(d => d.time < "2027-01-03")
            .map(d => [d.time.slice(0, 10), d.administration.amounts?.[0].quantity?.value]))
            .toEqual([["2027-01-01", 1], ["2027-01-02", 1]]);
        }
      }
    }
    const wait = parseSig("Take 1 tablet daily; wait 30 minutes before eating");
    // A wait duration and its activity anchor describe one authored procedure,
    // not two separate instructions or a medication timing offset.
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
