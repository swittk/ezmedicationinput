import { describe, expect, it, vi } from "vitest";
import { parseSig } from "../src/index";
import * as chartParser from "../src/hpsg/chart";
import { tokenize } from "../src/parser";
import { memberSigns } from "../src/hpsg/utterance-model";
import { synsemFeatureStructure } from "../src/hpsg/feature-structure";

describe("PRN successor retains its authored route", () => {
  it.each([
    { source: "Take 1 tablet daily for 7 days then intravenously as needed.", route: "47625008" },
    { source: "Instill 1 drop in the right eye daily for 7 days then orally as needed.", route: "26643006" }
  ])("keeps incompatible Method, Site and Amount unfilled: $source", ({ source, route }) => {
    const chart = vi.spyOn(chartParser, "parseHpsgChart");
    try {
      const parsed = parseSig(source);
      expect(parsed.meta.canonical.clauses).toHaveLength(2);
      const limit = tokenize(source).length;
      const full = chart.mock.results.flatMap(result => result.type === "return"
        ? result.value.signs.filter(sign => sign.span.start === 0 && sign.span.end === limit && sign.synsem.cont.utterance)
        : []);
      expect(full.length).toBeGreaterThan(0);
      for (const sign of full) {
        const value = sign.synsem.cont.utterance!;
        expect(value.pending).toBeUndefined();
        const first = value.members[0], target = value.members[value.members.length - 1];
        expect(target.phase).toBe(1);
        expect(target.synsem.head.route?.code).toBe(route);
        expect(target.synsem.head.route?.code).not.toBe(first.synsem.head.route?.code);
        expect(target.synsem.head.method).toBeUndefined();
        expect(target.synsem.head.dose).toBeUndefined();
        expect(target.synsem.valence.site).toBeUndefined();
        expect(target.synsem.valence.prn?.enabled).toBe(true);
        const native = memberSigns.get(target)!;
        expect(native.synsem).toBe(target.synsem);
        expect(native.fs.features.SYNSEM).toBe(synsemFeatureStructure(target.synsem));
      }
    } finally { chart.mockRestore(); }
  });
});
