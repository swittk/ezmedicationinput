import { describe, expect, it } from "vitest";
import {
  AdviceRelation, formatSig, getMedicationLexerLocalePack, importCanonicalCourse,
  parseSig, registerMedicationLexerLocalePack
} from "../src";
import { realizeInstructionGraph } from "../src/instruction-graph";

describe("selected discourse ownership", () => {
  it("keeps the selected contrast before a post-dose warning without introducing a sequence", () => {
    const source = "Take 2 capsules daily, but do not drive.";
    const parsed = parseSig(source);
    const start = source.indexOf("but");
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.evidence.some(item => item.lexicalCategory === "instruction" &&
      item.spans.some(span => span.start === start && span.text === "but"))).toBe(true);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      const graph = member.syntax?.instructionGraph;
      expect(member.amounts?.[0].quantity?.value).toBe(2);
      expect(graph?.opaqueSpans).toEqual([{ start, end: start + 3, text: "but" }]);
      expect(graph?.relations?.some(link => link.kind === AdviceRelation.Then)).not.toBe(true);
      const text = formatSig(course, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toMatch(/\bbut do not drive\b/i);
      expect(text).not.toMatch(/\bthen\b/i);
    }
  });

  it("keeps a registered order between two warnings after the source vocabulary is restored", () => {
    const pack = getMedicationLexerLocalePack("en")!;
    const source = "Take 1 capsule daily. Do not drive & do not drink alcohol.";
    registerMedicationLexerLocalePack({
      ...pack,
      apply: (...args) => pack.apply(...args).map(word =>
        word.original === "&" ? { ...word, canonical: "then" } : word)
    });
    const parsed = (() => {
      try { return parseSig(source); }
      finally { registerMedicationLexerLocalePack(pack); }
    })();
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const course = importCanonicalCourse(input);
      const graph = course.stages[0].administrations[0].syntax?.instructionGraph;
      expect(graph?.actions.map(a => a.predicate.lemma)).toEqual(["drive", "drink"]);
      expect(graph?.relations).toMatchObject([{
        kind: AdviceRelation.Then, fromActionIndex: 0, toActionIndex: 1, text: "&"
      }]);
      expect(formatSig(course, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/do not drive; then avoid alcoholic drinks/i);
      expect(formatSig(course, "long", { locale: "th", realizationMode: "normalized" }))
        .toMatch(/ห้ามขับรถ.*จากนั้น.*หลีกเลี่ยงเครื่องดื่มแอลกอฮอล์/);
    }
  });

  it("honors a supplied order without connector spans and distinguishes implicit adjacency", () => {
    const sourceText = "Do not drive and do not drink alcohol.";
    const graph = parseSig(sourceText).meta.canonical.clauses[0].instructionGraph!;
    const start = sourceText.indexOf("and");
    const link = { kind: AdviceRelation.Then, fromActionIndex: 0, toActionIndex: 1,
      text: "and", span: { start, end: start + 3 } };
    const supplied = { sourceText, actions: graph.actions, relations: [link] };
    expect(realizeInstructionGraph(supplied, "en")).toMatch(/do not drive; then do not drink alcohol/i);
    expect(realizeInstructionGraph({ ...supplied, relations: [{ ...link, implicit: true }] }, "en"))
      .toMatch(/do not drive\. do not drink alcohol/i);
    expect(realizeInstructionGraph(graph, "en")).toMatch(/do not drive\. do not drink alcohol/i);
  });
});
