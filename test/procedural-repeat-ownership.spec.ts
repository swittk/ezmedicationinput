import { describe, expect, it } from "vitest";
import {
  importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const today = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC" };
const query = { ...today, limit: 4 };

function dosages(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, structuredClone(parsed.fhir),
    structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)), structuredClone(parsed.fhirNext)];
}

describe("Independent procedural Repeat owns its original recurrence", () => {
  it("retains each named rinse and its interval across distinct signed and guarded instructions", () => {
    const parsed = parseSig("Do not take 1 tablet. Repeat the rinse with water every 6 hours. " +
      "Do not take 2 capsules. Repeat the rinse with water every 8 hours. Call the clinic if dizzy.");
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const dosage of dosages(parsed)) {
      const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      const graphs = rows.flatMap(r => r.syntax?.instructionGraph ? [r.syntax.instructionGraph] : []);
      const actions = graphs.flatMap(graph => graph.actions);
      expect(actions.filter(a => a.polarity === "negate").map(a => a.args[0]?.quantity)).toEqual([
        { value: 1, unit: "tab" }, { value: 2, unit: "cap" }
      ]);
      expect(actions.filter(a => a.predicate.semanticClass === "repeat").map(a => a.args)).toMatchObject([
        [{ role: "object", text: "the rinse" }, { role: "time", normalized: "Q6H" },
          { role: "substance", conceptId: "water" }],
        [{ role: "object", text: "the rinse" }, { role: "time", normalized: "Q8H" },
          { role: "substance", conceptId: "water" }]
      ]);
      const call = graphs.find(graph => graph.actions.some(a => a.predicate.semanticClass === "communicate"));
      const relation = call?.relations?.find(r => r.kind === "if");
      expect(relation?.condition?.text).toBe("dizzy");
      expect(call?.actions[relation!.toActionIndex!].predicate.semanticClass).toBe("communicate");
      expect(nextDueDosesDetailed(dosage, query)).toEqual([]);
    }
  });

  it("never makes the named procedures into doses or borrows the next capsule's clock", () => {
    const parsed = parseSig("Take 1 tablet daily. Repeat the rinse with water every 6 hours. " +
      "Take 3 capsules at 20:00. Repeat the rinse with water every 8 hours.");
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const dosage of dosages(parsed)) {
      const due = nextDueDosesDetailed(dosage, query);
      expect(due.map(d => {
        const amount = d.administration.amounts?.[0]?.quantity;
        return [d.time, { value: amount?.value, unit: amount?.unit }];
      })).toEqual([
        ["2027-01-04T09:00:00+00:00", { value: 1, unit: "tab" }],
        ["2027-01-04T20:00:00+00:00", { value: 3, unit: "cap" }],
        ["2027-01-05T09:00:00+00:00", { value: 1, unit: "tab" }],
        ["2027-01-05T20:00:00+00:00", { value: 3, unit: "cap" }]
      ]);
      const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(rows.flatMap(r => r.syntax?.instructionGraph?.actions ?? [])
        .filter(a => a.predicate.semanticClass === "repeat")
        .map(a => a.args.find(x => x.role === "time")?.normalized)).toEqual(["Q6H", "Q8H"]);
    }
  });
});
