import { expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 2 };

it.each([
  { source: "Apply 1 g to external genital area twice daily then wash off thoroughly", locale: "en", measured: true },
  { source: "ทาบริเวณอวัยวะเพศภายนอก แล้วล้างออกให้ทั่ว", locale: "th", measured: false },
] as const)("keeps the selected application site separate from the authored wash-off manner: $source", row => {
  const parsed = parseSig(row.source, { locale: row.locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const fresh = JSON.parse(JSON.stringify(form)), course = importCanonicalCourse(fresh);
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    const [application] = members;
    expect(application.syntax?.site?.coding?.code).toBe("362207005");
    const graph = application.syntax?.instructionGraph;
    expect(graph?.actions).toHaveLength(1);
    expect(graph?.actions[0]).toMatchObject({ predicate: { lemma: "rinse" },
      args: [expect.objectContaining({ role: "manner", conceptId: "thoroughly" })] });
    expect(graph?.relations).toEqual([expect.objectContaining({ kind: "then", administrationSource: true, toActionIndex: 0 })]);
    if (row.measured) {
      expect(application.amounts?.map(a => ({ value: a.quantity?.value, unit: a.quantity?.unit }))).toEqual([{ value: 1, unit: "g" }]);
      expect(nextDueDoses(fresh, query)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: fresh, ...query, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "g" });
    } else {
      expect(application.amounts ?? []).toEqual([]);
      expect(nextDueDoses(fresh, query)).toEqual([]);
    }
  }
});
