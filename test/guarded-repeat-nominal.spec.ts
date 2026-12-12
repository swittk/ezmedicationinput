import { expect, it } from "vitest";
import {
  AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages, type ParseOptions
} from "../src";

const start = "2027-01-01T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 4,
  durationValue: 1, durationUnit: FhirPeriodUnit.Day };
const first = ["2027-01-01T00:00:00+00:00"];
const observed = "vomiting more than 3 times a day";
const custom = "Koryl twice daily";
const condition: ParseOptions = { symptomMap: { [custom]: {
  text: custom, coding: { system: "urn:clinic:condition", code: "whole" }, i18n: { en: custom, th: "เงื่อนไขเฉพาะ" }
} } };
function provider(acceptsAmount: boolean): ParseOptions {
  return { instructionActionMap: { retake: {
    code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
    realizer: "relation-duration", acceptsAmount
  } } };
}
function views(text: string, options?: ParseOptions) {
  const result = parseSig(text, options);
  return [result.meta.canonical.course!, structuredClone(toFhirR5Dosages(result.fhir, result.course)), structuredClone(result.fhirNext)];
}

it.each([
  { lead: "Take 1 tablet now, repeat ", amount: "2 tablets", guard: observed },
  { lead: "Take 1 tablet now, repeat ", amount: "2 tablets", guard: observed, tail: " or call the clinic" },
  { lead: "Take 1 tablet now, repeat ", amount: "1-2 tablets", guard: observed, range: true },
  { lead: "Take 1 tablet now, repeat ", amount: "0.5 mL", guard: observed, volume: true },
  { lead: "Take 1 tablet now, repeat ", amount: "2 tablets", guard: custom, configured: true },
  { lead: "Take 1 tablet now, retake ", amount: "2 tablets", guard: observed, alias: true },
  { lead: "กิน 1 เม็ดทันที, กินซ้ำ ", amount: "2 เม็ด", guard: "อาเจียนมากกว่า 3 ครั้งต่อวัน", thai: true },
  { lead: "กิน 1 เม็ดทันที, ทำซ้ำ ", amount: "2 เม็ด", guard: "อาเจียนมากกว่า 3 ครั้งต่อวัน", thai: true }
])("keeps the complete condition and dependent Amount in $lead$amount / $guard",
  ({ lead, amount, guard, tail, thai, range, volume, configured, alias }) => {
    const source = lead + amount + (thai ? " ถ้า" : " if ") + guard + (tail ?? "");
    for (const input of views(source, configured ? condition : alias ? provider(true) : undefined)) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const member = course.stages[0].administrations[0], graph = member.syntax!.instructionGraph!;
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.asNeeded).not.toBe(true);
      expect(graph.actions[0].predicate.semanticClass).toBe("repeat");
      const quantity = range ? { range: { low: 1, high: 2 }, unit: "tab" } :
        volume ? { value: 0.5, unit: "mL" } : { value: 2, unit: "tab" };
      expect(graph.actions[0].args).toMatchObject([{ role: AdviceArgumentRole.Amount, quantity }]);
      const span = graph.actions[0].args[0].span!;
      expect(source.slice(span.start, span.end)).toBe(amount);
      expect(graph.relations?.find(r => r.kind === "if")).toMatchObject({
        toActionIndex: 0, condition: { text: guard, ...(configured ? { coding: { code: "whole" } } : {}) }
      });
      const label = formatSig(input, "long", { locale: thai ? "th" : "en", realizationMode: "normalized" });
      expect(label.split(guard)).toHaveLength(2);
      if (tail) expect(label).toContain(tail);
      if (configured) expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("ทำซ้ำ 2 เม็ดถ้าเงื่อนไขเฉพาะ");
      expect(member.unresolvedFollowUpDose).toBe(true);
      expect(nextDueDoses(input, query)).toEqual(first);
      expect(nextDueDosesDetailed(input, query).map(d => d.time)).toEqual(first);
      expect(() => calculateTotalUnits({ ...query, dosage: input }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

it.each(["repeat", "repeat the dose"])("keeps the antecedent open without copying an amount into %s", head => {
  for (const input of views("Take 1 tablet now, " + head + " if " + observed)) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.syntax!.instructionGraph!.actions[0].args.some(arg => arg.role === AdviceArgumentRole.Amount)).toBe(false);
    expect(member.unresolvedFollowUpDose).toBe(true);
    expect(nextDueDoses(input, query)).toEqual(first);
    expect(() => calculateTotalUnits({ ...query, dosage: input }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each(["repeat 2 blood tests", "do not repeat 2 tablets", "retake 2 tablets"])(
  "keeps the procedure, prohibition or provider's object in %s", head => {
    for (const input of views("Take 1 tablet now, " + head + " if " + observed, provider(false))) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.syntax!.instructionGraph!.actions[0].args[0].role).toBe(AdviceArgumentRole.Object);
      expect(member.unresolvedFollowUpDose).not.toBe(true);
      expect(nextDueDoses(input, query)).toEqual(first);
      expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: 1, unit: "tab" });
    }
  });
