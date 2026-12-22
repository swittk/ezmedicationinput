import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { orderedAt: from, from, timeZone: "UTC", limit: 60,
  durationValue: 7, durationUnit: FhirPeriodUnit.Day };
const rows = [
  { amount: 1, weekday: "Monday", omitted: "2027-01-04" },
  { amount: 2, weekday: "Tuesday", omitted: "2027-01-05" },
  { amount: 3, weekday: "Wednesday", omitted: "2027-01-06" },
  { amount: 4, weekday: "Friday", omitted: "2027-01-08" }
];

function persistence(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext),
    structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course))];
}

it.each([false, true])("does not move a separately authored clock restriction to the following amount (reversed=%s)", reversed => {
  const programmes = reversed ? rows.slice().reverse() : rows;
  const source = programmes.map(({ amount, weekday }) =>
    "Take " + amount + (amount === 1 ? " tablet" : " tablets") +
    " at 08:00 and 21:00. Do not take 20:00 to 22:00 on " + weekday).join(". ") + (reversed ? "" : ".");
  const parsed = parseSig(source, { locale: "en" });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const view of persistence(parsed)) {
    const all = importCanonicalCourse(view).stages[0].administrations;
    expect(new Set(all.map(a => a.amounts?.[0].quantity?.value)))
      .toEqual(new Set(programmes.map(p => p.amount)));
    const due = nextDueDosesDetailed(view, query);
    for (const { amount, omitted, weekday } of programmes) {
      const events = due.filter(a => a.administration.amounts?.[0].quantity?.value === amount &&
        new Date(a.time).toISOString() < "2027-01-11");
      expect(events).toHaveLength(13);
      expect(events.map(a => new Date(a.time).toISOString())).toContain(omitted + "T08:00:00.000Z");
      expect(events.map(a => new Date(a.time).toISOString())).not.toContain(omitted + "T21:00:00.000Z");
      const warningOrigins = new Map<number, string>();
      for (const row of all) if (row.amounts?.[0].quantity?.value === amount)
        for (const action of row.syntax?.instructionGraph?.actions ?? [])
          if (action.polarity === "negate") warningOrigins.set(action.span.start, action.sourceText);
      expect([...warningOrigins.values()]).toEqual([expect.stringContaining(weekday)]);
    }
  }
});

it("does not consume a standing dose as the physical object of a clocked bottle instruction", () => {
  const parsed = parseSig("Take 1 tablet at 8 am and 9 pm. Hold the medication bottle between 20:00 and 22:00 on Friday.");
  for (const view of persistence(parsed)) {
    const rows = importCanonicalCourse(view).stages[0].administrations;
    const doses = rows.filter(a => a.amounts?.length);
    expect(doses.length).toBeGreaterThan(0);
    expect(doses.every(dose => dose.amounts?.[0].quantity?.value === 1 && !dose.conditionTarget)).toBe(true);
    expect(nextDueDosesDetailed(view, query).map(a => new Date(a.time).toISOString())).toContain("2027-01-08T21:00:00.000Z");
    expect(calculateTotalUnits({ ...query, dosage: view })).toMatchObject({ totalUnits: 14, unit: "tab" });
  }
});
