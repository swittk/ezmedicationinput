import { expect, it } from "vitest";
import { parseSig } from "../src/index";

it.each(["Rinse with water after use.", "Use after meals. Rinse with clean water after use."])(
  "retains material source evidence on the selected instruction: %s", source => {
    const parsed = parseSig(source);
    const instructions = parsed.meta.canonical.clauses.flatMap(clause => clause.additionalInstructions ?? []);
    const evidence = instructions.flatMap(instruction => instruction.evidence ?? []);
    const authored = source.includes("clean") ? "Rinse with clean water" : "Rinse with water";
    const start = source.indexOf(authored);
    expect(evidence).toContainEqual(expect.objectContaining({ lexicalCategory: "instruction",
      spans: [{ start, end: start + authored.length, text: authored }] }));
  }
);
