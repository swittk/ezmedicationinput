import { expect, it } from "vitest";
import { AdviceRelation, fromFhir, parseSig } from "../src";
import { parseInstructionGraphExtension } from "../src/instruction-graph-fhir";

const examples = [
  { locale: "en", predicates: ["If irritated,", "If redness develops,", "If needed,", "If irritated,"],
    actions: ["clean skin", "wash hands", "rinse the eye", "clean skin"] },
  { locale: "th", predicates: ["ถ้าระคายเคือง", "ถ้าผิวแดง", "ถ้าจำเป็น", "ถ้าระคายเคือง"],
    actions: ["ล้างหน้า", "ล้างมือ", "ล้างตา", "ล้างหน้า"] }
] as const;

for (const { locale, predicates, actions } of examples) {
  it.each([2, 3, 4])(`keeps each of %i consecutive fronted conditions with its own directive in ${locale}`, count => {
    const source = actions.slice(0, count).map((action, i) => predicates[i] + " " + action).join(" ");
    const parsed = parseSig(source, { locale });
    const restored = fromFhir(JSON.parse(JSON.stringify(parsed.fhirNext)), { locale });
    for (const graph of [parsed.meta.canonical.clauses[0].instructionGraph!,
      parseInstructionGraphExtension(parsed.fhir[0].extension)!, restored.meta.canonical.clauses[0].instructionGraph!]) {
      expect(graph.actions.map(a => source.slice(a.span.start, a.span.end))).toEqual(actions.slice(0, count));
      const conditions = graph.relations!.filter(r => r.kind === AdviceRelation.If);
      expect(conditions.map(c => c.toActionIndex)).toEqual(Array.from({ length: count }, (_, i) => i));
      expect(conditions.map(c => c.text)).toEqual(predicates.slice(0, count));
      expect(graph.connectorSpans ?? []).toHaveLength(0);
    }
  });
}

it.each(["and", "or"])("keeps the authored %s between separately conditioned directives", link => {
  const source = "If irritated, clean skin " + link + " if redness develops, wash hands";
  const graph = parseSig(source, { locale: "en" }).meta.canonical.clauses[0].instructionGraph!;
  expect(graph.relations!.filter(r => r.kind === AdviceRelation.If).map(r => r.toActionIndex)).toEqual([0, 1]);
  expect(graph.connectorSpans).toMatchObject([{ coordination: link === "or" ? "disjunction" : "conjunction" }]);
});
