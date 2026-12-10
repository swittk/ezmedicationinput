import { expect, it } from "vitest";
import { fromFhir, parseSig } from "../src/index";
import { parseInstructionGraphExtension } from "../src/instruction-graph-fhir";

it.each(["and", "or"])("keeps separate guarded Activity recipients across %s", join => {
  const source = "If irritated, clean skin after rinse with warm water " + join +
    " if redness develops, wash hands after rinse with clean water.";
  const parsed = parseSig(source, { locale: "en" });
  for (const value of [parsed, fromFhir(JSON.parse(JSON.stringify(parsed.fhirNext)), { locale: "en" })]) {
    if (join === "or") expect(value.longText).toContain("warm water or if redness develops");
    for (const graph of [value.meta.canonical.clauses[0].instructionGraph!,
      parseInstructionGraphExtension(value.fhir[0].extension)!]) {
      expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["clean", "wash"]);
      expect(graph.relations?.filter(r => r.kind === "if").map(r => r.toActionIndex)).toEqual([0, 1]);
      expect(graph.actions.map(a => a.args.find(arg => arg.role === "activity")?.text))
        .toEqual(["rinse with warm water", "rinse with clean water"]);
    }
  }
});
