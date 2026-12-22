import { expect, it } from "vitest";
import { FhirPeriodUnit, calculateTotalUnits, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const query = {
  from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2,
  durationValue: 2, durationUnit: FhirPeriodUnit.Day
};

it.each([
  ["Lie down within 25 minutes before taking; drink water", "en", "before", 25, true],
  ["Lie down within 20 minutes after taking; then drink water", "en", "after", 20, false],
  ["นอนราบภายใน 30 นาทีหลังรับประทานยา; ดื่มน้ำ", "th", "after", 30, true],
  ["นอนราบภายใน 20 นาทีหลังรับประทานยา แล้วดื่มน้ำ", "th", "after", 20, false]
] as const)("keeps the procedure's own Activity and the separate water instruction: %s", (source, locale, direction, minutes, implicit) => {
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const dosage = structuredClone(input);
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    const graph = rows.find(row => row.syntax?.instructionGraph)?.syntax?.instructionGraph;
    expect(graph?.actions.map(action => [action.predicate.lemma, action.polarity]))
      .toEqual([["lie-down", undefined], ["drink", undefined]]);
    expect(graph?.actions[0].args).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: "duration", relation: "within", quantity: { value: minutes, unit: "min" } }),
      expect.objectContaining({ role: "activity", relation: direction, conceptId: "medication-administration" })
    ]));
    expect(graph?.actions[1].args).toEqual([expect.objectContaining({ role: "substance", conceptId: "water" })]);
    const marker = graph?.relations?.[0];
    expect(graph?.relations).toHaveLength(1);
    expect(marker).toMatchObject({ kind: "then", fromActionIndex: 0, toActionIndex: 1,
      text: implicit ? ";" : locale === "th" ? "แล้ว" : "; then" });
    expect(marker?.implicit === true).toBe(implicit);
    expect(rows.every(row => !row.amounts?.length)).toBe(true);
    expect(nextDueDosesDetailed(dosage, query)).toEqual([]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(expect.objectContaining({ code: "missing-dose" }));
  }
});
