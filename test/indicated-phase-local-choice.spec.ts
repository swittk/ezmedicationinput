import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages, type ParseOptions
} from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4, durationValue: 2, durationUnit: FhirPeriodUnit.Day };
const provider = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
  realizer: "relation-duration" as const, acceptsAmount: true, definesDose: true };
function views(source: string, options: ParseOptions = { instructionActionMap: { retake: provider } }) {
  const parsed = parseSig(source, options);
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)), structuredClone(parsed.fhirNext)];
}
const dueAmounts = (input: ReturnType<typeof views>[number], options = query) =>
  nextDueDosesDetailed(input, options).map(row => row.administration.amounts?.[0]?.quantity.value);

it("keeps the authored Thai Immediate outside the later local Repeat advice", () => {
  for (const input of views("1 เม็ดทันที แล้ว retake 2 เม็ด ถ้า Koryl ทุก 6 ชั่วโมง หรือล้างมือ")) {
    const [first, later] = importCanonicalCourse(input).stages;
    expect(first.administrations[0]).toMatchObject({ amounts: [{ quantity: { value: 1, unit: "tab" } }] });
    expect(first.administrations[0].asNeeded).not.toBe(true);
    const repeat = later.administrations[0];
    expect(repeat).toMatchObject({
      amounts: [{ quantity: { value: 2, unit: "tab" } }], asNeeded: true,
      schedule: { recurrence: { period: 6, periodUnit: "h" } },
      syntax: { prn: { reason: { text: "Koryl" } } }
    });
    expect(repeat.syntax?.instructionGraph?.actions.map(action => action.predicate.lemma)).toEqual(["retry", "wash"]);
    expect(repeat.syntax?.instructionGraph?.connectorSpans).toContainEqual(expect.objectContaining({
      coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
    }));
    expect(dueAmounts(input)).toEqual([1, 2, 2, 2]);
    expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({ totalUnits: 15, unit: "tab" });
  }
});

it("requires a choice between separately measured peers without opting out of the actual Immediate", () => {
  for (const input of views("1 tablet now then retake 2 tablets if Koryl every 6 hours or take 1 capsule daily")) {
    const [first, later] = importCanonicalCourse(input).stages;
    expect(first.administrations[0].choice).toBeUndefined();
    const [repeat, capsule] = later.administrations;
    expect(repeat.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(capsule.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "cap" });
    expect(repeat.choice?.groupId).toBe(capsule.choice?.groupId);
    expect(repeat.choice?.branchId).not.toBe(capsule.choice?.branchId);
    expect(() => nextDueDosesDetailed(input, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    for (const alternative of [repeat, capsule]) {
      const { groupId, branchId } = alternative.choice!;
      const selected = { ...query, alternativeChoices: { [groupId]: branchId } };
      const rows = nextDueDosesDetailed(input, selected);
      expect(rows[0].time.slice(0, 19)).toBe("2027-01-01T00:00:00");
      expect(rows[0].administration.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[1].administration.amounts?.[0]?.quantity.unit).toBe(alternative === repeat ? "tab" : "cap");
    }
  }
});

it("does not make the same configured procedure a dose when its registration refuses a measured amount", () => {
  for (const input of views("1 tablet now then retake 2 tablets if Koryl every 6 hours or wash hands",
    { instructionActionMap: { retake: { ...provider, acceptsAmount: false, definesDose: false } } })) {
    expect(importCanonicalCourse(input).stages.flatMap(stage => stage.administrations)).toHaveLength(1);
    expect(dueAmounts(input)).toEqual([1]);
    expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({ totalUnits: 1, unit: "tab" });
  }
});
