import { expect, it } from "vitest";
import { AdviceArgumentRole, AdvicePolarity, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

function representations(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]
    .map(value => JSON.parse(JSON.stringify(value)));
}

const civil = {
  from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2,
  frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } }
};

it.each([
  ["Take 1 tablet daily; do not eat or drink after taking", "after", "taking medication", undefined, false],
  ["Take 1 tablet daily; do not eat or drink within 30 minutes after taking", "after", "taking medication", 30, false],
  ["Take 1 tablet daily; do not eat or drink before exercise", "before", "exercise", undefined, false],
  ["Take 1 tablet daily; do not eat or drink after handover.", "after", "Ward handover", undefined, true]
] as const)("keeps the qualified Activity out of the actual dose: %s", (source, relation, activity, within, custom) => {
  const parsed = parseSig(source, custom ? { instructionConceptMap: {
    handover: { role: AdviceArgumentRole.Activity, display: "Ward handover", code: "WARD_HANDOVER" }
  } } : undefined);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of representations(parsed)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.map(amount => amount.quantity.value))).toEqual([[1]]);
    expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(rows[0].schedule?.recurrence?.activityTiming).toBeUndefined();
    const warnings = rows[0].syntax?.instructionGraph?.actions?.filter(action => action.polarity === AdvicePolarity.Negate);
    expect(warnings?.map(action => action.predicate.lemma)).toEqual(["eat-food", "drink"]);
    for (const warning of warnings ?? []) {
      expect(warning.args.find(argument => argument.role === AdviceArgumentRole.Activity))
        .toMatchObject({ relation, normalized: activity });
      const bound = warning.args.find(argument => argument.role === AdviceArgumentRole.Duration);
      if (within !== undefined) expect(bound).toMatchObject({ relation: "within", quantity: { value: within, unit: "min" } });
      else expect(bound).toBeUndefined();
    }
    expect(nextDueDoses(wire, civil)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
  }
});

it.each([
  ["Do not drink after taking", [["drink", "after", "taking medication"]]],
  ["Do not eat after bathing or drink before taking", [["eat-food", "after", "bathing"], ["drink", "before", "taking medication"]]],
  ["ห้ามรับประทานอาหารหรือดื่มน้ำหลังรับประทานยา", [["eat-food", "after", "taking medication"], ["drink", "after", "taking medication"]]]
] as const)("keeps standalone and local signed Activity scopes separate: %s", (source, expected) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of representations(parsed)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.every(row => !row.amounts?.length && !row.schedule)).toBe(true);
    const warnings = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? [])
      .filter(action => action.polarity === AdvicePolarity.Negate);
    const actual = warnings.map(warning => {
      const adjunct = warning.args.find(argument => argument.role === AdviceArgumentRole.Activity);
      return [warning.predicate.lemma, adjunct?.relation, adjunct?.normalized];
    });
    expect(actual).toEqual(expected);
  }
});

it("keeps an actual earlier administration Activity next to a different warning Activity", () => {
  const parsed = parseSig("Take 1 tablet after bathing; do not chew or swallow after taking.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of representations(parsed)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0].quantity.value)).toEqual([1]);
    expect(rows[0].schedule?.recurrence?.activityTiming).toMatchObject([{ relation: "after", activity: { text: "bathing" } }]);
    const warnings = rows[0].syntax?.instructionGraph?.actions?.filter(action => action.polarity === AdvicePolarity.Negate);
    expect(warnings?.map(warning => [warning.predicate.lemma,
      warning.args.find(arg => arg.role === AdviceArgumentRole.Activity)?.normalized])).toEqual([
        ["chew", "taking medication"], ["swallow", "taking medication"]
      ]);
  }
});

it("keeps two separately authored provider Activities with their own warning groups and doses", () => {
  const parsed = parseSig("Take 1 tablet daily; do not eat or drink after handover. " +
    "Take 2 tablets daily; do not eat or drink after rehab.", {
    instructionConceptMap: {
      handover: { role: AdviceArgumentRole.Activity, display: "Ward handover", code: "WARD_HANDOVER" },
      rehab: { role: AdviceArgumentRole.Activity, display: "Ward rehab", code: "WARD_REHAB" }
    }
  });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of representations(parsed)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0].quantity.value)).toEqual([1, 2]);
    expect(rows.map(row => row.schedule?.recurrence?.activityTiming)).toEqual([undefined, undefined]);
    expect(rows.map(row => row.syntax?.instructionGraph?.actions?.filter(action => action.polarity === AdvicePolarity.Negate)
      .map(action => action.args.find(arg => arg.role === AdviceArgumentRole.Activity)?.normalized)))
      .toEqual([["Ward handover", "Ward handover"], ["Ward rehab", "Ward rehab"]]);
  }
});

it("retains every warning and medication through a series with distinct actual Activity origins", () => {
  const source: string[] = [], amounts: number[] = [], expected: string[][] = [];
  for (let i = 1; i <= 8; i++) {
    const after = Boolean(i % 2);
    source.push("Take " + i + " tablets daily; do not eat or drink " + (after ? "after taking." : "before bathing."));
    amounts.push(i);
    const qualifier = after ? "taking medication" : "bathing";
    expected.push([qualifier, qualifier]);
  }
  const parsed = parseSig(source.join(" "));
  expect(parsed.meta.leftoverText).toBeFalsy();
  const rows = parsed.meta.canonical.course!.stages.flatMap(stage => stage.administrations);
  expect(rows.map(row => row.amounts?.[0].quantity.value)).toEqual(amounts);
  expect(rows.every(row => !row.schedule?.recurrence?.activityTiming?.length)).toBe(true);
  expect(rows.map(row => row.syntax?.instructionGraph?.actions?.filter(action => action.polarity === AdvicePolarity.Negate)
    .map(action => action.args.find(arg => arg.role === AdviceArgumentRole.Activity)?.normalized))).toEqual(expected);
});
