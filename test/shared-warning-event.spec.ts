import { describe, expect, it } from "vitest";
import { fromFhir, parseSig } from "../src/index";
import { AdviceRelation } from "../src/types";

it("retains each warning's own temporal Activity without publishing an extra fragment", () => {
  const source = "Do not clean skin after rinse with warm water and clean face after rinse with clean water then take 1 tablet daily";
  const parsed = parseSig(source, { locale: "en" });
  for (const result of [parsed, fromFhir(JSON.parse(JSON.stringify(parsed.fhirNext)), { locale: "en" })]) {
    const graph = result.meta.canonical.clauses[0].instructionGraph!;
    expect(graph.actions.map(a => a.polarity)).toEqual(["negate", "negate"]);
    expect(graph.actions.map(a => a.args.filter(arg => arg.relation === AdviceRelation.After)
      .map(arg => arg.text))).toEqual([["rinse with warm water"], ["rinse with clean water"]]);
    expect(result.longText.match(/rinse with clean water/giu)).toHaveLength(1);
    expect(result.fhir[0].timing?.repeat?.frequency).toBe(1);
    expect(result.fhir[0].doseAndRate?.[0].doseQuantity?.value).toBe(1);
  }
});
