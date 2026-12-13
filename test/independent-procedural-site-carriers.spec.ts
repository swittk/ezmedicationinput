import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it.each([2, 6])("keeps the selected Site and material on every separately authored procedure (%i)", count => {
  const instructions = Array.from({ length: count }, (_, i) =>
    i % 2 ? "Rinse the mouth with saline" : "Rinse the mouth with clean water");
  const parsed = parseSig(instructions.join("; ") + ".", { locale: "en" });
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const rows = course.stages.reduce((members, stage) => members.concat(stage.administrations), [] as typeof course.stages[number]["administrations"]);
    expect(rows).toHaveLength(count);
    let offset = 0;
    for (let i = 0; i < count; i++) {
      const member = rows[i], graph = member.syntax?.instructionGraph, actions = graph?.actions;
      expect(member.method?.text).toBe("Rinse");
      expect(member.target?.text).toBe("mouth");
      expect(actions).toHaveLength(1);
      expect(actions?.[0]?.predicate.lemma).toBe("rinse");
      expect(actions?.[0]?.span).toEqual({ start: offset, end: offset + instructions[i].length });
      expect(actions?.[0]?.args.map(argument => [argument.role, argument.text])).toEqual([
        ["site", "the mouth"], ["substance", i % 2 ? "saline" : "clean water"]
      ]);
      expect(member.schedule).toBeUndefined();
      offset += instructions[i].length + 2;
    }
  }
});

it("keeps an explicit later conditional step as a linked procedure", () => {
  const parsed = parseSig("Rinse the mouth with clean water; then rinse the mouth with saline if pain.", { locale: "en" });
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const graph = course.stages[0].administrations[0].syntax?.instructionGraph;
    expect(graph?.actions.map(action => action.args.find(argument => argument.role === "substance")?.text)).toEqual(["clean water", "saline"]);
    expect(graph?.relations).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "then", fromActionIndex: 0, toActionIndex: 1 }),
      expect.objectContaining({ kind: "if", toActionIndex: 1 })
    ]));
  }
});
