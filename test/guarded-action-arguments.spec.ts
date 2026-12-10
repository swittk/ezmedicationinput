import { expect, it } from "vitest";
import { instructionActionLexicalCandidates } from "../src/instruction-action-parser";

it.each(["and", "or"])("keeps the following %s guard outside the selected Substance", connector => {
  const source = "If irritated, clean skin after rinse with warm water " + connector +
    " if redness develops, wash hands after rinse with clean water.";
  const rinses = instructionActionLexicalCandidates(source, { locale: "en" }).frames
    .filter(frame => frame.predicate.lemma === "rinse");
  expect(rinses.map(a => a.args.find(arg => arg.role === "substance")?.text))
    .toEqual(["warm water", "clean water"]);
  for (const frame of rinses) {
    const substance = frame.args.find(arg => arg.role === "substance")!;
    expect(substance.span!.end).toBe(frame.span.end);
    expect(source.slice(substance.span!.start, substance.span!.end)).toBe(substance.text);
  }
});

it("keeps the next predicate and coordinator outside the preceding container", () => {
  const source = "ถ้าระคายเคือง ล้างหน้า หลังเขย่าขวด และถ้าผิวแดง ล้างมือ หลังเขย่าขวด";
  const actions = instructionActionLexicalCandidates(source, { locale: "th" }).frames;
  const shakes = actions.filter(frame => frame.predicate.lemma === "shake");
  expect(shakes.map(a => a.args.map(arg => [arg.role, arg.text])))
    .toEqual([[["container", "ขวด"]], [["container", "ขวด"]]]);
});
