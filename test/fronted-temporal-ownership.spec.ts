import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdvicePolarity, AdviceRelation, importCanonicalCourse,
  nextDueDoses, parseSig, projectCanonicalCourse
} from "../src/index";
import { parseInstructionActionProgram } from "../src/instruction-action-parser";

describe("fronted temporal procedure ownership", () => {
  it.each([
    { source: "ก่อนว่ายน้ำ ห้ามรับประทาน", lemma: "take", relation: AdviceRelation.Before,
      activity: "ว่ายน้ำ", negative: true },
    { source: "ห้ามรับประทาน ก่อนว่ายน้ำ", lemma: "take", relation: AdviceRelation.Before,
      activity: "ว่ายน้ำ", negative: true },
    { source: "before unlisted care do not take", lemma: "take", relation: AdviceRelation.Before,
      activity: "unlisted care", negative: true },
    { source: "after use wash hands", lemma: "wash", relation: AdviceRelation.After,
      activity: "use", negative: false },
    { source: "after use, wash hands", lemma: "wash", relation: AdviceRelation.After,
      activity: "use", negative: false },
    { source: "wash hands after use", lemma: "wash", relation: AdviceRelation.After,
      activity: "use", negative: false }
  ])("keeps the complete temporal daughter local through native and fresh interchange: $source", fixture => {
    const parsed = parseSig(fixture.source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toBeUndefined();
      expect(members[0].schedule).toBeUndefined();
      expect(members[0].target).toBeUndefined();
      const graph = members[0].syntax?.instructionGraph;
      const frame = graph?.actions.find(action => action.predicate.lemma === fixture.lemma);
      expect(frame?.relation).toBe(fixture.relation);
      expect(frame?.polarity === AdvicePolarity.Negate).toBe(fixture.negative);
      expect(frame?.args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Activity, text: fixture.activity
      }));
      expect(graph?.opaqueSpans?.length ?? 0).toBe(0);
      const row = projectCanonicalCourse(course).fhir[0];
      expect(row.method).toBeUndefined();
      expect(row.site).toBeUndefined();
      expect(row.timing?.repeat).toBeUndefined();
      expect(nextDueDoses(input, {
        orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2
      })).toEqual([]);
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    { source: "before swimming; do not take", lemma: "take", command: "do not take" },
    { source: "after use; wash hands", lemma: "wash", command: "wash hands" }
  ])("keeps the next independent directive outside a completed temporal phrase: $source", fixture => {
    const program = parseInstructionActionProgram(fixture.source);
    const frame = program.frames.find(action => action.predicate.lemma === fixture.lemma);
    expect(frame?.relation).toBeUndefined();
    expect(frame?.sourceText).toBe(fixture.command);
    expect(frame?.args.some(argument => argument.role === AdviceArgumentRole.Activity)).toBe(false);
  });

  it("does not turn an unknown consequent into a selected action", () => {
    const source = "before swimming frobnicate";
    const program = parseInstructionActionProgram(source);
    expect(program.frames).toEqual([]);
    expect(program.opaqueSpans).toEqual([{ start: 0, end: source.length, text: source }]);
  });
});
