import { expectFrontedHoldReading } from "./helpers/fronted-unspecified-hold";
import { expect, it } from "vitest";
import { AdvicePolarity, importCanonicalCourse, nextDueDoses, parseSig, projectCanonicalCourse, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z", query = { from, orderedAt: from, timeZone: "UTC", limit: 10 };
function views(source: string) {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext),
    toFhirR5Dosages(structuredClone(parsed.fhirNext))];
}

it.each([
  ["Hold on Monday and Wednesday", "hold", undefined],
  ["Skip on Monday and Wednesday.", "withhold-administration", undefined],
  ["Do not take on Monday and Wednesday.", "take", AdvicePolarity.Negate],
  ["งดวันจันทร์และวันพุธ", "avoid", undefined],
  ["งดยาวันจันทร์และวันพุธ.", "withhold-administration", undefined]
] as const)("keeps an independently authored weekday warning without sending reminders: %s", (source, action, polarity) => {
  for (const input of views(source)) {
    const course = importCanonicalCourse(input);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    const selected = members[0].syntax?.instructionGraph?.actions;
    expect(selected).toHaveLength(1);
    expect(selected?.[0].predicate.lemma).toBe(action);
    expect(selected?.[0].polarity).toBe(polarity);
    expect(selected?.[0].args.some(arg => arg.role === "time")).toBe(true);
    const [row] = projectCanonicalCourse(course).fhir;
    expect(row?.timing?.repeat?.dayOfWeek).toBeUndefined();
    expect(row?.doseAndRate).toBeUndefined();
    expect(nextDueDoses(input, query)).toEqual([]);
  }
});

it.each(["Monday and Wednesday", "วันจันทร์และวันพุธ"])("retains an affirmative weekday-only reminder: %s", source => {
  for (const input of views(source)) {
    const first = nextDueDoses(input, query).filter(day => day < "2027-01-11");
    expect(first.map(day => day.slice(0, 10))).toEqual(["2027-01-04", "2027-01-06"]);
  }
});

it.each(["Hold on Monday or Wednesday", "Avoid milk on Monday and Wednesday"])("does not execute an independent warning: %s", source => {
  for (const input of views(source)) expect(nextDueDoses(input, query)).toEqual([]);
});

it.each([
  ["Take 1 tablet daily for 7 days. Hold on Monday and Wednesday.", 5, 1, "tab"],
  ["Hold on Monday and Wednesday. Take 3 capsules at 06:00 daily for 7 days.", null, 3, "cap"]
] as const)("retains the original measured recipient outside standalone warning completion: %s", (source, count, amount, unit) => {
  const parsed = parseSig(source);
  for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext),
    toFhirR5Dosages(structuredClone(parsed.fhirNext))]) {
    const due = nextDueDoses(input, query).filter(day => day < "2027-01-11");
    if (count === null) expectFrontedHoldReading(input);
    else expect(due).toHaveLength(count);
    const rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
    expect(rows.some(row => row.doseAndRate?.[0]?.doseQuantity?.value === amount &&
      row.doseAndRate[0].doseQuantity?.unit === unit)).toBe(true);
  }
});
