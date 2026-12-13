import { describe, expect, it, vi } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, nextDueDoses, parseSig } from "../src/index";
import * as chartParser from "../src/hpsg/chart";
import { tokenize } from "../src/parser";
import type { HpsgSign } from "../src/hpsg/signature";
import { memberSigns } from "../src/hpsg/utterance-model";
import { synsemFeatureStructure } from "../src/hpsg/feature-structure";
import { HPSG_TYPE_SYSTEM, validateFeatureStructure } from "../src/hpsg/type-system";

describe("native PRN sequence Amount references", () => {
  it.each([
    "Take 1 tablet daily for 7 days then take as needed.",
    "รับประทาน 1 เม็ดวันละครั้ง 7 วัน จากนั้นเมื่อมีอาการปวด"
  ])("executes fresh native, R5 and R6 inputs without inventing PRN cadence: %s", source => {
    const parsed = parseSig(source);
    expect(parsed.meta.canonical.clauses).toHaveLength(2);
    const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z",
      timeZone: "UTC", limit: 20 };
    let expected: { due: unknown; wording: string[] } | undefined;
    for (const original of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const input: typeof original = JSON.parse(JSON.stringify(original));
      const before = JSON.stringify(input);
      const due = nextDueDoses(input, query);
      expect(due).toHaveLength(7);
      expect(nextDueDoses(input, { ...query, from: "2026-12-08T00:00:00Z" })).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage: input, durationValue: 14, durationUnit: FhirPeriodUnit.Day }))
        .toThrow(/frequency|timing|dosing time/i);
      const wording = ["en", "th"].map(locale => formatSig(input, "long", { locale, realizationMode: "normalized" }));
      const actual = { due, wording };
      if (expected) expect(actual).toEqual(expected);
      else expected = actual;
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([
    { source: "Take 1 tablet daily for 7 days then take as needed.", ambiguous: false },
    { source: "Take 1 tablet at 08:00 and half a tablet at 20:00 for 7 days then as needed.", ambiguous: true },
    { source: "Take 1 tablet at 08:00 and half of a tablet at 20:00 for 7 days then as needed.", ambiguous: true },
    { source: "Take 1 tablet at 08:00 and half a tabule at 20:00 for 7 days then as needed.",
      options: { unitMap: { tabule: "tab" } }, ambiguous: true },
    { source: "กิน 1 เม็ด เวลา 08:00 และ ครึ่งเม็ด เวลา 20:00 นาน 7 วัน จากนั้นเมื่อมีอาการปวด", ambiguous: true }
  ])("keeps native Amount and owner references in every complete utterance: $source", ({ source, ambiguous, options }) => {
    const original = chartParser.parseHpsgChart;
    const chart = vi.spyOn(chartParser, "parseHpsgChart");
    try {
      // The production chart can return a closed winner separately from
      // its intermediate signs. Check it and request all readings explicitly.
      const limit = tokenize(source).length;
      parseSig(source, options);
      const selected: HpsgSign[] = [];
      for (const result of chart.mock.results) {
        const best = result.type === "return" && result.value.best;
        if (best && best.span.start === 0 && best.span.end === limit) selected.push(best);
      }
      expect(selected.length).toBeGreaterThan(0);
      for (const sign of selected) expect(sign.synsem.cont.utterance).toBeDefined();
      chart.mockClear();
      chart.mockImplementation((context, grammar, config, closure, ranks) => {
        const exhaustive = { ...config, bestOnly: false };
        return original(context, grammar, exhaustive, closure, ranks);
      });
      parseSig(source, options);
      const full: HpsgSign[] = [];
      for (const result of chart.mock.results) {
        if (result.type !== "return") continue;
        for (const sign of result.value.signs)
          if (sign.span.start === 0 && sign.span.end === limit && sign.synsem.cont.utterance) full.push(sign);
      }
      expect(full.length).toBeGreaterThan(0);
      for (const sign of [...selected, ...full]) {
        expect(validateFeatureStructure(sign.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
        const value = sign.synsem.cont.utterance!;
        expect(value.pending).toBeUndefined();
        const target = value.members[value.members.length - 1];
        expect(target.phase).toBe(1);
        expect(target.synsem.valence.prn?.enabled).toBe(true);
        expect(target.synsem.head.schedule?.frequency).toBeUndefined();
        const native = memberSigns.get(target)!;
        expect(native.synsem).toBe(target.synsem);
        expect(native.fs.features.SYNSEM).toBe(synsemFeatureStructure(target.synsem));
        if (ambiguous) expect(target.synsem.head.dose).toBeUndefined();
        else {
          const first = value.members[0].synsem.head.dose!.actionBinding!;
          const selected = target.synsem.head.dose!.actionBinding!;
          expect(selected.frame).toBe(first.frame);
          expect(selected.argument).toBe(first.argument);
          expect(target.synsem.valence.instructionActions).toContain(selected.administration);
          expect(selected.administration).not.toBe(first.frame);
        }
      }
    } finally { chart.mockRestore(); }
  });
});
