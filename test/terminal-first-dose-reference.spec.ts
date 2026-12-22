import { expect, it } from "vitest";
import {
  AdviceArgumentRole, FhirPeriodUnit, calculateTotalUnits, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages
} from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 3,
  durationValue: 14, durationUnit: FhirPeriodUnit.Day };
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

it.each([
  ["Take 2 tablets then take another 1 tablet at least 1 week after the first dose",
    "at least 1 week after the first dose", "wk", 1, ">="],
  ["ทาน 2 เม็ด แล้วทานอีก 1 เม็ดหลังครั้งแรก 7 วัน",
    "หลังครั้งแรก 7 วัน", "d", 7, undefined]
] as const)("retains the authored first amount without assigning a time to the reference: %s",
  (source, text, unit, value, comparator) => {
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const wire of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext),
      fresh(toFhirR5Dosages(parsed.fhir, parsed.course))]) {
      const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      const row = rows[0];
      expect(row.amounts?.map(a => a.quantity.value)).toEqual([2]);
      expect(row.schedule).toBeUndefined();
      const [sequel] = row.syntax?.instructionGraph?.actions ?? [];
      expect(sequel?.predicate.lemma).toBe("take");
      expect(sequel?.args.find(a => a.role === AdviceArgumentRole.Amount)?.quantity)
        .toMatchObject({ value: 1, unit: "tab" });
      const delay = sequel?.args.find(a => a.role === AdviceArgumentRole.Time);
      expect(delay).toMatchObject({ text, quantity: { value, unit } });
      expect(delay?.quantity?.comparator).toBe(comparator);
      expect(nextDueDoses(wire, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: wire, ...query }))
        .toThrow(expect.objectContaining({ code: "timing-required" }));
    }
  });
