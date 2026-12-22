import { describe, expect, it } from "vitest";
import {
  AdvicePolarity, calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages
} from "../src";

const timing = {
  orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
  frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } }
};
const views = (source: string) => {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext),
    structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course))];
};

describe("a literal prohibition before an authored hydration conjunct", () => {
  it.each([
    ["Take 1 tablet BID. Do not break and drink plenty of water", "Do not break"],
    ["Take 1 tablet BID; don't break and drink plenty of water.", "don't break"]
  ])("preserves the initial prescription, warning, and hydration in %s", (source, warning) => {
    for (const dosage of views(source)) {
      const course = importCanonicalCourse(dosage);
      const graphs = course.stages.flatMap(stage => stage.administrations.map(member => member.syntax?.instructionGraph));
      expect(graphs.flatMap(graph => graph?.opaqueSpans ?? []).map(span => span.text)).toEqual([warning]);
      expect(graphs.flatMap(graph => graph?.actions ?? []).find(action => action.predicate.lemma === "drink"))
        .toMatchObject({ sourceText: "drink plenty of water" });
      expect(graphs.flatMap(graph => graph?.actions ?? []).some(action =>
        action.predicate.lemma === "drink" && action.polarity === AdvicePolarity.Negate)).toBe(false);
      const due = nextDueDosesDetailed(dosage, { ...timing, limit: 4 });
      expect(due.map(dose => dose.time)).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
        "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
      ]);
      for (const dose of due) expect(dose.administration.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(calculateTotalUnits({ dosage, ...timing, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 4, unit: "tab" });
    }
  });

  it("keeps each independent prescription when the same warning and advice recur", () => {
    const source = ["Take 1 tablet BID", "Take 2 tablets at 22:00 daily", "Take 3 tablets at noon daily",
      "Take 4 tablets at 06:00 daily"].map(head => head + "; do not break and drink plenty of water.").join(" ");
    for (const dosage of views(source)) {
      const course = importCanonicalCourse(dosage);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1, 2, 3, 4]);
      for (const member of members) {
        const graph = member.syntax?.instructionGraph;
        expect(graph?.opaqueSpans?.map(span => span.text)).toEqual(["do not break"]);
        expect(graph?.actions.some(action => action.predicate.lemma === "drink" && !action.polarity)).toBe(true);
      }
      const due = nextDueDosesDetailed(dosage, { ...timing, limit: 5 });
      expect(due.map(dose => dose.administration.amounts?.[0]?.quantity?.value)).toEqual([4, 1, 3, 1, 2]);
      expect(due[4].time).toBe("2027-01-01T22:00:00+00:00");
      expect(calculateTotalUnits({ dosage, ...timing, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 22, unit: "tab" });
    }
  });

  it("does not authorize chewing as a positive command inside the literal prohibition", () => {
    for (const dosage of views("Take 1 tablet BID; do not break and chew the tablet")) {
      const course = importCanonicalCourse(dosage);
      const actions = course.stages.flatMap(stage => stage.administrations.flatMap(member => member.syntax?.instructionGraph?.actions ?? []));
      expect(actions.some(action => action.predicate.lemma === "chew" && action.polarity !== AdvicePolarity.Negate)).toBe(false);
      expect(calculateTotalUnits({ dosage, ...timing, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 4, unit: "tab" });
    }
  });
});
