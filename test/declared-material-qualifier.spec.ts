import { expect, it } from "vitest";
import { fromFhir, parseSig } from "../src";
import { AdviceArgumentRole, type MedicationInstructionConceptInput } from "../src/types";
import { parseInstructionGraphExtension } from "../src/instruction-graph-fhir";

const water = { role: AdviceArgumentRole.Material, code: "water-local", display: "water", i18n: { th: "น้ำ" } };

function graphs(source: string, full = false) {
  const instructionConceptMap: Record<string, MedicationInstructionConceptInput> = full
    ? { water, "warm water": { ...water, code: "warm-water-local", display: "warm water" } }
    : { water };
  const parsed = parseSig(source, { locale: "en", instructionConceptMap });
  const restored = fromFhir(JSON.parse(JSON.stringify(parsed.fhirNext)), { locale: "en" });
  return [parsed.meta.canonical.clauses[0].instructionGraph!,
    parseInstructionGraphExtension(parsed.fhir[0].extension)!,
    restored.meta.canonical.clauses[0].instructionGraph!];
}

it("keeps a qualified material and the independently negated instruction", () => {
  for (const graph of graphs("Rinse with warm water before use. Do not swallow")) {
    expect(graph.actions).toHaveLength(2);
    expect(graph.actions[0]).toMatchObject({ predicate: { lemma: "rinse" } });
    expect(graph.actions[0].args).toContainEqual(expect.objectContaining({
      role: "material", relation: "with", text: "warm water", conceptId: "water-local"
    }));
    expect(graph.actions[1]).toMatchObject({ predicate: { lemma: "swallow" }, polarity: "negate" });
  }
});

it("preserves a complete supplied nominal and keeps the next action independent", () => {
  for (const graph of graphs("Mix with warm water then wash hands", true)) {
    expect(graph.actions[0].args).toContainEqual(expect.objectContaining({
      role: "material", relation: "with", text: "warm water", conceptId: "warm-water-local"
    }));
    expect(graph.actions[1].predicate.lemma).toBe("wash");
  }
});

it("preserves an imperative outside the governed nominal", () => {
  for (const graph of graphs("Warm water and mix with the powder")) {
    expect(graph.actions[0].predicate.lemma).toBe("warm");
    expect(graph.actions[1].predicate.lemma).toBe("mix");
  }
});

it.each(["and", "or"])("preserves local activities under both guards joined by %s", link => {
  const source = "If irritated, clean skin after rinse with warm water " + link +
    " if redness develops, wash hands after rinse with clean water.";
  for (const graph of graphs(source)) {
    expect(graph.actions).toHaveLength(2);
    expect(graph.actions[0].args).toContainEqual(expect.objectContaining({
      role: "activity", relation: "after", text: "rinse with warm water"
    }));
    expect(graph.actions[1].args).toContainEqual(expect.objectContaining({
      role: "activity", relation: "after", text: "rinse with clean water"
    }));
    expect(graph.connectorSpans?.some(span =>
      span.coordination === (link === "or" ? "disjunction" : "conjunction"))).toBe(true);
  }
}, 30000);
