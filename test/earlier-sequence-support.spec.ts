import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { AdviceForce, AdviceRelation } from "../src/types";
import { lexicalSign, type HpsgSign } from "../src/hpsg/signature";
import { earlierSequenceLink, signedDependencyPrefixDomain } from "../src/hpsg/signed-dependency-domain";

function sequence(n: number) {
  const tokens = tokenize("take " + "then take ".repeat(n));
  const starts: { sign: HpsgSign }[][] = tokens.map(() => []);
  let reads = 0;
  function add(i: number, end: number, link = false) {
    const span = { start: tokens[i].sourceStart, end: tokens[end - 1].sourceEnd };
    const sign = lexicalSign({ type: link ? "connector-sign" : "instruction-sign",
      rule: link ? "marker" : "command", tokens: tokens.slice(i, end),
      synsem: link ? { head: {}, valence: {}, cont: {
        instructionRelationMarkers: [{ kind: AdviceRelation.Then, sourceRange: span }]
      } } : { head: {}, cont: {}, valence: { instructionActions: [{
        span, sourceText: "take", force: AdviceForce.Sequence, predicate: { lemma: "take", semanticClass: "administration" }, args: []
      }] } } });
    starts[i].push({ get sign() { reads++; return sign; } });
    return sign;
  }
  for (let i = 0; i < tokens.length; i++) add(i, i + 1, i % 2 === 1);
  return { add, starts, choose: () => earlierSequenceLink(starts, tokens, tokens.length), reads: () => reads };
}

it("rejects crossing sequence boundaries without rereading every shorter prefix", () => {
  for (const n of [1, 2, 4, 8, 16, 32]) {
    const { add, choose, reads, starts } = sequence(n);
    for (let i = 0; i < 2 * n; i += 2) add(i, i + 2);
    expect(choose()).toBeUndefined();
    expect(reads()).toBeLessThanOrEqual(8 * n);
    starts[0].pop();
    expect(choose()?.cut).toBe(1);
  }
});

it("keeps actual alternate links and counts each same-row anchor once", () => {
  for (const n of [1, 2, 4, 8, 16, 32]) {
    const { add, starts, choose, reads } = sequence(3);
    const anchor = starts[4].pop()!;
    const signs = Array.from({ length: n }, () => add(4, 6, true));
    starts[4].push(anchor, anchor);
    const chosen = choose()!;
    expect(reads()).toBeLessThanOrEqual(4 * n + 24);
    expect(chosen.cut).toBe(5);
    const domain = signedDependencyPrefixDomain(chosen.connector, () => true, () => true, chosen.alternatives);
    const right = starts[6][0].sign;
    expect(domain.admits(4, 7)).toBe(true);
    expect(domain.admits(3, 7)).toBe(false);
    for (const sign of signs) expect(domain.admitsDaughters(sign, right)).toBe(true);
    expect(domain.admitsDaughters({ ...signs[0] }, right)).toBe(false);
    add(4, 7);
    expect(choose()?.cut).toBe(3);
  }
});
