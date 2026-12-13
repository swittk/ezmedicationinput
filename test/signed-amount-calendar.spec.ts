import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["กินครั้งละ 1 เม็ด ทุกวันจันทร์และศุกร์", "th", "connector", "ครั้งละ"],
  ["Take by mouth 1 tablet on Monday and Friday", "en", "route", "by mouth"],
  ["Take 1 tablet by mouth on Monday and Friday", "en", "route", "by mouth"]
] as const)("keeps the measured head and both weekdays in %s", (source, locale, category, text) => {
  const p = parseSig(source, { locale });
  expect(p.meta.leftoverText).toBeFalsy();
  const evidence = p.meta.canonical.clauses[0].evidence;
  expect(evidence.some(e => e.lexicalCategory === category && e.spans.some(s => s.text === text))).toBe(true);
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const rows = importCanonicalCourse(structuredClone(view)).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(row.route?.coding).toContainEqual(expect.objectContaining({ code: "26643006" }));
    expect(row.target).toBeUndefined();
    expect(row.schedule?.recurrence?.dayOfWeek).toEqual(["mon", "fri"]);
  }
});

it.each([
  ["Take by mouth 1 tablet on Monday and Wednesday and Friday", "en"],
  ["กินครั้งละ 1 เม็ด ทุกวันจันทร์และพุธและศุกร์", "th"]
] as const)("keeps all three weekdays on the same measured dose in %s", (source, locale) => {
  const p = parseSig(source, { locale });
  expect(p.meta.leftoverText).toBeFalsy();
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", limit: 3, durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const dosage = structuredClone(view);
    const rows = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].schedule?.recurrence?.dayOfWeek).toEqual(["mon", "wed", "fri"]);
    expect(nextDueDosesDetailed(dosage, query).map(d => d.time.slice(0, 10)))
      .toEqual(["2027-01-04", "2027-01-06", "2027-01-08"]);
    expect(calculateTotalUnits({ dosage, ...query })).toMatchObject({ totalUnits: 3, unit: "tab" });
  }
});
