import { expect, it } from "vitest";
import { FhirPeriodUnit, calculateTotalUnits, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const anchor = "2027-01-04T00:00:00Z";
const query = { orderedAt: anchor, from: anchor, timeZone: "UTC", limit: 2 };
it.each([
  ["en", "Only if the skin is intact, apply 1 g to the left knee at 08:00 and reapply 30 minutes after bathing", "the skin is intact"],
  ["th", "เฉพาะเมื่อผิวหนังไม่เป็นแผล ให้ทา 1 กรัมที่เข่าซ้ายเวลา 08:00 และทาซ้ำ 30 นาทีหลังอาบน้ำ", "ผิวหนังไม่เป็นแผล"]
])("keeps the original restrictive guard on the same measured reapplication in %s", (locale, source, state) => {
  const parsed = parseSig(source, { locale });
  const forms = [parsed.meta.canonical.course!, structuredClone(parsed.fhir),
    structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)), structuredClone(parsed.fhirNext)];
  for (const dosage of forms) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
      expect(row.predicate).toMatchObject({ kind: "state", name: state, expected: true });
      expect(row.asNeeded).toBeUndefined();
    }
    expect(rows[0].schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
    expect(rows[1].schedule?.recurrence).toMatchObject({ count: 1, activityTiming: [
      { relation: "after", offset: 30 }
    ] });
    expect(nextDueDosesDetailed(dosage, {...query, evaluateCondition: () => false})).toEqual([]);
    const due = nextDueDosesDetailed(dosage, {...query, evaluateCondition: () => true});
    expect(due.map(dose => dose.time)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
    expect(calculateTotalUnits({...query, dosage, durationValue: 2, durationUnit: FhirPeriodUnit.Day,
      evaluateCondition: () => true}).totalUnits).toBe(3);
  }
});
