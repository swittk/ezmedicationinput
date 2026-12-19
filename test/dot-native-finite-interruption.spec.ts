import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, getMedicationInstructionAction, importCanonicalCourse, nextDueDosesDetailed, parseSig } from "../src";

const start = "2027-01-01T00:00:00Z";
const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 12,
  durationValue: 14, durationUnit: FhirPeriodUnit.Day };
const fresh = <T>(input: T): T => JSON.parse(JSON.stringify(input));

it.each([
  ["hold for 2 days", 6], ["stop for 1 week", 11], ["hold x1wk", 11]
] as const)("closes the selected interruption and resumes with the prescribed dose: %s", (pause, resumeDay) => {
  const p = parseSig("Take 1 tablet at 08:00 daily for 3 days, then " + pause +
    ", then take 2 tablets at 08:00 daily for 2 days.");
  expect(p.meta.leftoverText).toBeUndefined();
  for (const form of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const wire = fresh(form), stages = importCanonicalCourse(wire).stages;
    expect(stages).toHaveLength(2);
    expect(stages[1].start).toMatchObject({ anchor: "treatment-start", displacement: { value: resumeDay - 1 } });
    expect(nextDueDosesDetailed(wire, query).map(row =>
      [Number(row.time.slice(8, 10)), row.time.slice(11, 16), row.administration.amounts?.[0]?.quantity?.value]))
      .toEqual([[1, "08:00", 1], [2, "08:00", 1], [3, "08:00", 1], [resumeDay, "08:00", 2], [resumeDay + 1, "08:00", 2]]);
    expect(calculateTotalUnits({ ...query, dosage: wire })).toMatchObject({ totalUnits: 7, unit: "tab" });
  }
});

it("keeps separate interruptions tied to their own predecessors", () => {
  const p = parseSig("Take 1 tablet daily for 2 days, then stop for 1 day, then take 2 tablets daily for 3 days, " +
    "then stop for 2 days, then take 3 tablets daily for 1 day.");
  expect(p.meta.leftoverText).toBeUndefined();
  for (const form of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const wire = fresh(form);
    expect(nextDueDosesDetailed(wire, query).map(row => [Number(row.time.slice(8, 10)), row.administration.amounts?.[0]?.quantity?.value]))
      .toEqual([[1, 1], [2, 1], [4, 2], [5, 2], [6, 2], [9, 3]]);
    expect(calculateTotalUnits({ ...query, dosage: wire })).toMatchObject({ totalUnits: 11, unit: "tab" });
  }
});

it.each([false, true])("respects the provider's declared course effect: %s", withhold => {
  const stock = getMedicationInstructionAction("hold")!;
  const p = parseSig("Take 1 tablet daily for 3 days, then defer for 2 days, then take 2 tablets daily for 2 days.", {
    instructionActionMap: { defer: { ...stock, code: "clinic-wait", semanticClass: "clinic-wait",
      argumentParserConfig: { ...stock.argumentParserConfig, medicationConditionEffect: withhold ? "withhold" : undefined } } }
  });
  expect(p.meta.leftoverText).toBeUndefined();
  for (const form of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const wire = fresh(form), stages = importCanonicalCourse(wire).stages;
    expect(stages.some(s => s.start?.displacement?.value === 5)).toBe(withhold);
    expect(stages.flatMap(s => s.administrations).flatMap(a => a.syntax?.instructionGraph?.actions ?? [])
      .some(action => action.predicate.lemma === "clinic-wait")).toBe(true);
  }
});

it.each(["", ","])("never detaches a trailing clinical predicate from a Stop: %s", delimiter => {
  const source = "Take 1 tablet daily for 3 days then stop for 2 days" + delimiter + " if dizzy then take 2 tablets daily.";
  const p = parseSig(source);
  for (const form of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const course = importCanonicalCourse(fresh(form));
    expect(course.instruction).toBe(source);
    expect(course.stages.some(s => s.start?.displacement?.value === 5)).toBe(false);
    // A completed guarded reading is valid; an uncoded open scope must
    // retain the Stop and predicate together, not only the detached predicate.
    if (p.meta.leftoverText) expect(p.meta.leftoverText).toMatch(/stop for 2 days[\s,]+if dizzy/i);
  }
});

it("uses the actual measured administration as the predecessor even without an overt Method", () => {
  const p = parseSig("1 tablet at 08:00 for 3 days then stop for 2 days then 2 tablets at 20:00 for 2 days.");
  expect(p.meta.leftoverText).toBeUndefined();
  for (const form of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const wire = fresh(form);
    expect(nextDueDosesDetailed(wire, query).map(row => [
      Number(row.time.slice(8, 10)), row.time.slice(11, 16), row.administration.amounts?.[0]?.quantity?.value
    ])).toEqual([[1, "08:00", 1], [2, "08:00", 1], [3, "08:00", 1], [6, "20:00", 2], [7, "20:00", 2]]);
    expect(calculateTotalUnits({ ...query, dosage: wire })).toMatchObject({ totalUnits: 7, unit: "tab" });
  }
});

it.each(["Take 1 tablet", "1 tablet"])("preserves the original comma-selected Stop beside %s", predecessor => {
  const p = parseSig(predecessor + " daily for 3 days, stop for 2 days, then take 2 tablets daily for 2 days.");
  expect(p.meta.leftoverText).toBeUndefined();
  for (const form of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const wire = fresh(form);
    expect(nextDueDosesDetailed(wire, query).map(row => [
      Number(row.time.slice(8, 10)), row.administration.amounts?.[0]?.quantity?.value
    ])).toEqual([[1, 1], [2, 1], [3, 1], [6, 2], [7, 2]]);
    expect(calculateTotalUnits({ ...query, dosage: wire })).toMatchObject({ totalUnits: 7, unit: "tab" });
  }
});

it.each(["Starting 2027-01-03,", "From 2027-01-03,"])("keeps a fronted onset and a separately measured duration across restart: %s", onset => {
  const parsed = parseSig(onset + " take 1 tablet daily for 3 days then hold for 2 days then take 2 tablets daily for 2 days.");
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const wire = fresh(form);
    expect(nextDueDosesDetailed(wire, query).map(due => [
      Number(due.time.slice(8, 10)), due.administration.amounts?.[0]?.quantity?.value
    ])).toEqual([[3, 1], [4, 1], [5, 1], [8, 2], [9, 2]]);
    expect(calculateTotalUnits({ ...query, dosage: wire })).toMatchObject({ totalUnits: 7, unit: "tab" });
  }
});
