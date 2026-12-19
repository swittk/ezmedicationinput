import { selectedActionOrigin } from "../src/action-origin";
import "../src/index";
import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { ParserState } from "../src/parser-state";
import { lexInput } from "../src/lexer/lex";
import { parseHpsgClause } from "../src/hpsg/clause-parser";
import { connectorLexicalRule } from "../src/hpsg/rules/core-rules";
import { proceduralActionLexicalRule } from "../src/hpsg/rules/instruction-rules";
import { nativeUnificationContext } from "../src/hpsg/native-unification-context";
import { combineSigns, unificationDaughterPorts } from "../src/hpsg/unification";
import { selectedActionOccurrences } from "../src/hpsg/action-binding";
import type { HpsgClauseContext } from "../src/hpsg/rule-context";
import type { HpsgMotherAcceptance, HpsgSign } from "../src/hpsg/signature";

for (const word of ["then", "and"] as const) for (const deferred of [false, true]) {
  it("retains actual Action owners and the selected " + word + " marker (deferred " + deferred + ")", () => {
    const source = "rinse mouth " + word + " clean skin";
    const tokens = tokenize(source);
    const cut = tokens.findIndex(token => token.original === word);
    const context = (): HpsgClauseContext => ({
      state: new ParserState(source, tokens), tokens, rawTokens: lexInput(source),
      limit: tokens.length, dateSpans: [], clinicalCache: {},
      deps: { sourceText: (start: number, end: number) => source.slice(start, end),
        sourceTokens: tokens } as HpsgClauseContext["deps"]
    });
    const readings = [context(), context()].map(c => {
      const left = parseHpsgClause({ ...c, limit: cut })!;
      const marker = connectorLexicalRule().match(c, cut)
        .find(sign => word === "then" ? sign.synsem.cont.instructionRelationMarkers?.length : sign.synsem.cont.coordinationMarker)!;
      const right = proceduralActionLexicalRule().match(c, cut + 1)
        .find(sign => sign.span.end === tokens.length)!;
      expect(left).toBeDefined(); expect(marker).toBeDefined(); expect(right).toBeDefined();
      expect(left.synsem.valence.instructionActions).toHaveLength(1);
      expect(right.synsem.valence.instructionActions).toHaveLength(1);
      return { left, marker, right };
    });
    const leftOwner = readings.map(r => r.left.synsem.valence.instructionActions![0]);
    const rightOwner = readings.map(r => r.right.synsem.valence.instructionActions![0]);
    expect(selectedActionOrigin(leftOwner[0])).not.toBe(selectedActionOrigin(leftOwner[1]));
    expect(selectedActionOrigin(rightOwner[0])).not.toBe(selectedActionOrigin(rightOwner[1]));
    const deps = nativeUnificationContext(context().deps);
    const ports = unificationDaughterPorts(deps, false);
    expect(ports.right(readings[0].marker)).toBe(ports.right(readings[1].marker));
    expect(ports.left(readings[0].marker)).toBe(ports.left(readings[1].marker));
    expect(ports.left(readings[0].left)).not.toBe(ports.left(readings[1].left));
    expect(ports.right(readings[0].right)).not.toBe(ports.right(readings[1].right));
    const observe: HpsgMotherAcceptance = () => true;
    const accept = deferred ? Object.assign(observe, { nativeInstructionRelations: true as const }) : observe;
    function typed(mother: HpsgSign, left: HpsgSign, right: HpsgSign) {
      expect(mother).toBeDefined();
      expect(mother.fs.features.LEFT_DTR).toBe(left.fs);
      expect(mother.fs.features.RIGHT_DTR).toBe(right.fs);
      const actual = left.tokens.concat(right.tokens);
      expect(mother.tokens).toHaveLength(actual.length);
      for (let i = 0; i < actual.length; i++) expect(mother.tokens[i]).toBe(actual[i]);
    }
    const outputs: HpsgSign[] = [];
    for (const [l, m, r] of [[0, 0, 0], [1, 1, 1], [0, 1, 0], [1, 0, 1], [0, 1, 1], [1, 0, 0], [0, 0, 0]]) {
      const left = readings[l].left, marker = readings[m].marker, right = readings[r].right;
      let root: HpsgSign;
      if (word === "then") {
        const marked = combineSigns(left, marker, deps, "hpsg.phrase.unify-adjacent", accept)!;
        typed(marked, left, marker);
        root = combineSigns(marked, right, deps, "hpsg.phrase.unify-adjacent", accept)!;
        typed(root, marked, right);
      } else {
        const marked = combineSigns(marker, right, deps, "hpsg.phrase.unify-adjacent", accept)!;
        typed(marked, marker, right);
        root = combineSigns(left, marked, deps, "hpsg.phrase.unify-adjacent", accept)!;
        typed(root, left, marked);
      }
      const actions = root.synsem.valence.instructionActions!;
      const occurrences = selectedActionOccurrences(actions);
      expect(actions).toHaveLength(2);
      expect(occurrences.current(leftOwner[l])).toBe(actions[0]);
      expect(occurrences.current(rightOwner[r])).toBe(actions[1]);
      expect(occurrences.current(leftOwner[1 - l])).toBeUndefined();
      expect(occurrences.current(rightOwner[1 - r])).toBeUndefined();
      if (word === "then") {
        const edge = root.synsem.cont.instructionRelations![0];
        expect(edge.from.action).toBe(actions[0]);
        expect(edge.to.action).toBe(actions[1]);
        expect(edge.sourceRange).toBe(marker.synsem.cont.instructionRelationMarkers![0].sourceRange);
      } else {
        const edge = root.synsem.valence.instructionCoordinations![0];
        expect(edge.left).toBe(actions[0]);
        expect(edge.right).toBe(actions[1]);
        expect(edge.sourceRange).toBe(marker.synsem.cont.coordinationMarker!.sourceRange);
      }
      outputs.push(root);
    }
    expect(outputs[6].synsem).toEqual(outputs[0].synsem);
    expect(outputs[6].evidence).toEqual(outputs[0].evidence);
    if (word === "then") expect(outputs[0].synsem.cont.instructionRelations![0].sourceRange)
      .toBe(readings[0].marker.synsem.cont.instructionRelationMarkers![0].sourceRange);
    else expect(outputs[0].synsem.valence.instructionCoordinations![0].sourceRange)
      .toBe(readings[0].marker.synsem.cont.coordinationMarker!.sourceRange);
  });
}
