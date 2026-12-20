import { expect, it } from "vitest";
import { FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const inspect = { code: "inspect", display: "Inspect", semanticClass: "observe", procedural: true,
  realizer: "object-duration" as const, argumentParser: "object-duration" as const };
const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
  durationValue: 2, durationUnit: FhirPeriodUnit.Day, limit: 8 };

it.each([
  ["Check blood pressure PRN once. Monitor glucose PRN once", [["blood pressure", "once"], ["glucose", "once"]], 0],
  ["Inspect heart rate PRN once then check blood pressure PRN every 6 hours", [["heart rate", "once"], ["blood pressure", "every 6 hours"]], 0],
  ["Check blood pressure PRN once. Inspect temperature PRN once. Monitor glucose PRN every 6 hours",
    [["blood pressure", "once"], ["temperature", "once"], ["glucose", "every 6 hours"]], 0],
  ["Take 1 tablet once. Check blood pressure PRN once. Monitor glucose PRN once", [["blood pressure", "once"], ["glucose", "once"]], 1],
] as const)("retains each procedure, its own arguments and the relation between them: %s", (text, expected, due) => {
  const parsed = parseSig(text, { instructionActionMap: { inspect } });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)), structuredClone(parsed.fhirNext)]) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    const graphs = rows.map(row => row.syntax?.instructionGraph).filter(graph => !!graph);
    expect(graphs).toHaveLength(1);
    const graph = graphs[0]!;
    expect(graph.actions.map(frame => frame.args.map(arg => [arg.role, arg.text]))).toEqual(
      expected.map(([object, time]) => [["object", object], ["manner", "PRN"], ["time", time]]));
    expect(graph.relations.map(rel => rel.kind)).toEqual(expected.slice(1).map(() => "then"));
    expect(rows.every(row => !row.asNeeded)).toBe(true);
    expect(nextDueDoses(input, query)).toHaveLength(due);
  }
});
