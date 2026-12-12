import { describe, expect, it } from "vitest";
import { MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL, parseSig } from "../src/index";

interface Field { url?: string; extension?: Field[]; valueCode?: string }
function findGraph(value: unknown): Field | undefined {
  if (!value || typeof value !== "object") return;
  const row = value as Field;
  if (row.url === MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL) return row;
  for (const child of Object.values(value)) {
    const graph = findGraph(child);
    if (graph) return graph;
  }
}

describe("Typed Action cover for opaque coordination fallbacks", () => {
  const members = ["ขยี้ตา", "จับปลายหลอด", "ล้างหน้า", "เช็ดริมฝีปาก"];
  for (const [marker, kind] of [["และ", "conjunction"], ["หรือ", "disjunction"]]) {
    it(`keeps each Thai ${marker} Action signed and keeps the actual tube tip argument`, () => {
      const source = "ห้าม" + members.concat(members, members).join(` ${marker} `);
      const parsed = parseSig(source, { locale: "th" });
      expect(parsed.meta.canonical!.clauses).toHaveLength(1);
      const graph = parsed.meta.canonical!.clauses[0].instructionGraph!;
      const expected = ["rub", "touch", "wash", "wipe"];
      expect(graph.actions.map(a => a.predicate.lemma)).toEqual(expected.concat(expected, expected));
      expect(graph.actions.every(a => a.polarity === "negate")).toBe(true);
      expect(graph.actions.filter(a => a.predicate.lemma === "touch")
        .map(a => [a.sourceText, a.args[0].conceptId])).toEqual(Array(3).fill(["จับปลายหลอด", "tube-tip"]));
      const coordination = Array(11).fill(kind);
      expect(graph.connectorSpans?.map(edge => edge.coordination)).toEqual(coordination);
      for (const value of [parsed.fhir, parsed.fhirNext]) {
        const fields = findGraph(value)?.extension;
        expect(fields?.filter(field => field.url === "action")).toHaveLength(12);
        expect(fields?.filter(field => field.url === "connector")
          .map(field => field.extension?.find(v => v.url === "coordination")?.valueCode)).toEqual(coordination);
      }
      expect(parsed.fhir.every(row => !row.timing && !row.doseAndRate?.length)).toBe(true);
    });
  }
  it("does not turn a Thai stopwatch instruction into a Touch action", () => {
    const parsed = parseSig("จับเวลา 5 นาที", { locale: "th" });
    expect(parsed.longText).toBe("จับเวลา 5 นาที");
    for (const clause of parsed.meta.canonical!.clauses)
      expect(clause.instructionGraph?.actions.some(a => a.predicate.lemma === "touch")).not.toBe(true);
  });
  it("uses the caller's declared Object license, with or without a nominal article", () => {
    const options = { locale: "en", instructionActionMap: {
      testcontact: { code: "testcontact", semanticClass: "contact", display: "Test contact",
        objectLicensedAliases: { testcontact: ["tube-tip"] } }
    } };
    for (const source of ["Do not testcontact tube tip", "Do not testcontact the tube tip"]) {
      const graph = parseSig(source, options).meta.canonical!.clauses[0].instructionGraph!;
      expect(graph.actions.some(action => action.predicate.lemma === "testcontact" &&
        action.args[0]?.conceptId === "tube-tip")).toBe(true);
    }
    const unrelated = parseSig("Do not testcontact the wall", options);
    expect(unrelated.meta.canonical!.clauses.some(clause => clause.instructionGraph?.actions
      .some(action => action.predicate.lemma === "testcontact"))).toBe(false);
  });
});
