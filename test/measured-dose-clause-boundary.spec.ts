import { expect, it } from "vitest";
import { FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 1, durationUnit: FhirPeriodUnit.Day,
  eventClock: { ACM: "07:15", HS: "21:00" }, limit: 4 };

it.each([";", "."])("keeps both measured accompaniments across a %s sentence boundary", boundary => {
  const source = `Take 1 tablet before breakfast with milk${boundary} 1 tablet at bedtime with water.`;
  const p = parseSig(source, { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
    toFhirR5Dosages(p.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(view)) as typeof view;
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 1]);
    expect(rows.map(row => row.schedule?.recurrence?.anchors)).toEqual([["ACM"], ["HS"]]);
    expect(rows.map(row => row.additionalInstructions?.map(item => item.text)))
      .toEqual([["Take with milk"], ["Take with water"]]);
    expect(nextDueDoses(dosage, query).slice(0, 2).map(time => time.slice(11, 16))).toEqual(["07:15", "21:00"]);
  }
});

it("keeps the material list inside one measured administration", () => {
  const source = "Take 1 tablet after breakfast with milk; 2 tablets with water before bedtime.";
  const p = parseSig(source, { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const dosage = JSON.parse(JSON.stringify(view)) as typeof view;
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
    expect(rows.map(row => row.additionalInstructions?.map(item => item.text)))
      .toEqual([["Take with milk"], ["Take with water"]]);
  }
});
