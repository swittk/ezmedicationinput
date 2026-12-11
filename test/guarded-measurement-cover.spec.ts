import { expect, it } from "vitest";
import { parseSig } from "../src";

it.each([
  ["inject 1 unit SC", "inject 2 units SC", "34206005"],
  ["take 1 tablet PO with food", "take 2 tablets PO with food", "26643006"]
])("keeps each measurement with its own dose and route in %s and %s", (low, high, route) => {
  const source = "If blood glucose is below 90 mg/dL, " + low +
    "; If blood glucose is above 150 mg/dL, " + high;
  const result = parseSig(source, { locale: "en" });
  const clauses = result.meta.canonical.clauses;
  const r6 = (result.fhirNext.step ?? []).flatMap(step => step.component ?? []);
  expect(clauses).toHaveLength(2);
  for (const rows of [result.fhir, r6]) expect(rows).toHaveLength(2);
  for (const [index, operation, value] of [[0, "lt", 90], [1, "gt", 150]] as const) {
    expect(clauses[index].clinicalAdjuncts?.condition).toMatchObject({
      kind: "measurement", name: "blood glucose", operation, value, unit: "mg/dL"
    });
    for (const row of [result.fhir[index], r6[index]]) {
      expect(row).toMatchObject({
        condition: [{ operation, valueQuantity: { value, unit: "mg/dL" } }],
        route: { coding: [{ code: route }] },
        doseAndRate: [{ doseQuantity: { value: index + 1 } }]
      });
    }
  }
});
