import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Take 1 tablet at 08:00 and 20:00 for 7 days, then increase only the 20:00 dose to 2 tablets for 7 days.",
    "08:00", "20:00"],
  ["Take 1 tablet before breakfast and dinner for 7 days, then reduce only the dinner dose to half a tablet for 7 days.",
    "ACM", "ACV"]
] as const)("retains both selected positions and changes only the named dose: %s", (source, first, second) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeUndefined();
  const forms = [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext];
  for (const form of forms) {
    const stages = importCanonicalCourse(JSON.parse(JSON.stringify(form))).stages;
    const positioned = stages.map(stage => {
      const entries: Array<[string, number | undefined]> = [];
      for (const dose of stage.administrations) {
        const schedule = dose.schedule?.recurrence;
        for (const anchor of schedule?.anchors ?? []) entries.push([anchor, dose.amounts?.[0]?.quantity?.value]);
        for (const clock of schedule?.clocks ?? []) entries.push([clock.slice(0, 5), dose.amounts?.[0]?.quantity?.value]);
      }
      return entries.sort((a, b) => a[0].localeCompare(b[0]));
    });
    expect(positioned).toEqual([
      [[first, 1], [second, 1]], [[first, 1], [second, first === "ACM" ? 0.5 : 2]]
    ]);
  }
});

it("changes the measured recipient at the specified phase and never invents a missing complement", () => {
  const prefix = "Take 1 tablet at 08:00 daily for 2 days then increase to";
  const start = "2027-01-01T00:00:00Z";
  const options = { orderedAt: start, from: start, timeZone: "UTC", limit: 8 };
  for (const hasComplement of [true, false]) {
    const result = parseSig(prefix + (hasComplement ? " 2 tablets at 08:00 daily for 2 days" : ""));
    if (hasComplement) expect(result.meta.leftoverText).toBeUndefined();
    else expect(result.meta.leftoverText).toContain("increase to");
    for (const form of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
      const wire = JSON.parse(JSON.stringify(form));
      const due = nextDueDosesDetailed(wire, options);
      expect(due.map(row => [row.time.slice(8, 16), row.administration.amounts?.[0].quantity?.value]))
        .toEqual(hasComplement ? [["01T08:00", 1], ["02T08:00", 1], ["03T08:00", 2], ["04T08:00", 2]]
          : [["01T08:00", 1], ["02T08:00", 1]]);
      expect(calculateTotalUnits({ dosage: wire, ...options, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: hasComplement ? 6 : 2, unit: "tab" });
    }
  }
});

it("retains the prior position when an additive operator selects its own measured dose", () => {
  const start = "2027-01-01T00:00:00Z";
  const options = { orderedAt: start, from: start, timeZone: "UTC", limit: 10 };
  const result = parseSig("Take 1 tablet at 08:00 daily for 2 days then add 2 tablets at 15:00 daily for 2 days");
  expect(result.meta.leftoverText).toBeUndefined();
  for (const form of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const wire = JSON.parse(JSON.stringify(form));
    expect(nextDueDosesDetailed(wire, options).map(row =>
      [row.time.slice(8, 16), row.administration.amounts?.[0].quantity?.value]))
      .toEqual([["01T08:00", 1], ["02T08:00", 1], ["03T08:00", 1], ["03T15:00", 2],
        ["04T08:00", 1], ["04T15:00", 2]]);
    expect(calculateTotalUnits({ dosage: wire, ...options, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 8, unit: "tab" });
  }
});
