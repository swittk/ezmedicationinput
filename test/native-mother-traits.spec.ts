import { expect, it } from "vitest";
import { parseHpsgChart } from "../src/hpsg/chart";
import { lexicalSign } from "../src/hpsg/signature";
import { tokenize } from "../src/parser";

it("routes independent site support and warnings before comparing lexical meanings", () => {
  for (const n of [1, 2, 4, 8, 16, 32]) for (const bySite of [true, false]) {
    const tokens = tokenize("one ".repeat(n));
    const base = lexicalSign({ type: "site-sign", rule: "site", tokens, synsem: { head: {}, valence: {}, cont: {} } });
    let projections = 0;
    function reading(i: number, score: number) {
      const indices = [bySite ? i : 0], warnings = [bySite ? "unresolved" : "warning-" + i];
      return { ...base, score,
        get siteTokenIndices() { projections++; return indices; },
        get warnings() { projections++; return warnings; }
      };
    }
    const first = Array.from({ length: n }, (_, i) => reading(i, 1));
    const stronger = Array.from({ length: n }, (_, i) => reading(i, 2));
    const row = first.concat(stronger.slice().reverse());
    const result = parseHpsgChart({ tokens }, {
      lexicalRules: [{ id: "test", type: "site-sign", match: (_, i) => i === 0 ? row : [] }],
      phraseRules: []
    }, { limit: tokens.length }, undefined, true);
    expect(result.signs).toHaveLength(n);
    for (let i = 0; i < n; i++) expect(result.signs[i]).toBe(stronger[i]);
    // One projection per input, promotion and exact checks of the
    // replacement are allowed. Pairwise comparison of the row is not.
    expect(projections).toBeLessThanOrEqual(24 * n);
  }
});
