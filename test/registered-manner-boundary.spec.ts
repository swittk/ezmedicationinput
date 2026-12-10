import { describe, expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig } from "../src";

describe("registered manner before an instruction separator", () => {
  it.each([";", "."])("leaves %s to connect Apply and Rinse", separator => {
    const lead = "Apply a thin layer";
    const parsed = parseSig(lead + separator + " Rinse with clean water");
    const [clause] = parsed.meta.canonical.clauses;
    const [manner] = clause.additionalInstructions!;
    expect(manner.frames![0]).toMatchObject({
      predicate: { lemma: "apply" },
      args: [{ role: "manner", text: "a thin layer" }]
    });
    expect(clause.instructionGraph!.actions[0].predicate.lemma).toBe("rinse");
    expect(clause.instructionGraph!.relations).toContainEqual(expect.objectContaining({
      kind: "then", administrationSource: true, toActionIndex: 0,
      span: { start: lead.length, end: lead.length + separator.length }
    }));
  });

  it("preserves the dose and cadence through the repeated head and subsequent procedure", () => {
    const parsed = parseSig("Apply 1 g cream BID; apply a thin layer; rinse with clean water");
    const query = {
      from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
      frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } }
    };
    for (const view of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const members = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
      expect(nextDueDoses(view, { ...query, limit: 2 })).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00"]);
    }
  });
});
