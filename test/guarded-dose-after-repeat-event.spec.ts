import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const en = "Take 1 tablet now, repeat 2 tablets on 2 January";
const th = "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด วันที่ 2 ม.ค.";
const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
  limit: 4, durationUnit: FhirPeriodUnit.Day, durationValue: 3 };
it.each([
  [en + " if vomiting take 3 tablets", [1, 3], [false, true], 1],
  [th + " หากอาเจียน กิน 3 เม็ด", [1, 3], [false, true], 1],
  [en + " if vomiting", [1], [false], 1],
  [th + " หากอาเจียน กิน 3 เม็ด. " + en.replace("1 tablet", "4 tablets") + " if dizzy take 5 tablets", [1, 3, 4, 5], [false, true, false, true], 2],
] as const)("keeps the separate guarded Amount, but does not make a dated Repeat a timed dose: %s",
  (source, amounts, indications, n) => {
    const parsed = parseSig(source, { datePolicy: { referenceDate: "2027-01-01" } });
    for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      const fresh = structuredClone(view);
      const rows = importCanonicalCourse(fresh).stages.flatMap(s => s.administrations);
      expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual(amounts);
      expect(rows.map(r => !!r.asNeeded)).toEqual(indications);
      const graph = rows[0].syntax?.instructionGraph;
      expect(graph?.actions?.[0].predicate.lemma).toBe("repeat");
      expect(graph?.actions?.[0].args.some(a => a.role === "amount" && a.quantity?.value === 2)).toBe(true);
      expect(!!graph?.relations?.some(r => r.kind === "if")).toBe(amounts.length === 1);
      expect(nextDueDoses(fresh, query)).toEqual(Array(n).fill("2027-01-01T00:00:00+00:00"));
      expect(() => calculateTotalUnits({ ...query, dosage: fresh })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });
