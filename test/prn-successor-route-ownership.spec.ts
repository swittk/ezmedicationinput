import { describe, expect, it, vi } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src/index";
import type { HpsgSign } from "../src/hpsg/signature";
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
      // A best-only request may select its full root from the forest
      // without copying that root into the live agenda. Inspect both the
      // selected proof and every full utterance actually materialized.
      const full = new Set<HpsgSign>();
      let selected = false;
      for (const result of chart.mock.results) {
        if (result.type !== "return") continue;
        const { best, signs } = result.value;
        if (best?.span.start === 0 && best.span.end === limit) {
          expect(best.synsem.cont.utterance).toBeDefined();
          selected = true;
          full.add(best);
        }
        for (const sign of signs ?? [])
          if (sign.span.start === 0 && sign.span.end === limit && sign.synsem.cont.utterance) full.add(sign);
      }
      expect(selected).toBe(true);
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

      const from = "2027-01-01T00:00:00Z";
      const query = { from, orderedAt: from, timeZone: "UTC", limit: 10 };
      for (const view of [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
        structuredClone(parsed.fhirNext)]) {
        const { stages } = importCanonicalCourse(view);
        expect(stages.map(s => s.administrations.length)).toEqual([1, 1]);
        const successor = stages[1].administrations[0];
        expect(successor.route?.coding).toContainEqual(expect.objectContaining({ code: route }));
        expect(successor.asNeeded).toBe(true);
        expect(successor.amounts).toBeUndefined();
        expect(successor.method).toBeUndefined();
        expect(nextDueDoses(view, query)).toHaveLength(7);
        expect(() => calculateTotalUnits({ ...query, dosage: view, durationValue: 10, durationUnit: FhirPeriodUnit.Day }))
          .toThrowError(expect.objectContaining({ code: "timing-required" }));
      }
    } finally { chart.mockRestore(); }
  });
});
