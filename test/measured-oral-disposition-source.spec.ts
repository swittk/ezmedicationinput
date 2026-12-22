import { expect, it } from "vitest";
import {
  AdviceArgumentRole, FhirPeriodUnit, calculateTotalUnits, importCanonicalCourse,
  nextDueDoses, parseSig, projectCanonicalCourse, toFhirR5Dosages
} from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4,
  frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };

it.each([
  ["กลั้วปาก 10 มล. 30 วินาที และบ้วนทิ้ง วันละ 2 ครั้ง", true],
  ["Swish 10 mL and spit out.", false]
] as const)("keeps the authored measured disposition as one technique: %s", (source, scheduled) => {
  const parsed = parseSig(source), r6 = structuredClone(parsed.fhirNext);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), r6, toFhirR5Dosages(r6)]) {
    const course = importCanonicalCourse(input);
    const measured = course.stages.flatMap(stage => stage.administrations)
      .filter(row => row.amounts?.some(amount => amount.quantity?.value !== undefined));
    expect(measured.map(row => row.amounts?.[0]?.quantity)).toMatchObject([{ value: 10, unit: "mL" }]);
    const graph = measured[0].syntax?.instructionGraph;
    expect(graph?.actions.map(action => [action.predicate.lemma, action.polarity, action.modality]))
      .toEqual([["swish", undefined, undefined], ["spit", undefined, undefined]]);
    expect(graph?.actions[0].args.find(arg => arg.role === AdviceArgumentRole.Duration)?.quantity)
      .toEqual(scheduled ? { value: 30, unit: "s" } : undefined);
    const projection = projectCanonicalCourse(course);
    for (const row of [projection.fhir[0], projection.fhirNext.step?.[0]?.component?.[0]]) {
      expect(row?.route?.coding).toEqual(expect.arrayContaining([
        expect.objectContaining({ system: "http://terminology.hl7.org/CodeSystem/v3-RouteOfAdministration", code: "SWISHSPIT" }),
        expect.objectContaining({ system: "http://ncicb.nci.nih.gov/xml/owl/EVS/Thesaurus.owl", code: "C38302" })
      ]));
    }
    expect(nextDueDoses(input, query)).toEqual(scheduled ? [
      "2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00",
      "2027-01-05T08:00:00+00:00", "2027-01-05T20:00:00+00:00"
    ] : []);
    if (scheduled) expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 40, unit: "mL" });
  }
});
