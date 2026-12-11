import { describe, expect, it } from "vitest";
import { MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL, parseSig } from "../src/index";

function wireGraphFields(value: unknown, out: { actions: number; links: unknown[] }[] = []) {
  if (!value || typeof value !== "object") return out;
  const row = value as { url?: string; extension?: { url: string; extension?: { url: string; valueCode?: string }[] }[] };
  if (row.url === MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL && row.extension) {
    out.push({ actions: row.extension.filter(e => e.url === "action").length,
      links: row.extension.filter(e => e.url === "connector")
        .map(e => e.extension?.find(field => field.url === "coordination")?.valueCode) });
    return out;
  }
  for (const child of Object.values(value)) wireGraphFields(child, out);
  return out;
}

describe("Whole authored action coordination", () => {
  const group = ["rub the eye", "touch the applicator", "wash the face", "wipe the lips"];
  for (const [word, relation] of [["and", "conjunction"], ["or", "disjunction"]]) {
    it("retains each authored " + word + " edge, including between repeated sequences", () => {
      const input = group.concat(group).join(" " + word + " ");
      const result = parseSig("R" + input.slice(1) + ".", { locale: "en" });
      const clauses = result.meta.canonical!.clauses;
      expect(clauses).toHaveLength(1);
      expect(clauses[0].instructionGraph?.actions).toHaveLength(8);
      expect(clauses[0].instructionGraph?.connectorSpans?.map(e => e.coordination))
        .toEqual(Array(7).fill(relation));
      for (const wire of [result.fhir, result.fhirNext]) {
        expect(wireGraphFields(wire)).toEqual([{ actions: 8, links: Array(7).fill(relation) }]);
      }
      expect(result.fhir.every(row => !row.timing && !row.doseAndRate?.length)).toBe(true);
    });
  }
  it("does not collapse alternatives with their own prescribed doses and times", () => {
    const result = parseSig("Take 1 tablet at 8 am or take 2 tablets at 8 pm.", { locale: "en" });
    expect(result.meta.canonical!.clauses).toHaveLength(2);
    expect(result.fhir).toHaveLength(2);
    expect(result.fhir.map(row => row.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([1, 2]);
  });
});
