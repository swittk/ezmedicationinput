import { expect, it } from "vitest";
import { RouteCode, importCanonicalCourse, parseSig, projectCanonicalCourse, toFhirR5Dosages } from "../src";

it.each([
  ["Take 2 puffs intranasally", ["46713006"]],
  ["Take 2 puffs IN", ["46713006"]],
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

it.each([
  "Take 1 tablet daily in divided doses",
  "TAKE 1 TABLET DAILY IN DIVIDED DOSES",
  "Take 1 tablet daily in empty stomach"
])("keeps the oral tablet and daily schedule in %s", source => {
  const parsed = parseSig(source);
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const rows = projectCanonicalCourse(importCanonicalCourse(structuredClone(form))).fhir;
    expect(rows).toHaveLength(1);
    expect(rows[0].route?.coding?.[0]?.code).toBe("26643006");
    expect(rows[0].doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    expect(rows[0].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
  }
});

it.each(["in", "IN"])("preserves the nasal spray abbreviation %s with a neutral verb", alias => {
  const parsed = parseSig(`Give 1 spray ${alias} every 12 hours`);
  expect(parsed.meta.leftoverText).toBeFalsy();
  expect(parsed.fhir[0].route?.coding?.[0]?.code).toBe("46713006");
  expect(parsed.fhir[0].doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "spray" });
  expect(parsed.fhir[0].timing?.repeat).toMatchObject({ period: 12, periodUnit: "h" });
});

it("respects a configured route even when its spelling also introduces a site", () => {
  const parsed = parseSig("Take 1 spray in every 12 hours", { routeMap: { in: RouteCode["Nasal route"] } });
  expect(parsed.fhir[0].route?.coding?.[0]?.code).toBe("46713006");
  expect(parsed.fhir[0].timing?.repeat).toMatchObject({ period: 12, periodUnit: "h" });
});

it.each([
  ["Take 1 spray IN BID", { frequency: 2, period: 1, periodUnit: "d" }],
  ["Take 1 spray in every 12 hours", { period: 12, periodUnit: "h" }]
] as const)("retains the device route before a separate schedule in %s", (source, schedule) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const rows = projectCanonicalCourse(importCanonicalCourse(structuredClone(form))).fhir;
    expect(rows).toHaveLength(1);
    expect(rows[0].route?.coding?.[0]?.code).toBe("46713006");
    expect(rows[0].doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "spray" });
    expect(rows[0].timing?.repeat).toMatchObject(schedule);
  }
});
