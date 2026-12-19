import { expect, it } from "vitest";
import {
  AdviceArgumentRole, FhirPeriodUnit, importCanonicalCourse, nextDueDoses,
  parseSig, toFhirR5Dosages, type ParseOptions
} from "../src";

const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
  durationValue: 7, durationUnit: FhirPeriodUnit.Day, limit: 3 };
function views(text: string, options?: ParseOptions) {
  const result = parseSig(text, options);
  expect(result.meta.leftoverText).toBeFalsy();
  return [result.meta.canonical.course!, toFhirR5Dosages(result.fhir, result.course), result.fhirNext]
    .map(value => JSON.parse(JSON.stringify(value)));
}
it.each([
  ["Take 1 tablet at noon. Clean skin twice daily.", "clean"],
  ["กิน 1 เม็ดตอนเที่ยง. ล้างแผลวันละ 2 ครั้ง", "wash"]
])("does not charge an independent scheduled procedure to the medicine: %s", (text, action) => {
  for (const dosage of views(text)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(rows[0].schedule?.recurrence?.anchors).toEqual(["NOON"]);
    expect(rows[0].schedule?.recurrence?.frequency).toBeUndefined();
    expect(rows[1].syntax?.instructionGraph?.actions[0].predicate.lemma).toBe(action);
    expect(rows[1].amounts?.length ?? 0).toBe(0);
    expect(rows[1].schedule?.recurrence?.frequency).toBe(2);
    expect(rows[1].syntax?.instructionGraph?.primaryOwnership).toMatchObject({ instructionOnly: true, administrationActionIndex: 0 });
    expect(nextDueDoses(dosage, query)).toEqual([
      "2027-01-01T08:00:00+00:00", "2027-01-01T12:00:00+00:00", "2027-01-01T20:00:00+00:00"
    ]);
  }
});
it.each([true, false])("uses the provider's actual dose license after wire detachment: %s", definesDose => {
  const options: ParseOptions = { instructionActionMap: { lavage: { code: "clinic-lavage", display: "Lavage",
    semanticClass: "procedure", procedural: true, definesDose, argumentParser: "site-relation", realizer: "site-relation" } } };
  for (const dosage of views("Take 1 tablet at noon. Lavage hands twice daily.", options)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows[1].syntax?.instructionGraph?.actions[0]).toMatchObject({ predicate: { lemma: "clinic-lavage" },
      args: [{ role: AdviceArgumentRole.Site, normalized: "hands" }] });
    expect(rows[1].syntax?.instructionGraph?.primaryOwnership?.instructionOnly ?? false).toBe(!definesDose);
  }
});
it("retains both independent unmeasured procedures, with different local cadences", () => {
  for (const source of views("Wash hands once daily. Clean skin twice daily.")) {
    const rows = importCanonicalCourse(source).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.syntax?.instructionGraph?.actions[0].predicate.lemma)).toEqual(["wash", "clean"]);
    expect(rows.map(row => row.schedule?.recurrence?.frequency)).toEqual([1, 2]);
    for (const row of rows) expect(row.syntax?.instructionGraph?.primaryOwnership?.instructionOnly).toBe(true);
  }
});
