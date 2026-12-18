import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Take 600 mg/day in 3 equally divided doses", 200, "mg", 3, 1, "d"],
  ["Give 10 mg/kg/day PO divided into 2 doses", 5, "mg/kg", 2, 1, "d"],
  ["Give 10 mg/kg/24h divided into two equal doses orally", 5, "mg/kg", 2, 24, "h"],
  ["Give 10 mg/kg/24h PO divided into 2 doses", 5, "mg/kg", 2, 24, "h"]
] as const)("retains an authored period and division on the same Method: %s", (source, value, unit, frequency, period, periodUnit) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const form of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const administrations = importCanonicalCourse(JSON.parse(JSON.stringify(form))).stages.flatMap(stage => stage.administrations);
    expect(administrations).toHaveLength(1);
    expect(administrations[0].amounts).toHaveLength(1);
    expect(administrations[0].amounts?.[0]?.quantity).toMatchObject({ value, unit });
    expect(administrations[0].schedule?.recurrence).toMatchObject({ frequency, period, periodUnit });
  }
});
