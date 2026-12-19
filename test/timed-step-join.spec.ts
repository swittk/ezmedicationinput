import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src/index";

describe("a timed undosed step before a dosed command", () => {
  it.each([
    "Wash for 10 minutes; take 1 tablet",
    "Wash for 10 minutes. Take 1 tablet",
    "Wash the area for 10 minutes; take 1 tablet",
    "Wash for 10 days; take 1 tablet"
  ])("keeps both the step and the later dose: %s", (input) => {
    const items = parseSig(input).items;
    expect(items.map(item => item.meta.leftoverText)).toEqual([undefined, undefined]);
    expect(items.map(item => item.fhir.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([undefined, 1]);
    expect(items[0].fhir.method?.text).toBe("Wash");
    // The step's duration stays with the step; it is no course of the tablet.
    expect(items[1].fhir.timing?.repeat).toBeUndefined();
  });

  it("keeps the later dose when each wire is read back", () => {
    const result = parseSig("Wash for 10 minutes; take 1 tablet");
    for (const wire of [result.meta.canonical.course!, toFhirR5Dosages(result.fhir, result.course), result.fhirNext]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
      const amounts = course.stages.flatMap(stage => stage.administrations)
        .map(member => member.amounts?.[0]?.quantity?.value);
      expect(amounts).toContain(1);
    }
  });

  it("leaves the later command its own schedule and course", () => {
    const items = parseSig("Wash for 10 minutes; take 1 tablet twice daily for 5 days").items;
    expect(items).toHaveLength(2);
    expect(items[1].fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(items[1].fhir.timing?.repeat).toMatchObject({
      frequency: 2, period: 1, periodUnit: "d", boundsDuration: { value: 5, unit: "days" }
    });
  });

  it("does not turn a prohibited wash into an administration", () => {
    const items = parseSig("Do not wash for 10 minutes; take 1 tablet").items;
    expect(items).toHaveLength(1);
    expect(items[0].fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
  });
});
