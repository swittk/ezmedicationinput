import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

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

it.each([
  ["Wash the face after exercise or wash the hands after exercise", false, "en"],
  ["If irritated, wash the face after exercise or wash the hands after exercise", true, "en"],
  ["ถ้าระคายเคือง ล้างมือ หลังออกกำลังกาย หรือล้างมือ หลังออกกำลังกาย", true, "th"]
] as const)("coordinates independently owned procedure sites rather than making a site alternative: %s", (source, guarded, locale) => {
  const result = parseSig(source, { locale });
  for (const form of [result.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(result.fhir, result.course))),
    JSON.parse(JSON.stringify(result.fhirNext))]) {
    const rows = importCanonicalCourse(form).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const graph = rows[0].syntax?.instructionGraph!;
    expect(graph.actions.map(f => f.args.map(a => [a.role, a.normalized]))).toEqual([
      [["site", locale === "th" ? "hand" : "face"], ["activity", "exercise"]],
      [["site", locale === "th" ? "hand" : "hands"], ["activity", "exercise"]]
    ]);
    expect(graph.connectorSpans?.map(c => [c.coordination, c.actionEndpoints])).toEqual([
      ["disjunction", { leftActionIndex: 0, rightActionIndex: 1 }]
    ]);
    expect(graph.relations?.filter(r => r.kind === "if").map(r => r.toActionIndex) ?? []).toEqual(guarded ? [0, 1] : []);
  }
});

it("lets the registered procedural Method retain its literal Object while its local Activity is outstanding", () => {
  const source = "ถ้าระคายเคือง ล้างหน้า หลังออกกำลังกาย หรือล้างมือ หลังออกกำลังกาย";
  const parsed = parseSig(source, { locale: "th" });
  for (const form of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const [row] = importCanonicalCourse(form).stages[0].administrations;
    const graph = row.syntax?.instructionGraph!;
    expect(graph.actions.map(action => action.args.map(arg => [arg.role, arg.normalized])))
      .toEqual([[["object", "หน้า"], ["activity", "exercise"]], [["site", "hand"], ["activity", "exercise"]]]);
    expect(graph.connectorSpans?.map(c => c.coordination)).toEqual(["disjunction"]);
    expect(graph.relations?.filter(r => r.kind === "if").map(r => r.toActionIndex)).toEqual([0, 1]);
    expect(row.amounts ?? []).toHaveLength(0);
  }
});
