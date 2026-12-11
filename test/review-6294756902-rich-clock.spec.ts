import { expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdviceRelation, buildInstructionGraphExtension,
  EventTiming, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed,
  projectCanonicalCourse, type AdviceArgument, type FhirDosage
} from "../src";

function bedtimeInput(withTime: boolean, withAdvice: boolean): FhirDosage {
  const head = "Swallow one tablet whole";
  const sourceText = withTime ? head + " before bedtime" : head;
  const span = { start: 0, end: sourceText.length };
  const args: AdviceArgument[] = [
    { role: AdviceArgumentRole.Amount, text: "one tablet", normalized: "tab",
      quantity: { value: 1, unit: "tab" }, span: { start: 8, end: 18 } },
    { role: AdviceArgumentRole.Manner, text: "whole", normalized: "whole", conceptId: "whole",
      i18n: { en: "whole", th: "ทั้งเม็ด" }, span: { start: 19, end: 24 } }
  ];
  if (withTime) args.push({ role: AdviceArgumentRole.Time, text: "bedtime", normalized: "HS",
    conceptId: "bedtime", relation: AdviceRelation.Before, i18n: { en: "bedtime", th: "นอน" },
    span: { start: head.length + 8, end: sourceText.length } });
  const extension = buildInstructionGraphExtension({
    sourceText, sourceLocale: "en", primaryAdministrationSpan: span,
    primaryOwnership: { administrationActionIndex: 0, dose: { actionIndex: 0, argumentIndex: 0 } },
    actions: [{ force: AdviceForce.Sequence, predicate: { lemma: "swallow", semanticClass: "ingest",
      display: "Swallow" }, sourceText, span, args }]
  });
  const system = "http://snomed.info/sct";
  return {
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    method: { text: "Swallow", coding: [{ system, code: "738995006", display: "Swallow" }] },
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
      timeOfDay: ["22:00:00"], when: [EventTiming["Before Sleep"]] } },
    ...(withAdvice ? { additionalInstruction: [{ coding: [{ system, code: "21029003", display: "At bedtime" }] }] } : {}),
    extension: [extension!]
  };
}

it("states the bedtime clock once on a primary Swallow action with an independent manner", () => {
  for (const timed of [false, true]) for (const advice of [false, true]) {
    const wire = bedtimeInput(timed, advice), saved = structuredClone(wire);
    const course = importCanonicalCourse(wire);
    for (const input of [wire, course, projectCanonicalCourse(course).fhirNext!]) {
      const before = structuredClone(input);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain("Swallow 1 tablet whole");
      expect(en.match(/at bedtime|before sleep/g)).toHaveLength(1);
      expect(en.split("10:00 pm")).toHaveLength(2);
      expect(th).toContain("กลืน 1 เม็ดทั้งเม็ด");
      expect(th.split("ก่อนนอน")).toHaveLength(2);
      expect(th.split("22:00")).toHaveLength(2);
      const from = "2027-01-01T00:00:00Z";
      expect(nextDueDosesDetailed(input, { from, orderedAt: from, limit: 2, timeZone: "UTC" })
        .map(item => item.time.slice(0, 16))).toEqual(["2027-01-01T22:00", "2027-01-02T22:00"]);
      expect(input).toStrictEqual(before);
    }
    expect(wire).toStrictEqual(saved);
  }
});
