import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";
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
    expect(wait.longText).toBe("Take 1 tablet orally once daily. Wait 30 minutes. Before eating.");
  });
});
