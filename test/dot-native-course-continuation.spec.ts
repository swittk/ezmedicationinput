import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig } from "../src";

const start = "2027-01-01T00:00:00Z";
const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 8, durationValue: 5, durationUnit: FhirPeriodUnit.Day };

it.each([
  ["Take 1 tablet at 08:00 and 2 tablets at 20:00, continue for 3 days", [3, 3], [1, 2, 1, 2, 1, 2], 9],
  ["1 tablet at 08:00; 2 tablets at 20:00, persist for 3 days", [undefined, 3], [1, 2, 1, 2, 1, 2, 1, 1], 11],
  ["2 tablets evening, continue for 3 days", [3], [2, 2, 2], 6],
  ["Take 1 tablet daily for 1 day and 2 tablets nightly, continue for 3 days", [1, 3], [1, 2, 2, 2], 7]
] as const)("uses the selected course and preserves independent regimens: %s", (source, lengths, expected, total) => {
  const p = parseSig(source, { instructionActionMap: { persist: { code: "continue-treatment", semanticClass: "course",
    display: "Continue treatment", procedural: true, argumentParser: "duration", realizer: "duration" } } });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const form of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const wire = JSON.parse(JSON.stringify(form));
    const members = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(members.map(a => a.schedule?.recurrence?.courseLength?.value)).toEqual(lengths);
    expect(nextDueDosesDetailed(wire, query).map(r => r.administration.amounts?.[0]?.quantity?.value)).toEqual(expected);
    expect(calculateTotalUnits({ dosage: wire, ...query }).totalUnits).toBe(total);
  }
});

it("preserves mutually exclusive branches when a continuation extends the selected course", () => {
  const p = parseSig("Take 1 tablet at 08:00 or 2 tablets at 20:00, continue for 3 days");
  for (const form of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const wire = JSON.parse(JSON.stringify(form)), members = importCanonicalCourse(wire).stages[0].administrations;
    expect(members).toHaveLength(2);
    expect(members[0].choice!.groupId).toBe(members[1].choice!.groupId);
    expect(members[0].choice!.branchId).not.toBe(members[1].choice!.branchId);
    for (let i = 0; i < members.length; i++) {
      const c = members[i].choice!, alternativeChoices = { [c.groupId]: c.branchId };
      expect(nextDueDosesDetailed(wire, { ...query, alternativeChoices }).map(r => r.administration.amounts?.[0]?.quantity?.value))
        .toEqual([i + 1, i + 1, i + 1]);
      expect(calculateTotalUnits({ dosage: wire, ...query, alternativeChoices }).totalUnits).toBe(3 * (i + 1));
    }
  }
});

it("does not turn a negated continuation into an affirmative course", () => {
  const p = parseSig("Take 1 tablet daily and 2 tablets nightly, do not continue for 3 days");
  for (const form of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(form)));
    expect(course.stages.flatMap(s => s.administrations).map(a => a.schedule?.recurrence?.courseLength)).toEqual([undefined, undefined]);
    expect(course.instruction).toContain("do not continue for 3 days");
  }
});

it("keeps a registered closed Course and its selected product beside the existing amount", () => {
  const source = "Take 2 tablets every evening. Persist this medication for 5 days.";
  const parsed = parseSig(source, { instructionActionMap: { persist: {
    code: "continue-treatment", semanticClass: "course", display: "Continue treatment",
    procedural: true, argumentParser: "result", realizer: "result"
  } } });
  const q = { ...query, durationValue: 8, limit: 12 };
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const wire = JSON.parse(JSON.stringify(form)), course = importCanonicalCourse(wire);
    const members = course.stages.flatMap(s => s.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(members[0].schedule?.recurrence?.courseLength?.value).toBe(5);
    const action = members[0].syntax?.instructionGraph?.actions.find(a => a.predicate.lemma === "continue-treatment");
    const productStart = source.indexOf("this medication");
    expect(action?.args).toContainEqual(expect.objectContaining({ text: "this medication", conceptId: "product",
      span: { start: productStart, end: productStart + "this medication".length } }));
    expect(nextDueDosesDetailed(wire, q)).toHaveLength(5);
    expect(calculateTotalUnits({ dosage: wire, ...q }).totalUnits).toBe(10);
  }
});
