import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["wipe lesion then wait 5 minutes then rinse with water", "en"],
  ["Wipe the lesion; then wait 5 minutes; then rinse with water.", "en"],
  ["เช็ดรอยโรคแล้วรอ 5 นาทีแล้วล้างด้วยน้ำ", "th"]
] as const)("retains every local care action, then edge and owned argument in %s", (source, locale) => {
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  const r6 = structuredClone(parsed.fhirNext);
  for (const dosage of [structuredClone(parsed.meta.canonical.course!), structuredClone(parsed.fhir), r6, toFhirR5Dosages(r6)]) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    const graphs = rows.flatMap(row => row.syntax?.instructionGraph ?? []);
    expect(graphs.flatMap(graph => graph.actions)).toMatchObject([
      { predicate: { lemma: "wipe" }, args: [{ role: "site", conceptId: "lesion" }] },
      { predicate: { lemma: "wait" }, args: [{ role: "duration", quantity: { value: 5, unit: "min" } }] },
      { predicate: { lemma: "rinse" }, args: [{ role: "substance", relation: "with", conceptId: "water" }] }
    ]);
    expect(graphs.flatMap(graph => graph.relations ?? []).map(relation =>
      [relation.kind, relation.fromActionIndex, relation.toActionIndex])).toEqual([["then", 0, 1], ["then", 1, 2]]);
    expect(rows.flatMap(row => row.amounts ?? [])).toEqual([]);
    expect(nextDueDosesDetailed(dosage, {
      from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2
    })).toEqual([]);
  }
});
