import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

describe("a registered state that spans a lexical predicate", () => {
  it("is read by its own Leave Action with the duration it states", () => {
    const [item, ...rest] = parseSig("Leave the patch in place for 1 day").items;
    expect(rest).toHaveLength(0);
    expect(item.meta.leftoverText).toBeUndefined();
    expect(item.longText).toBe("Leave patch in place for 1 day.");
  });

  it("keeps the one-word state reading", () => {
    const [item] = parseSig("Leave the patch dry for 10 minutes").items;
    expect(item.meta.leftoverText).toBeUndefined();
    expect(item.longText).toBe("Leave patch dry for 10 minutes.");
  });

  it("reads a different registered compound state by the same vocabulary", () => {
    const [item] = parseSig("Leave the patch completely dry for 10 minutes").items;
    expect(item.meta.leftoverText).toBeUndefined();
    expect(item.longText).toBe("Leave patch completely dry for 10 minutes.");
  });

  it.each([
    "Leave the patch in place for 10 minutes; place 1 tablet under the tongue",
    "Leave the patch in place for 10 minutes. Take 1 tablet",
    "Leave the patch completely dry for 10 minutes; take 1 tablet",
    "Wash the area for 10 minutes; take 1 tablet"
  ])("keeps actual elapsed Procedure and independently authorized dose: %s", input => {
    const result = parseSig(input);
    expect(result.meta.leftoverText).toBeFalsy();
    for (const wire of [result.meta.canonical.course!, toFhirR5Dosages(result.fhir, result.course), result.fhirNext]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
      const rows = course.stages.flatMap(stage => stage.administrations);
      expect(rows.flatMap(row => row.amounts?.map(amount => amount.quantity?.value) ?? [])).toEqual([1]);
      const dose = rows.find(row => row.amounts?.length);
      expect(dose?.schedule?.recurrence?.courseLength).toBeUndefined();
    }
  });
});

it("retains a caller-declared result and its own elapsed step before a later dose", () => {
  const source = "Leave the patch treatment seal intact for 10 minutes; take 1 tablet";
  const parsed = parseSig(source, { instructionConceptMap: {
    "treatment seal intact": { role: AdviceArgumentRole.Result, code: "test-state-intact", display: "Treatment seal intact" }
  } });
  expect(parsed.meta.leftoverText).toBeFalsy();
  const frames = parsed.meta.canonical.clauses.flatMap(clause => clause.instructionGraph?.actions ?? []);
  const procedure = frames.find(frame => frame.args.some(argument => argument.conceptId === "test-state-intact"));
  expect(procedure?.args.find(argument => argument.role === "duration")?.quantity?.value).toBe(10);
  for (const wire of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    expect(course.stages.flatMap(stage => stage.administrations).flatMap(row =>
      row.amounts?.map(amount => amount.quantity?.value) ?? [])).toEqual([1]);
  }
});
