import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages } from "../src";

const from = "2026-12-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 12, durationValue: 7, durationUnit: FhirPeriodUnit.Day };
const bidi = ["right eye", "left eye"];

it.each([
  ["en", "Instill 1 drop in the right eye at 08:00 and 20:00 for 3 doses", ["right eye"], false],
  ["en", "Instill 1 drop in the right eye and left eye at 08:00 and 20:00 for 3 doses, maximum 1 dose per day", bidi, true],
  ["th", "หยอดตาขวาและตาซ้าย 1 หยด เวลา 08:00 และ 20:00 นาน 3 ครั้ง", bidi, false],
] as const)("keeps the real measured Site and both authored Clock positions under the finite count (%s): %s", (locale, source, sites, civilCap) => {
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  expect(parsed.fhirNext.renderedInstruction).toBe(source);
  for (const data of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const wire = structuredClone(data);
    const course = importCanonicalCourse(wire);
    expect(course.instruction).toBe(source);
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows.map(item => item.target?.text)).toEqual(sites);
    for (const row of rows) {
      expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
      expect(row.schedule?.recurrence).toMatchObject({ count: 3, clocks: ["08:00:00", "20:00:00"] });
      expect(row.schedule?.recurrence?.occurrenceCap).toEqual(civilCap ? { max: 1, period: 1, periodUnit: "d" } : undefined);
    }
    const whileEligible = civilCap ? ["04T08:00", "05T08:00", "06T08:00"] : ["04T08:00", "04T20:00", "05T08:00"];
    expect(nextDueDosesDetailed(wire, query).map(dose => [dose.time.slice(8, 16), dose.administration.target?.text]))
      .toEqual(whileEligible.flatMap(at => sites.map(site => [at, site])));
    expect(calculateTotalUnits({ ...query, dosage: wire })).toMatchObject({ totalUnits: sites.length * 3, unit: "drop" });
  }
});
