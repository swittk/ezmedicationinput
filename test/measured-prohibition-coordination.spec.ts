import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const when = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
it.each([
  ["Do not take 1 tablet or take 2 tablets", "take", "tab"],
  ["Do not give 1 mL or give 2 mL", "give", "mL"],
  ["ห้ามรับประทาน 1 เม็ด หรือรับประทาน 2 เม็ด", "take", "tab"],
])("keeps both measured alternatives under the prohibition: %s", (input, lemma, unit) => {
  const result = parseSig(input);
  expect(result.meta.leftoverText).toBeFalsy();
  for (const format of [result.meta.canonical.course!, toFhirR5Dosages(result.fhir, result.course), result.fhirNext]) {
    const wire = JSON.parse(JSON.stringify(format));
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts).toBeUndefined();
    expect(nextDueDoses(wire, when)).toEqual([]);
    expect(rows[0].syntax?.instructionGraph).toMatchObject({
      actions: [1, 2].map(value => ({ polarity: "negate", predicate: { lemma },
        args: [{ role: "amount", quantity: { value, unit } }] })),
      connectorSpans: [ { coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 } } ],
    });
  }
});
it("does not extend a prohibition into a separately asserted clocked administration", () => {
  const result = parseSig("Do not take 1 tablet. Take 2 tablets at 8 am");
  expect(result.meta.leftoverText).toBeFalsy();
  for (const format of [result.meta.canonical.course!, toFhirR5Dosages(result.fhir, result.course), result.fhirNext]) {
    const wire = JSON.parse(JSON.stringify(format));
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].syntax?.instructionGraph?.actions).toMatchObject([{ polarity: "negate", args: [{ quantity: { value: 1 } }] }]);
    expect(rows[0].amounts).toBeDefined();
    expect(nextDueDoses(wire, when).length).toBeGreaterThan(0);
  }
});
