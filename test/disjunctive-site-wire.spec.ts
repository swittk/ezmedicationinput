import { expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { orderedAt: from, from, timeZone: "UTC", limit: 2 } as const;

it("carries original typed site alternatives without multiplying a positioned dose", () => {
  const parsed = parseSig("Inject 5 U subcutaneously into abdomen or thigh at 08:00 daily");
  const r6 = structuredClone(parsed.fhirNext);
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, r6, toFhirR5Dosages(r6)]) {
    const wire = structuredClone(input);
    const [stage, second] = importCanonicalCourse(wire).stages;
    expect(second).toBeUndefined();
    expect(stage.administrations).toHaveLength(1);
    expect(stage.administrations[0].syntax?.administrationTargetGroup).toMatchObject({
      coordination: "disjunction",
      sourceText: "abdomen or thigh",
      targets: [{ coding: { code: "302553009" } }, { coding: { code: "68367000" } }]
    });
    expect(nextDueDoses(wire, query)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: wire, ...query, durationValue: 2, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 10 });
    expect(wire).toEqual(input);
  }
});

it("does not turn uncoded wire wording into a selected site disjunction", () => {
  const p = parseSig("Inject 5 U subcutaneously into abdomen or thigh at 08:00 daily");
  const r6 = structuredClone(p.fhirNext);
  const concept = r6.step![0].component![0].site!.concept!;
  // A stock generic FHIR sender may provide just unstructured Site text.
  r6.step![0].component![0].site!.concept = { text: concept.text };
  const c = importCanonicalCourse(r6).stages[0].administrations[0];
  expect(c.target?.text).toBe(concept.text);
  expect(c.syntax?.administrationTargetGroup).toBeUndefined();
  expect(c.amounts?.[0].quantity?.value).toBe(5);
});
