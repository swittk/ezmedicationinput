import { expect, it } from "vitest";
import { AdviceArgumentRole, AdvicePolarity, calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

it.each([
  ["eat or drink or drive", ["eat", "drink", "drive"]],
  ["eat or drink or shake or lie down or drive", ["eat", "drink", "shake", "lie down", "drive"]]
] as const)("retains the actual signed duration without creating medication doses for %s", (list, actions) => {
  const result = parseSig("Take 1 tablet daily; do not " + list + " for 30 minutes");
  expect(result.meta.leftoverText).toBeUndefined();
  const signed = result.meta.canonical.clauses.flatMap(clause => clause.instructionGraph?.actions ?? [])
    .filter(action => action.polarity === AdvicePolarity.Negate);
  expect(signed).toHaveLength(actions.length);
  for (const action of signed)
    expect(action.args.find(arg => arg.role === AdviceArgumentRole.Duration)?.quantity).toMatchObject({ value: 30 });
  for (const dosage of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const copy = JSON.parse(JSON.stringify(dosage));
    const course = importCanonicalCourse(copy);
    expect(course.stages).toHaveLength(1);
    expect(course.stages[0].administrations).toHaveLength(1);
    expect(course.stages[0].administrations[0].additionalInstructions?.map(instruction => instruction.text))
      .toEqual(actions.map(action => "Do not " + (action === "eat" ? "eat food" : action) + " for 30 minutes"));
    expect(calculateTotalUnits({ orderedAt: "2027-01-01T00:00:00Z", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
      timeZone: "UTC", from: "2027-01-01T00:00:00Z", dosage: copy }).totalUnits).toBe(7);
  }
});

it("keeps different locally signed durations across the terminal delimiter", () => {
  const result = parseSig("Take 1 tablet daily. Do not shake for 30 minutes or rinse for 20 minutes or stir for 10 minutes.");
  expect(result.meta.leftoverText).toBeUndefined();
  const signed = result.meta.canonical.clauses.flatMap(clause => clause.instructionGraph?.actions ?? [])
    .filter(action => action.polarity === AdvicePolarity.Negate);
  expect(signed.map(action => action.args.find(arg => arg.role === AdviceArgumentRole.Duration)?.quantity?.value))
    .toEqual([30, 20, 10]);
  for (const dosage of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const copy = JSON.parse(JSON.stringify(dosage));
    const course = importCanonicalCourse(copy);
    expect(course.stages[0].administrations).toHaveLength(1);
    expect(course.stages[0].administrations[0].additionalInstructions?.map(item => item.text)).toEqual([
      "Do not shake for 30 minutes", "Do not rinse for 20 minutes", "Do not stir for 10 minutes"
    ]);
    expect(calculateTotalUnits({ dosage: copy, timeZone: "UTC", orderedAt: "2027-01-01T00:00:00Z",
      from: "2027-01-01T00:00:00Z", durationValue: 7, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(7);
  }
});

it.each([
  ["Do not take 1 tablet twice daily for 2 weeks", 1, "twice daily", 2],
  ["ห้ามรับประทาน 1 เม็ด วันละ 2 ครั้ง เป็นเวลา 2 สัปดาห์", 1, "วันละ 2 ครั้ง", 2],
  ["Do not drink 10 mL three times daily for 5 days", 10, "three times daily", 5],
  ["Do not apply 1 g twice daily for 2 weeks", 1, "twice daily", 2],
  ["Do not take 1 tablet twice daily as needed for 2 weeks", 1, "twice daily", 2],
  ["Do not take 1 tablet twice daily for 2 weeks as needed", 1, "twice daily", 2]
] as const)("retains distinct selected cadence and duration on the signed head in %s", (source, amount, cadence, duration) => {
  const result = parseSig(source);
  expect(result.meta.leftoverText).toBeUndefined();
  for (const view of [result.meta.canonical.course, result.fhir, result.fhirNext]) {
    const input = JSON.parse(JSON.stringify(view));
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members.flatMap(m => m.amounts ?? [])).toEqual([]);
    const actions = members.flatMap(m => m.syntax?.instructionGraph?.actions ?? []);
    expect(actions).toHaveLength(1);
    expect(actions[0].polarity).toBe(AdvicePolarity.Negate);
    expect(actions[0].args).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: expect.objectContaining({ value: amount }) }),
      expect.objectContaining({ role: AdviceArgumentRole.Time, text: cadence }),
      expect.objectContaining({ role: AdviceArgumentRole.Duration, quantity: expect.objectContaining({ value: duration }) })
    ]));
    if (source.includes("as needed"))
      expect(actions[0].args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Manner, text: "as needed" }));
  }
});

it("keeps the signed period distinct from an independent measured clock in either order", () => {
  const warning = "Do not take 1 tablet twice daily for 2 weeks", dose = "Take 2 tablets at 20:00";
  for (const source of [dose + "; " + warning, warning + "; " + dose]) {
    const result = parseSig(source);
    expect(result.meta.leftoverText).toBeUndefined();
    for (const view of [result.meta.canonical.course, result.fhir, result.fhirNext]) {
      const input = JSON.parse(JSON.stringify(view));
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members.flatMap(m => m.amounts?.map(a => a.quantity?.value) ?? [])).toEqual([2]);
      const actions = members.flatMap(m => m.syntax?.instructionGraph?.actions ?? []);
      expect(actions).toContainEqual(expect.objectContaining({
        polarity: AdvicePolarity.Negate,
        args: expect.arrayContaining([
          expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: expect.objectContaining({ value: 1 }) }),
          expect.objectContaining({ role: AdviceArgumentRole.Time, text: "twice daily" }),
          expect.objectContaining({ role: AdviceArgumentRole.Duration, quantity: expect.objectContaining({ value: 2 }) })
        ])
      }));
      expect(nextDueDoses(input, { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
        timeZone: "UTC", limit: 2 }).map(t => t.slice(11, 16))).toEqual(["20:00", "20:00"]);
    }
  }
});
