import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, parseSig, projectCanonicalCourse, importCanonicalCourse,
  toFhirR5Dosages, type ParseOptions } from "../src";

const joint = "418693002", positive = "Take 1 tablet daily; do not chew; swallow whole";
const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
  timeZone: "UTC", durationValue: 2, durationUnit: "d" as const };

function views(source: string, options?: ParseOptions) {
  const parsed = parseSig(source, options);
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]
    .map(w => JSON.parse(JSON.stringify(w)) as typeof w);
}
function jointCount(wire: ReturnType<typeof views>[number]) {
  const rows = projectCanonicalCourse(importCanonicalCourse(wire)).fhir;
  return rows.flatMap(r => r.additionalInstruction?.flatMap(i => i.coding ?? []) ?? [])
    .filter(c => c.system === "http://snomed.info/sct" && c.code === joint).length;
}
describe("joint handling coding retains its own signed and affirmative Actions", () => {
  it.each([positive + ".", "Take 1 tablet daily; do not chew. Swallow whole.",
    "รับประทาน 1 เม็ด วันละครั้ง; ห้ามเคี้ยว; กลืนทั้งเม็ด",
    "รับประทาน 1 เม็ด วันละครั้ง; ห้ามบดหรือเคี้ยว; กลืนทั้งเม็ด"
  ])("codes the actual instructions once without changing the medication: %s", s => {
    for (const w of views(s)) {
      expect(jointCount(w)).toBe(1);
      expect(calculateTotalUnits({ ...query, dosage: w }).totalUnits).toBe(2);
    }
  });
  it.each([positive + " or chew it", positive + " if dizzy", positive + "; chew it",
    "Take 1 tablet daily; if dizzy, do not chew; swallow whole",
    "Take 1 tablet daily; do not crush; swallow whole",
    "Take 1 tablet daily; do not chew capsule A; swallow capsule B whole"
  ])("does not assign complete handling coding to an unproved pair: %s", s => {
    for (const w of views(s)) expect(jointCount(w)).toBe(0);
  });
  it("does not turn a provider's separate compound Object into the second instruction", () => {
    const opts = { instructionConceptMap: { "swallow whole": {
      code: "procedure-name", display: "Swallow Whole", role: AdviceArgumentRole.Object
    } } };
    for (const w of views(positive, opts)) expect(jointCount(w)).toBe(0);
  });
});
