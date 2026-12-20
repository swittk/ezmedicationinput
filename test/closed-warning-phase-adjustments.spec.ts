import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function readings(text: string) {
  const result = parseSig(text);
  expect(result.meta.leftoverText).toBeFalsy();
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]
    .map(input => importCanonicalCourse(structuredClone(input)).stages);
}

const prefix = "Take 1 tablet now, do not apply a new patch every 12 hours, then ";

it.each([
  [1, "resume 1 tablet at 09:00", 1, { clocks: ["09:00:00"] }],
  [3, "decrease to 2 tablets at bedtime", 2, { anchors: ["HS"] }],
  [1, "increase to 3 tablets twice daily", 3, { frequency: 2, period: 1, periodUnit: "d" }]
] as const)("%i initial tablets, then %s after local advice", (initial, next, amount, timing) => {
  const source = "Take " + initial + (initial === 1 ? " tablet" : " tablets") + prefix.slice("Take 1 tablet".length) + next;
  for (const stages of readings(source)) {
    expect(stages).toHaveLength(2);
    const first = stages[0].administrations[0], second = stages[1].administrations[0];
    expect(first.amounts?.[0].quantity?.value).toBe(initial);
    expect(first.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(first.schedule?.recurrence?.frequency).toBeUndefined();
    expect(first.schedule?.recurrence?.period).toBeUndefined();
    const warning = first.syntax?.instructionGraph?.actions.find(action => action.polarity === "negate");
    expect(warning?.args.find(arg => arg.role === "time")?.quantity).toMatchObject({ value: 12, unit: "h" });
    expect(second.amounts?.[0].quantity?.value).toBe(amount);
    expect(second.schedule?.recurrence).toMatchObject(timing);
    expect(second.schedule?.recurrence?.periodUnit).not.toBe("h");
  }
});

it("keeps an explicitly bounded adjustment separate from a third measured phase", () => {
  const source = prefix + "increase to 3 tablets daily for 2 days, then take 5 tablets nightly";
  for (const stages of readings(source)) {
    expect(stages).toHaveLength(3);
    expect(stages.map(s => s.administrations[0].amounts?.[0].quantity.value)).toEqual([1, 3, 5]);
    expect(stages[0].administrations[0].schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(stages[0].administrations[0].schedule?.recurrence?.frequency).toBeUndefined();
    const course = stages[1].administrations[0].schedule?.recurrence?.courseLength;
    expect(course?.value).toBe(2);
    expect(["d", "days"]).toContain(course?.unit);
    expect(stages[2].administrations[0].schedule?.recurrence?.anchors).toEqual(["NIGHT"]);
  }
});

it("preserves both real dose alternatives after the signed warning", () => {
  const source = prefix + "take 2 tablets daily or take 3 tablets at bedtime.";
  for (const stages of readings(source)) {
    expect(stages).toHaveLength(2);
    expect(stages[0].administrations[0].schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(stages[0].administrations[0].schedule?.recurrence?.frequency).toBeUndefined();
    const alternatives = stages[1].administrations;
    expect(alternatives.map(a => a.amounts?.[0]?.quantity.value)).toEqual([2, 3]);
    expect(alternatives[0].choice?.groupId).toBeDefined();
    expect(alternatives[1].choice?.groupId).toBe(alternatives[0].choice?.groupId);
    expect(alternatives[1].choice?.branchId).not.toBe(alternatives[0].choice?.branchId);
  }
});
