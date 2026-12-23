import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, projectCanonicalCourse, toFhirR5Dosages } from "../src";

it.each([
  ["Take 2 puffs intranasally", ["46713006"]],
  ["Take 2 puffs via inhalation", ["447694001"]],
  ["Take 2 puffs by inhalation", ["447694001"]],
  ["Give 2 puffs by inhalation", ["447694001"]],
  ["Take 2 puffs by mouth", ["26643006"]],
  ["Take 2 puffs by mouth then take 2 puffs intranasally", ["26643006", "46713006"]]
] as const)("keeps each authored route on its own administration in %s", (source, routes) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const rows = projectCanonicalCourse(importCanonicalCourse(structuredClone(form))).fhir;
    expect(rows.map(row => row.route?.coding?.[0]?.code)).toEqual(routes);
    for (const row of rows) {
      expect(row.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 2, unit: "puff" });
    }
  }
});
