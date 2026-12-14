import { expect, it } from "vitest";
import { instructionActionLexicalCandidates } from "../src/instruction-action-parser";
import { lexInput } from "../src/lexer/lex";
import { AdviceArgumentRole, type ParseOptions } from "../src/types";

const custom: ParseOptions = { instructionConceptMap: {
  "warm water and clean face": {
    code: "clinic-medium", role: AdviceArgumentRole.Substance, display: "clinic medium",
    aliases: ["clean water and clean skin", "cold water and swallow"]
  }
} };

it("retains both a licensed whole material and the action inside it", () => {
  const source = "Rinse with warm water and clean face";
  const plain = instructionActionLexicalCandidates(source).frames;
  expect(plain.map(f => f.sourceText)).toEqual(["Rinse with warm water", "clean face"]);
  const declared = instructionActionLexicalCandidates(source, custom).frames;
  expect(declared.map(f => f.sourceText)).toEqual([source, "clean face"]);
  expect(declared[0].args[0]).toMatchObject({ role: "substance", conceptId: "clinic-medium" });
  const mixed = instructionActionLexicalCandidates("Mix 1 sachet with cold water and swallow", custom).frames;
  expect(mixed.map(f => f.sourceText)).toEqual([
    "Mix 1 sachet with cold water", "Mix 1 sachet with cold water and swallow", "swallow"
  ]);
});

it.each(["stock", "registered", "trailing result"])("does not read every later material for every lexical head (%s)", mode => {
  const options = mode === "registered" ? custom : undefined;
  function inspect(count: number) {
    const parts: string[] = [];
    for (let i = 0; i < count; i++)
      parts.push(i % 2 ? "clean face before rinse with clean water" : "clean skin before rinse with warm water");
    const source = parts.join(" and ") + (mode === "trailing result" ? " until dry" : "") +
      " then do not take 1 tablet daily";
    let reads = 0;
    const tokens = lexInput(source, options).map(token => ({
      ...token, get canonical() { reads++; return token.canonical; }
    }));
    const { frames } = instructionActionLexicalCandidates(source, options, tokens);
    const rinses = frames.filter(f => f.predicate.lemma === "rinse");
    expect(rinses).toHaveLength(count);
    for (let i = 0; i < count; i++) {
      const medium = rinses[i].args.find(a => a.role === AdviceArgumentRole.Substance)!;
      expect(medium.text).toBe(i % 2 ? "clean water" : "warm water");
      expect(source.slice(medium.span!.start, medium.span!.end)).toBe(medium.text);
    }
    return reads;
  }
  const eight = inspect(8);
  expect(eight).toBeGreaterThan(0);
  expect(inspect(16)).toBeLessThan(2.25 * eight);
});
