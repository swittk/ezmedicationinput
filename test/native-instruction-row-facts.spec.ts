import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { ParserState } from "../src/parser-state";
import { lexInput } from "../src/lexer/lex";
import { proceduralActionLexicalRule } from "../src/hpsg/rules/instruction-rules";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { prepareInstructionCandidates } from "../src/hpsg/procedural-context";
import { selectedActionOrigin, selectedActionPredecessor } from "../src/hpsg/action-binding";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";

function nativeReadings() {
  const source = "rinse with clean water", tokens = tokenize(source);
  const context: HpsgClauseContext = {
    state: new ParserState(source, tokens), tokens, rawTokens: lexInput(source),
    limit: tokens.length, dateSpans: [], clinicalCache: {},
    deps: nativeUnificationContext({
      sourceText: (start: number, end: number) => source.slice(start, end), sourceTokens: tokens
    } as HpsgClauseContext["deps"])
  };
  // Match the native grammar's lexical valence and Event preparation.
  prepareInstructionCandidates(context);
  context.clinicalCache.eventDaughters = { words: [] };
  const signs = proceduralActionLexicalRule().match(context, 0);
  const first = signs.find(sign => sign.span.end === tokens.length &&
    sign.evidence[0].rule === "hpsg.lex.action.directiveComplement")!;
  const second = signs.find(sign => sign.span.end === tokens.length &&
    sign.evidence[0].rule === "hpsg.lex.patientInstruction.procedure")!;
  expect(first).toBeDefined();
  expect(second).toBeDefined();
  return { first, second };
}

// The recipient-choice regression in native-recipient-frontier.spec.ts needs
// one actual Rinse owner before attaching its scalp/wound choice. Different
// lexical proofs retain their own typed evidence without inventing owners.
it("shares the actual Event binding across lexical row proofs and retains both typed witnesses", () => {
  const { first, second } = nativeReadings();
  const a = first.synsem.valence.instructionActions![0], b = second.synsem.valence.instructionActions![0];
  expect(first).not.toBe(second);
  expect(first.fs.features.LEFT_DTR).not.toBe(second.fs.features.LEFT_DTR);
  expect(first.evidence[0].rule).toBe("hpsg.lex.action.directiveComplement");
  expect(second.evidence[0].rule).toBe("hpsg.lex.patientInstruction.procedure");
  expect(selectedActionOrigin(a)).toBe(selectedActionOrigin(b));
  expect(selectedActionPredecessor(a)).toBe(selectedActionPredecessor(b));
  expect(a.args[0]).toBe(b.args[0]);
  const x = first.synsem.cont.eventSelections![0], y = second.synsem.cont.eventSelections![0];
  expect(x.daughters).toBe(y.daughters);
  expect(x.source).toBe(y.source);
  expect(x.arguments).toBe(y.arguments);
  expect(a.predicate.lemma).toBe("rinse");
  expect(a.args[0].conceptId).toBe("clean_water");
  expect(a).toBe(b);
  expect(x.owner).toBe(a);
  expect(y.owner).toBe(b);
  expect(x.instruction).toBe(y.instruction);
  expect(x.instruction!.frames![0]).toBe(a);
  expect(first.synsem.valence.instructions![0]).toBe(x.instruction);
  expect(second.synsem.valence.instructions![0]).toBe(y.instruction);
});

it("keeps separately selected native Action and Event occurrences independent", () => {
  const first = nativeReadings().first, second = nativeReadings().first;
  const a = first.synsem.valence.instructionActions![0], b = second.synsem.valence.instructionActions![0];
  expect(a).toEqual(b);
  expect(a).not.toBe(b);
  expect(selectedActionOrigin(a)).not.toBe(selectedActionOrigin(b));
  expect(a.args[0]).not.toBe(b.args[0]);
  const x = first.synsem.cont.eventSelections![0], y = second.synsem.cont.eventSelections![0];
  expect(x.daughters).not.toBe(y.daughters);
  expect(x.source).not.toBe(y.source);
  expect(x.owner).toBe(a);
  expect(y.owner).toBe(b);
});
