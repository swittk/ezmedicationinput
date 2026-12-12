import { describe, expect, it } from "vitest";
import { MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL, parseSig } from "../src/index";

function hasTerminalAction(value: unknown, expected: number): boolean {
  if (!value || typeof value !== "object") return false;
  const row = value as { url?: string; extension?: { url?: string }[] };
  if (row.url === MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL)
    return row.extension?.filter(field => field.url === "action").length === expected;
  for (const child of Object.values(value)) if (hasTerminalAction(child, expected)) return true;
  return false;
}

describe("Closed terminal directive beside a measured procedure", () => {
  it("preserves the amount, both dayparts and the independent negative site action", () => {
    const text = "Shake bottle before use; pour product 1-2 mL into the palm; mix with a small amount of water; " +
      "rub to form foam; clean external intimate area; then rinse with clean water; " +
      "use in the morning in the evening. Do not douche the vagina";
    const result = parseSig(text, { locale: "en" });
    expect(result.fhir).toHaveLength(1);
    expect(result.fhir[0].timing?.repeat?.when).toEqual(["MORN", "EVE"]);
    expect(result.fhir[0].doseAndRate?.[0].doseRange).toMatchObject({
      low: { value: 1, code: "mL" }, high: { value: 2, code: "mL" }
    });
    const graph = result.meta.canonical!.clauses[0].instructionGraph!;
    expect(graph.actions.map(action => action.predicate.lemma)).toEqual(
      ["shake", "pour", "mix", "rub", "clean", "rinse", "douche"]);
    const warning = graph.actions[6];
    expect(warning.polarity).toBe("negate");
    expect(warning.sourceText).toBe("Do not douche the vagina");
    expect(warning.args[0].role).toBe("site");
    expect(result.longText).toContain("Do not douche the vagina.");
    expect(hasTerminalAction(result.fhir, 7)).toBe(true);
    expect(hasTerminalAction(result.fhirNext, 7)).toBe(true);
  });
});
