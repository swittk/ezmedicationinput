import { preserveSelectedActionOrigin } from "../src/action-origin";
import { expect, it } from "vitest";
import { tokenize, clauseProjectionDependencies, clauseProjectionPresentation } from "../src/parser";
import { ParserState } from "../src/parser-state";
import { projectHpsgSignToState } from "../src/hpsg/projection";
import { lexicalSign, type HpsgSign, type HpsgSynsem } from "../src/hpsg/signature";
import { featureAtom } from "../src/hpsg/type-system";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { NEGATIVE_SITE_ELLIPSIS_PHRASE_RULE as rule } from "../src/hpsg/rules/instruction-rules";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import { AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, type AdviceFrame } from "../src/types";

it("shares an omitted verb occurrence while publishing the current source proof and rank", () => {
  const input = "Apply to skin, not to eyes", tokens = tokenize(input);
  const frame: AdviceFrame = { force: AdviceForce.Sequence, predicate: { lemma: "apply", semanticClass: "administration" },
    args: [{ role: AdviceArgumentRole.Site, text: "skin", relation: AdviceRelation.To, span: { start: 9, end: 13 } }],
    span: { start: 0, end: 13 }, sourceText: "Apply to skin" };
  const synsem: HpsgSynsem = { head: { method: { verb: "apply", headClass: "administration",
    sourceRange: { start: 0, end: 5 } } }, valence: { instructionActions: [frame],
    site: { text: "skin", range: { start: 9, end: 13 }, actionOwner: frame } }, cont: {
    coordinationMarker: { coordination: "conjunction", sourceRange: { start: 13, end: 14 }, implicit: true }
  } };
  const omission: HpsgSynsem = { head: {}, valence: { instructionSiteEllipsis: {
    span: { start: 15, end: input.length }, text: input.slice(15),
    argument: { role: AdviceArgumentRole.Site, relation: AdviceRelation.To,
      text: "eyes", span: { start: 22, end: input.length } }
  } }, cont: {} };
  const context = { tokens, limit: tokens.length, state: { input }, clinicalCache: {},
    deps: nativeUnificationContext({ sourceTokens: tokens,
      sourceText: (start: number, end: number) => input.slice(start, end),
      normalizeSiteText: (text: string) => text,
      isCompatibleRouteRefinement: (a: string | undefined, b: string) => !a || a === b
    } as HpsgClauseContext["deps"]) } as HpsgClauseContext;
  const left = lexicalSign({ type: "instruction-sign", tokens: tokens.slice(0, 4), rule: "test.antecedent", synsem });
  const right = lexicalSign({ type: "instruction-sign", tokens: tokens.slice(4), rule: "test.omission", synsem: omission });
  let selected: AdviceFrame | undefined, firstScore: number | undefined;
  for (let rank = 0; rank < 32; rank++) {
    const current = rank % 2 ? preserveSelectedActionOrigin(frame, { ...frame }) : frame;
    const a = { ...left, score: left.score + rank, fs: { ...left.fs },
      synsem: { ...synsem, valence: { ...synsem.valence, instructionActions: [current] } } };
    const b = { ...right, fs: { ...right.fs, features: { ...right.fs.features, WITNESS: featureAtom(rank, "number") } } };
    const result = rule.combine(context, a, b)!;
    expect(result).toBeDefined();
    expect(result.fs.features.LEFT_DTR).toBe(a.fs);
    const actual = result.fs.features.RIGHT_DTR;
    expect(actual?.kind).toBe("node");
    if (actual?.kind !== "node") throw new Error("Missing actual omission daughter");
    expect(actual.features.WITNESS).toBe(b.fs.features.WITNESS);
    if (rank === 0) {
      const pending = result.synsem.valence.instructions?.find(row => row.wordingIntent === "selected-action");
      expect(pending?.text).toBe("not to eyes");
      const state = new ParserState(input, tokens);
      const rendered: AdviceFrame[] = [];
      projectHpsgSignToState(result, state, tokens, clauseProjectionDependencies(state), {
        ...clauseProjectionPresentation(),
        renderSelectedInstruction: frame => { rendered.push(frame); return "Do not apply to eyes"; }
      });
      expect(rendered).toEqual(pending?.frames);
      expect(state.additionalInstructions).toContainEqual(expect.objectContaining({ text: "Do not apply to eyes" }));
      expect(state.additionalInstructions.find(row => row.text === "Do not apply to eyes"))
        .not.toHaveProperty("wordingIntent");
    }
    const frames = result.synsem.valence.instructionActions!;
    expect(frames[0]).toBe(current);
    const negative = frames.find(action => action.polarity === AdvicePolarity.Negate)!;
    expect(negative).toMatchObject({ predicate: frame.predicate, args: [omission.valence.instructionSiteEllipsis!.argument] });
    selected ??= negative;
    expect(negative).toBe(selected);
    firstScore ??= result.score;
    expect(result.score - firstScore).toBe(rank);
  }
  const relation = rule.daughterRelation(context);
  if (!("left" in relation)) throw new Error("Missing Site relation");
  const wrong: HpsgSign = { ...left, synsem: { ...synsem, valence: { ...synsem.valence,
    instructionActions: [{ ...frame, polarity: AdvicePolarity.Negate }] } } };
  expect(relation.admits(relation.left(wrong), relation.right(right))).toBe(false);
  expect(rule.combine(context, wrong, right)).toBeUndefined();
});
