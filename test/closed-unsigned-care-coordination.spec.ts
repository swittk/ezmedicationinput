import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 5 };

it.each([
  ["Clean the wound and wash the hands and rinse the face.",
    ["clean", "wash", "rinse"], ["the wound", "the hands", "the face"], "conjunction"],
  ["ล้างมือและล้างหน้าและเช็ดริมฝีปาก.", ["wash", "wash", "wipe"], ["มือ", "หน้า", "ริมฝีปาก"], "conjunction"],
  ["ล้างมือหรือล้างหน้าหรือเช็ดริมฝีปาก.", ["wash", "wash", "wipe"], ["มือ", "หน้า", "ริมฝีปาก"], "disjunction"]
] as const)("retains each care Action and the original Boolean without a medication in %s", (source, actions, nouns, coordination) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const values = [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext),
    structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course))];
  for (const dosage of values) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    const graph = rows.flatMap(row => row.syntax?.instructionGraph ? [row.syntax.instructionGraph] : [])[0];
    expect(graph.actions.map(action => action.predicate.lemma)).toEqual(actions);
    expect(graph.actions.map(action => action.args[0].text)).toEqual(nouns);
    expect(graph.actions.map(action => source.slice(action.args[0].span!.start, action.args[0].span!.end))).toEqual(nouns);
    expect(graph.actions.every(action => !action.polarity && !action.modality)).toBe(true);
    expect(graph.connectorSpans?.map(edge => edge.coordination)).toEqual([coordination, coordination]);
    expect(rows.every(row => !row.amounts?.length && !row.schedule)).toBe(true);
    expect(nextDueDosesDetailed(dosage, query)).toEqual([]);
  }
});
