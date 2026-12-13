import { expect, it } from "vitest";
import { amountDaughterRelation } from "../src/hpsg/amount-relation";
import { DaughterRelationIndex } from "../src/hpsg/daughter-relation";
import type { HpsgSign } from "../src/hpsg/signature";

function amount(value: number, bound: boolean) {
  const binding = bound ? { frame: { predicate: { semanticClass: "ingest" } }, argument: {} } : undefined;
  return { synsem: { head: { dose: { value, actionBinding: binding } }, cont: {}, valence: {} } } as HpsgSign;
}

it("joins bare doses by value and leaves independent selected actions available", () => {
  for (const left of [true, false]) for (const n of [1, 2, 4, 8, 16, 32, 64]) {
    const entries = Array.from({ length: n }, (_, i) => ({ sign: amount(i + 1, false) }));
    const relation = amountDaughterRelation();
    let attempts = 0;
    const index = new DaughterRelationIndex<typeof entries[number]>({
      ...relation, admits(a, b) { attempts++; return relation.admits(a, b); }
    });
    for (let i = 0; i < n; i++) {
      const seen: typeof entries = [];
      index.select(amount(i + 1, true), left, entries, rows => seen.push(...rows));
      expect(seen).toEqual([entries[i]]);
    }
    expect(attempts).toBeLessThanOrEqual(2 * n - 1);
    const separate = { sign: amount(n + 1, true) };
    entries.push(separate);
    const seen: typeof entries = [];
    index.select(amount(1, true), left, entries, rows => seen.push(...rows));
    expect(seen).toEqual([entries[0], separate]);
  }
});
