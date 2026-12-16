import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

it.each([
  { source: "กิน 1 เม็ดทันที, กินซ้ำ ทุก 6 ชั่วโมง จำนวน 3 ครั้ง", count: 3, eye: false },
  { source: "Instill 1 drop in the right eye now, then repeat every 6 hours for 2 doses", count: 2, eye: true }
])("keeps the initial dose outside the repeat count in $source", ({ source, count, eye }) => {
  const p = parseSig(source);
  const start = "2027-01-01T00:00:00Z";
  const query = { orderedAt: start, from: start, timeZone: "UTC", durationValue: 4, durationUnit: FhirPeriodUnit.Day, limit: 8 };
  for (const dosage of [p.meta.canonical.course!, structuredClone(p.fhir),
    structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)]) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(stage => stage.administrations.length)).toEqual([1, 1]);
    for (const stage of stages) {
      const dose = stage.administrations[0];
      expect(dose.amounts?.[0].quantity?.value).toBe(1);
      if (eye) expect(dose.target?.coding?.[0]?.code).toBe("1290032005");
    }
    expect(stages[1].administrations[0].schedule?.recurrence).toMatchObject({ count, period: 6, periodUnit: "h" });
    expect(nextDueDoses(dosage, query).map(time => time.slice(8, 16))).toEqual(
      ["01T00:00", "01T06:00", "01T12:00", "01T18:00"].slice(0, count + 1));
    expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(count + 1);
  }
});
