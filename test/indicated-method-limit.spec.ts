import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

const options = { prnReasonMap: {
  "clinic shimmer": { text: "Clinic shimmer", coding: { system: "urn:clinic", code: "shimmer" } }
} };

it.each([
  ["Take", "pain", ";", "22253000"],
  ["Use", "clinic shimmer", ",", "shimmer"]
])("keeps %s, its PRN reason and its separate safety ceiling without inventing a dose", (method, reason, mark, code) => {
  const parsed = parseSig(method + " as needed for " + reason + mark + " maximum 2 tablets daily", options);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const form of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
    const rows = importCanonicalCourse(form).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const dose = rows[0];
    expect(dose.method?.text).toBe(method);
    expect(dose.asNeeded).toBe(true);
    expect(dose.syntax?.prn?.reason?.coding?.code).toBe(code);
    expect(dose.amounts?.length ?? 0).toBe(0);
    expect(dose.schedule?.recurrence?.frequency).toBeUndefined();
    expect(dose.limits).toMatchObject([{ scope: "period", amount: { value: 2, unit: "tab" }, period: { value: 1, unit: "d" } }]);
  }
});

it("does not transfer the open amount's PRN reason onto a separate measured administration", () => {
  const parsed = parseSig("Take as needed for pain; Take 2 tablets daily");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const form of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
    const rows = importCanonicalCourse(form).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    expect(rows[0].amounts?.length ?? 0).toBe(0);
    expect(rows[0].syntax?.prn?.reason?.coding?.code).toBe("22253000");
    expect(rows[1].asNeeded).not.toBe(true);
    expect(rows[1].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(rows[1].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
  }
});
