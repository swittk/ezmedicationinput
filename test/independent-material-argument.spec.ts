import { expect, it } from "vitest";
import { parseInstructionGraphExtension } from "../src/instruction-graph-fhir";
import { formatSig, importCanonicalCourse, parseSig } from "../src/index";

it.each([
  "rinse with water", "rinse with saline", "rinse with water or milk",
  "wash with soap", "swallow with water", "ล้างด้วยน้ำ", "ล้างด้วยน้ำสะอาด"
])(
  "publishes one governed instruction for one occurrence of %s",
  source => {
    const parsed = parseSig(source);
    for (const component of [parsed.fhir[0], parsed.fhirNext.step![0].component![0]]) {
      expect(component.additionalInstruction?.map(row => row.text?.toLowerCase())).toEqual([source]);
      const graph = parseInstructionGraphExtension(component.additionalInstruction?.[0].extension);
      expect(graph?.coverage?.complete).toBe(true);
      expect(graph?.actions.map(action => action.sourceText)).toEqual([source]);
    }
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
      const actions = course.stages.flatMap(stage => stage.administrations)
        .flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      expect(actions.map(action => action.sourceText)).toEqual([source]);
      expect(actions[0].args).toContainEqual(expect.objectContaining({ relation: "with" }));
    }
  }
);

it("keeps both governed occurrences with their respective before and after arguments", () => {
  const source = "Use after meals; rinse with clean water after use; rinse with clean water before use";
  const result = parseSig(source, { locale: "en" });
  for (const value of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const input = JSON.parse(JSON.stringify(value));
    const course = importCanonicalCourse(input);
    const actions = course.stages.flatMap(stage => stage.administrations)
      .flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
    expect(actions.map(action => source.slice(action.span.start, action.span.end))).toEqual([
      "rinse with clean water after use", "rinse with clean water before use"
    ]);
    expect(actions.map(action => action.args.map(arg => [arg.relation, arg.text]))).toEqual([
      [["with", "clean water"], ["after", "use"]],
      [["with", "clean water"], ["before", "use"]]
    ]);
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(th).toContain("ล้างด้วยน้ำสะอาดหลังใช้");
    expect(th).toContain("ล้างด้วยน้ำสะอาดก่อนใช้");
  }
});
