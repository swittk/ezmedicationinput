import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const query = { orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", durationValue: 7,
  durationUnit: FhirPeriodUnit.Day, from: "2027-01-11T00:00:00Z", limit: 1 };

it.each([
  "Take 1 tablet at 08:30 and 20:30 for 7 days, then take 2 tablets at the same times except the morning dose, for 7 days if dizzy",
  "Take 1 tablet at 08:30 and 20:30 for 7 days, then take 2 tablets at the same times except the 08:30 dose, for 7 days if dizzy",
  "กิน 1 เม็ด เวลา 08:30 และ 20:30 นาน 7 วัน แล้วกิน 2 เม็ด เวลาเดิม ยกเว้นมื้อเช้า, นาน 7 วัน ถ้าเวียนศีรษะ"
])("retains a guarded evening dose across the duration separator in %s", source => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const dosage of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext),
    structuredClone(toFhirR5Dosages(p.fhir, p.course))]) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(s => !!s.administrations[0].asNeeded)).toEqual([false, true]);
    expect(stages[1].administrations[0].schedule?.recurrence?.clocks).toEqual(["20:30:00"]);
    expect(nextDueDoses(dosage, query)).toEqual(["2027-01-11T20:30:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 14, quantityKind: "maximum" });
  }
});

it("retains a non-tail bounded reference exception and its successor stage dose and clocks", () => {
  const source = "Take 1 tablet at 07:30 and 19:30 for 7 days, " +
    "then take 2 tablets at the same times except the morning dose for 7 days, " +
    "then take 3 tablets at the same times";
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const dosage of [p.meta.canonical.course!, structuredClone(p.fhirNext),
    structuredClone(toFhirR5Dosages(p.fhir, p.course))]) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(3);
    expect(stages.map(s => s.administrations[0].amounts?.[0]?.quantity?.value)).toEqual([1, 2, 3]);
    expect(stages.map(s => s.administrations[0].schedule?.recurrence?.clocks)).toEqual([
      ["07:30:00", "19:30:00"], ["19:30:00"], ["19:30:00"]
    ]);
    expect(nextDueDoses(dosage, { ...query, from: "2027-01-18T00:00:00Z" })).toEqual(["2027-01-18T19:30:00+00:00"]);
  }
});

it("does not bridge an unrelated token between a timing reference and an exception before a bound", () => {
  const source = "Take 1 tablet at 07:30 and 19:30 for 7 days, " +
    "then take 2 tablets at the same times foo except the morning dose for 7 days, " +
    "then take 3 tablets at the same times";
  const p = parseSig(source);
  const { stages } = importCanonicalCourse(p.meta.canonical.course!);
  expect(stages).toHaveLength(2);
  expect(stages[1].administrations[0].schedule?.recurrence?.clocks).toBeUndefined();
});
