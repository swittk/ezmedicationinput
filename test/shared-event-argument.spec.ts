import { expect, it, vi } from "vitest";
import { parseSig } from "../src/index";
import { tokenize } from "../src/parser";
import * as chart from "../src/hpsg/chart";

it.each([
  ["Wash hands before and after use", "en", "before", "after", "use"],
  ["Wash hands after and before dialysis", "en", "after", "before", "dialysis"],
  ["Wash hands before and after use then rinse with water", "en", "before", "after", "use"],
  ["ล้างมือก่อนและหลังใช้ยา แล้วล้างด้วยน้ำสะอาดหลังใช้", "th", "before", "after", "ใช้ยา"]
] as const)("requires both governors of the shared activity in every full reading of %s",
  (source, locale, first, second, object) => {
    const probe = vi.spyOn(chart, "parseHpsgChart");
    try {
      parseSig(source, { locale });
      const tokens = tokenize(source, { locale });
      const roots = probe.mock.results.flatMap(result => result.type === "return"
        ? result.value.signs.filter(s => s.span.start === 0 && s.span.end === tokens.length) : []);
      expect(roots.length).toBeGreaterThan(0);
      for (const { synsem } of roots) {
        const pair = synsem.cont.eventSelections?.find(e => e.kind === "relation-coordination");
        expect(pair?.daughters.map(d => d.relation)).toEqual([first, second]);
        for (const { nominal } of pair!.daughters) {
          expect(source.slice(tokens[nominal.start].sourceStart, tokens[nominal.end - 1].sourceEnd)).toBe(object);
        }
      }
    } finally {
      probe.mockRestore();
    }
  });

it("keeps a fronted pair available to the following action", () => {
  const result = parseSig("ก่อนและหลังใช้ยา ล้างมือ");
  const wash = result.meta.canonical.clauses[0].instructionGraph?.actions.find(a => a.predicate.lemma === "wash");
  expect(wash?.args.filter(a => a.conceptId === "use").map(a => a.relation)).toEqual(["before", "after"]);
});
