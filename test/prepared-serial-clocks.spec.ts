import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", eventClock: { EVE: "18:00" },
  durationValue: 7, durationUnit: FhirPeriodUnit.Day };
const drink = "Dissolve 1 tablet in water then drink";
const apply = "Pour 1 mL into the palm, rub hands together, then apply to the wound";
const preparations = [
  [drink, "tab", ["dissolve", "drink"], "Dissolve", "ละลาย"],
  [apply, "mL", ["pour", "rub", "apply"], "Pour", "เท"]
] as const;

function forms(source: string) {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir, parsed.course)].map(value => JSON.parse(JSON.stringify(value)));
}

it.each(preparations)("retains the measured preparation and three clocks for %s", (source, unit, actions) => {
  for (const input of forms(source + " daily at 7 AM, 1 PM, and 9 PM.")) {
    const saved = JSON.stringify(input), stages = importCanonicalCourse(input).stages;
    expect(stages).toHaveLength(1);
    expect(stages[0].administrations).toHaveLength(1);
    const member = stages[0].administrations[0];
    expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit } }]);
    expect(member.syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toEqual(actions);
    expect(member.schedule?.recurrence).toMatchObject({ frequency: 3, period: 1, periodUnit: "d",
      clocks: ["07:00:00", "13:00:00", "21:00:00"] });
    expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual(
      ["07", "13", "21"].map(hour => "2027-01-04T" + hour + ":00:00+00:00"));
    expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: 21, unit });
    expect(JSON.stringify(input)).toBe(saved);
  }
});

it("keeps an explicitly measured evening dose under its own method", () => {
  for (const input of forms(drink + " at 7 AM and take 9 tablets at bedtime.")) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members.map(m => m.amounts?.[0]?.quantity?.value)).toEqual([1, 9]);
    expect(calculateTotalUnits({ ...query, eventClock: { HS: "22:00" }, dosage: input }))
      .toMatchObject({ totalUnits: 70, unit: "tab" });
  }
});

it.each(["Take 1 tablet", drink, apply])("keeps the counted cadence when an additional clock conflicts for %s", source => {
  const text = source + " twice daily at 7 AM, 1 PM, and 9 PM.";
  const conflict = "frequency-clock-count-conflict";
  expect(parseSig(text).warnings.some(w => w.indexOf(conflict) >= 0)).toBe(true);
  for (const input of forms(text)) {
    const stage = importCanonicalCourse(input).stages[0];
    expect(stage.administrations).toHaveLength(1);
    const schedule = stage.administrations[0].schedule;
    expect(schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d",
      clocks: ["07:00:00", "13:00:00", "21:00:00"] });
    expect(schedule?.code?.coding?.[0].code).toBe("BID");
    expect(() => nextDueDoses(input, { ...query, limit: 1 })).toThrow(expect.objectContaining({ code: conflict }));
    expect(() => nextDueDosesDetailed(input, { ...query, limit: 1 })).toThrow(expect.objectContaining({ code: conflict }));
    expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrow(expect.objectContaining({ code: conflict }));
  }
  for (const input of forms(source + " twice daily at 7 AM and 9 PM."))
    expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: 14 });
});
