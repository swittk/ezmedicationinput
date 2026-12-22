import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages
} from "../src";

it.each([
  ["ห้ามกิน 1 เม็ด เมื่อจำเป็น ห้ามกิน 2 เม็ดทุก 6 ชั่วโมง", "tab", "จำเป็น"],
  ["Do not take 1 tablet when needed do not take 2 capsules every 6 hours", "cap", "needed"]
])("preserves both authorized warning amounts without administering either: %s", (source, secondUnit, conditionText) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const graph = parsed.meta.canonical.clauses[0].instructionGraph!;
  const scope = graph.relations?.filter(relation => relation.kind === "when");
  expect(scope).toHaveLength(1);
  const owner = scope?.[0].toActionIndex;
  expect([0, 1]).toContain(owner);
  const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 4 };
  for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(value));
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts).toBeUndefined();
    expect(rows[0].schedule).toBeUndefined();
    const retained = rows[0].syntax?.instructionGraph;
    expect(retained?.actions).toMatchObject([
      { polarity: "negate", args: [{ role: "amount", quantity: { value: 1, unit: "tab" } }] },
      { polarity: "negate", args: [
        { role: "amount", quantity: { value: 2, unit: secondUnit } }, { role: "time", normalized: "Q6H" }
      ] }
    ]);
    expect(retained?.relations?.filter(relation => relation.kind === "when")).toMatchObject([
      { toActionIndex: owner, condition: { text: conditionText, conceptId: "needed" } }
    ]);
    expect(nextDueDoses(dosage, query)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toThrow(expect.objectContaining({ code: "missing-dose" }));
  }
});
