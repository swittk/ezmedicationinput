import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdviceModality, AdvicePolarity, AdviceRelation, FhirPeriodUnit,
  buildInstructionGraphExtension, formatSig, importCanonicalCourse, nextDueDoses,
  type CanonicalInstructionGraph, type FhirR6DosageInstruction
} from "../src";

const snomed = "http://snomed.info/sct";
const tablet = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
const start = "2027-01-01T00:00:00Z";
const query = { orderedAt: start, from: start, timeZone: "UTC" };
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("Selected guard and clock advice", () => {
  it.each(["If affected", "If affected when standing"])("keeps the comparison on the driving guard %s", guard => {
    const effect = "May cause drowsiness", drive = "do not drive or operate machinery";
    const sourceText = effect + ". " + guard + ", " + drive;
    const start = sourceText.indexOf(guard);
    const graph: CanonicalInstructionGraph = { sourceLocale: "en", sourceText, actions: [{
      force: AdviceForce.Warning, modality: AdviceModality.May, polarity: AdvicePolarity.Affirm,
      predicate: { lemma: "cause", semanticClass: "effect" },
      args: [{ role: AdviceArgumentRole.Object, text: "drowsiness", conceptId: "drowsiness" }],
      sourceText: effect, span: { start: 0, end: effect.length }
    }, {
      force: AdviceForce.Warning, polarity: AdvicePolarity.Negate,
      predicate: { lemma: "drive", semanticClass: "activity" },
      args: [{ role: AdviceArgumentRole.Object, text: "or operate machinery", normalized: "or operate machinery" }],
      sourceText: drive, span: { start: sourceText.indexOf(drive), end: sourceText.length }
    }], relations: [{ kind: AdviceRelation.If, toActionIndex: 1, text: guard,
      span: { start, end: start + guard.length },
      condition: { role: AdviceArgumentRole.Condition, text: "affected", measurement: {
        kind: "measurement", name: "sbp", operation: "lt", value: 90, unit: "mmHg", text: "SBP < 90 mmHg" } } }] };
    const row = { ...tablet, timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } },
      additionalInstruction: [{ coding: [{ system: snomed, code: "418954008" }] }],
      extension: [buildInstructionGraphExtension(graph)!] };
    const wire: FhirR6DosageInstruction = fresh({ step: [{ component: [row] }] });
    for (const input of [fresh([row]), wire, importCanonicalCourse(wire)]) {
      const selected = importCanonicalCourse(input).stages[0].administrations[0].syntax?.instructionGraph;
      expect(selected?.relations?.[0]).toMatchObject({ kind: "if", toActionIndex: 1,
        condition: { measurement: { name: "sbp", operation: "lt", value: 90, unit: "mmHg" } } });
      expect(selected?.actions[1].polarity).toBe(AdvicePolarity.Negate);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      if (guard === "If affected")
        expect(en).toMatch(/\bif affected \(SBP < 90 mmHg\), do not drive or operate machinery/iu);
      else {
        expect(en).toContain("If affected when standing (SBP < 90 mmHg), do not drive or operate machinery");
        expect(th).toContain("when standing");
      }
      expect(th).toMatch(/ห้ามขับขี่ยานพาหนะหรือทำงานกับเครื่องจักรหากมีอาการ\(SBP < 90 mmHg\)/u);
      for (const text of [en, th]) expect(text.match(/90/gu)).toHaveLength(1);
      expect(nextDueDoses(input, { ...query, limit: 1 })).toEqual(["2027-01-01T08:00:00+00:00"]);
    }
  });

  it.each([
    { clocks: ["12:00:00"], en: /at 12:00 pm\. At bedtime\.$/iu, th: /วันละครั้ง เวลา 12:00\. ก่อนนอน\.$/u },
    { clocks: ["10:00:00", "22:00:00"], en: /at 10:00 am, 10:00 pm\. At bedtime\.$/iu,
      th: /วันละ 2 ครั้ง เวลา 10:00, 22:00\. ก่อนนอน\.$/u },
    { clocks: ["22:00:00"], en: /at bedtime at 10:00 pm\.$/iu, th: /วันละครั้ง ก่อนนอน เวลา 22:00\.$/u }
  ])("keeps bedtime advice distinct unless it qualifies the sole clock in $clocks", ({ clocks, en, th }) => {
    const row = { ...tablet, additionalInstruction: [{ coding: [{ system: snomed, code: "21029003", display: "Bedtime" }] }],
      timing: { repeat: { frequency: clocks.length, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: clocks } } };
    const wire = fresh({ step: [{ component: [row] }] });
    for (const input of [fresh([row]), wire, importCanonicalCourse(wire)]) {
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(english).toMatch(en);
      expect(english.match(/bedtime/giu)).toHaveLength(1);
      expect(thai).toMatch(th);
      expect(thai.match(/ก่อนนอน/gu)).toHaveLength(1);
      expect(nextDueDoses(input, { ...query, limit: clocks.length }))
        .toEqual(clocks.map(time => "2027-01-01T" + time + "+00:00"));
    }
  });
});
