import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseInstructionActions, parseSig, toFhirR5Dosages } from "../src";
import { expect, it } from "vitest";

it.each(["; ", ", ", " และ"])("retains the original governed Activity and the separately authored preparation %s", separator => {
  const source = "หยอด 1 หยด วันละ 2 ครั้ง หลังล้างด้วยน้ำสบู่ ที่โต๊ะ" + separator + "เตรียมยา";
  const actions = parseInstructionActions(source);
  expect(actions.map(a => a.predicate.lemma)).toEqual(["instill", "prime"]);
  expect(actions[0].args).toContainEqual(expect.objectContaining({ role: "activity", text: "ล้างด้วยน้ำสบู่ ที่โต๊ะ" }));
  expect(actions[1].args).toContainEqual(expect.objectContaining({ role: "theme", text: "ยา" }));
  const p = parseSig(source);
  const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
    frequencyDefaults: { byFrequency: { "freq:2/d": ["08:00", "20:00"] } }, durationValue: 2, durationUnit: FhirPeriodUnit.Day };
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const course = importCanonicalCourse(view), rows = course.stages.flatMap(s => s.administrations);
    expect(course.instruction).toBe(source);
    expect(rows.flatMap(m => m.amounts ?? []).map(a => a.quantity)).toMatchObject([{ value: 1, unit: "drop" }]);
    expect(nextDueDoses(view, query)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00", "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: view, ...query })).toMatchObject({ totalUnits: 4, unit: "drop" });
    expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase()).toContain("prime");
    for (const locale of ["en", "th"] as const) {
      const generated = formatSig(view, "long", { locale, realizationMode: "normalized" });
      const fresh = parseSig(generated);
      const actual = parseInstructionActions(generated);
      expect(actual.map(a => a.predicate.lemma)).toEqual(["instill", "prime"]);
      expect(actual[0].args).toContainEqual(expect.objectContaining({ role: "activity", text: "ล้างด้วยน้ำสบู่ ที่โต๊ะ" }));
      expect(actual[1].args[0].role).toBe("theme");
      expect(nextDueDoses(fresh.meta.canonical.course!, query)).toEqual(nextDueDoses(view, query));
      expect(calculateTotalUnits({ dosage: fresh.meta.canonical.course!, ...query })).toMatchObject({ totalUnits: 4, unit: "drop" });
    }
  }
});
