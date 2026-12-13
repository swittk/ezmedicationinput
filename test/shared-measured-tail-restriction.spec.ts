import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

const program = "Take 1 tablet at 7 am or at noon and 2 tablets at 8 pm if pain for 2 days; then take 1 tablet at 8 am if pain; ";
const prnReasonMap = {
  pain: { text: "pain", coding: { system: "urn:clinic", code: "clinic-pain", display: "Pain" } },
  "pain for 2 days": { text: "pain for 2 days", coding: { system: "urn:clinic", code: "persistent-pain", display: "Persistent pain" } }
};

for (const [tail, state] of [["skip if dizzy", "dizzy"], ["hold if blood pressure below 80", "blood pressure"]]) {
  it("keeps the shared authored restriction and the dose choices for " + tail, () => {
    const result = parseSig(program + tail + ".", { prnReasonMap });
    for (const form of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
      const stages = importCanonicalCourse(form).stages;
      expect(stages.map(s => s.administrations.length)).toEqual([3, 1]);
      const rows = stages[0].administrations.concat(stages[1].administrations);
      expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 1, 2, 1]);
      expect(rows.map(row => row.schedule?.recurrence?.courseLength?.value)).toEqual([2, 2, 2, undefined]);
      expect(rows.map(row => row.asNeeded)).toEqual([true, true, true, true]);
      for (const row of rows) {
        expect(row.predicate).toMatchObject({ kind: "not", condition: { name: state } });
        expect(row.additionalInstructions?.map(instruction => instruction.text)).toEqual([tail]);
      }
      expect(rows[0].choice?.groupId).toBeTruthy();
      expect(rows[1].choice?.groupId).toBe(rows[0].choice?.groupId);
      expect(rows[1].choice?.branchId).not.toBe(rows[0].choice?.branchId);
    }
  });
}
