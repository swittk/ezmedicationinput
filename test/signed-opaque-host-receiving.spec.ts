import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";
import { expect, it } from "vitest";

it.each([
  ["Take 1 tablet daily", 1, "tab", 1],
  ["Take 2 capsules twice daily", 2, "cap", 2],
  ["รับประทาน 1 เม็ด วันละครั้ง", 1, "tab", 1]
] as const)("keeps the already measured host and both original signed neighbors: %s", (host, amount, unit, count) => {
  const source = `${host} ห้ามขับรถ ดื่มแอลกอฮอล์ หรือทำงานกับเครื่องจักร`;
  const p = parseSig(source);
  const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: count * 2,
    frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } },
    durationValue: 2, durationUnit: FhirPeriodUnit.Day };
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const members = importCanonicalCourse(view).stages.flatMap(s => s.administrations);
    expect(members.flatMap(m => m.amounts ?? []).map(a => a.quantity)).toMatchObject([{ value: amount, unit }]);
    expect(members.flatMap(m => m.syntax?.instructionGraph?.actions ?? []).map(a => [a.predicate.lemma, a.polarity])).toEqual([["drive", "negate"], ["drink", "negate"]]);
    const text = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
    expect(text).toContain("Do not drive"); expect(text).toContain("Avoid alcoholic drinks"); expect(text).toContain("Do not ทำงานกับเครื่องจักร");
    expect(nextDueDoses(view, query)).toHaveLength(count * 2);
    expect(calculateTotalUnits({ dosage: view, ...query })).toMatchObject({ totalUnits: amount * count * 2, unit });
  }
});
