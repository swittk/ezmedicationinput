import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages, type ParseOptions
} from "../src/index";

const start = "2027-01-01T00:00:00Z", initial = "Instill 1 drop in the right eye now, then ";
const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 3, durationValue: 2, durationUnit: FhirPeriodUnit.Day };
const right = "1290032005", left = "1290031003";
const siteFirst = "in the left eye every 6 hours", timeFirst = "every 6 hours in the left eye";
function views(source: string, options?: ParseOptions) {
  const result = parseSig(source, options);
  return [result.meta.canonical.course!, structuredClone(toFhirR5Dosages(result.fhir, result.course)),
    structuredClone(result.fhirNext)];
}

const suffixes = [
  [timeFirst, "call the clinic.", "call"], [siteFirst, "call the clinic.", "call"],
  [timeFirst, "do not drive.", "drive"], [siteFirst, "do not drive.", "drive"]
];
it.each(suffixes)("retains a disjunction between a local repeat %s and %s", (head, tail, other) => {
  for (const dosage of views(initial + "repeat " + head + " or " + tail)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const first = stages[0].administrations[0];
    expect(first.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(first.schedule?.recurrence?.period).toBeUndefined();
    expect(first.amounts?.[0].quantity?.value).toBe(1);
    const graph = first.syntax?.instructionGraph;
    expect(first.unresolvedFollowUpDose).toBe(true);
    expect(graph?.connectorSpans).toContainEqual(expect.objectContaining({ coordination: "disjunction" }));
    expect(graph?.actions.map(a => a.predicate.lemma)).toEqual(["repeat", other]);
    expect(graph?.actions[0].args[0]).toMatchObject({ role: "site", coding: { code: left } });
    expect(graph?.actions[0].args[1]).toMatchObject({ role: "time", coding: { code: "Q6H" } });
    expect(nextDueDosesDetailed(dosage, query).map(e => [e.time.slice(11, 16), e.administration.target?.coding?.[0]?.code]))
      .toEqual([["00:00", right]]);
    expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});
