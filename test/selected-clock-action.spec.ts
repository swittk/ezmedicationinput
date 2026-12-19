import { selectedActionOrigin, selectedActionPredecessor } from "../src/action-origin";
import { expect, it } from "vitest";
import { AdviceArgumentRole, AdviceForce, type AdviceArgument, type AdviceFrame } from "../src/types";
import { selectActionArguments, selectedTimeAction } from "../src/hpsg/action-binding";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

it("shares the same clock refinement across proofs while preserving distinct owners and arguments", () => {
  const amount = { role: AdviceArgumentRole.Amount, text: "1 tablet", span: { start: 5, end: 13 } };
  const provisional = { role: AdviceArgumentRole.Time, text: "8 am or 8 pm", span: { start: 17, end: 29 } };
  const clock = { role: AdviceArgumentRole.Time, text: "8 am", span: { start: 17, end: 21 } };
  const owner: AdviceFrame = {
    predicate: { lemma: "take", semanticClass: "ingest" }, args: [amount, provisional],
    force: AdviceForce.Sequence, sourceText: "take 1 tablet at 8 am or 8 pm", span: { start: 0, end: 29 }
  };
  const refine = (source: AdviceFrame, time: AdviceArgument, args: AdviceArgument[], removed: AdviceArgument[]) => {
    const base = selectActionArguments(source, removed);
    return selectedTimeAction(source, base, { ...base, args, span: { start: 0, end: 21 },
      sourceText: "take 1 tablet at 8 am" }, time, removed);
  };
  const first = refine(owner, clock, [amount, clock], [provisional]);
  for (let i = 0; i < 32; i++) {
    const other = { ...owner };
    const sibling = refine(other, clock, [amount, clock], [provisional]);
    expect(selectedActionOrigin(sibling)).toBe(other);
    expect(refine(owner, clock, [amount, clock], [provisional])).toBe(first);
  }
  expect(selectedActionPredecessor(selectedActionPredecessor(first)!)).toBe(owner);
  const alternative = { ...clock };
  expect(refine(owner, alternative, [amount, alternative], [provisional])).not.toBe(first);
  expect(refine(owner, clock, [clock, amount], [provisional])).not.toBe(first);
  const reordered = refine(owner, clock, [clock, amount], [provisional]);
  expect(refine(owner, clock, [clock, amount], [provisional, { ...provisional }])).not.toBe(reordered);
});

it.each([
  ["Take 1 tablet at 8 am or 8 pm.", 1],
  ["Take 1 tablet at 8 am or 2 tablets at 8 pm.", 2]
] as const)("retains each selected time and the authored dose in %s", (source, evening) => {
  const result = parseSig(source, { locale: "en" });
  for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const input = JSON.parse(JSON.stringify(wire));
    const rows = importCanonicalCourse(input).stages[0].administrations;
    expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([1, evening]);
    for (let i = 0; i < rows.length; i++) {
      const choice = rows[i].choice!;
      const query = { alternativeChoices: { [choice.groupId]: choice.branchId },
        orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 1 };
      expect(nextDueDoses(input, query)).toEqual(["2027-01-04T" + (i ? "20" : "08") + ":00:00+00:00"]);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 7 * (i ? evening : 1), unit: "tab" });
    }
  }
});
