import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, formatSig, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const schedule = " in the morning and at bedtime on Monday and Wednesday. ";
const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", eventClock: { MORN: "08:00", HS: "22:00" },
  durationValue: 7, durationUnit: FhirPeriodUnit.Day };

function views(source: string) {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
    JSON.parse(JSON.stringify(parsed.fhirNext))];
}

it.each([
  { lead: "Dissolve 1 tablet in water and drink", amount: 1 },
  { lead: "Dissolve 2 tablets in water then drink", amount: 2 }
])("binds the entire prepared dose before selecting the weekday exception for $lead", ({ lead, amount }) => {
  for (const input of views(lead + schedule + "Hold the bedtime dose on Monday.")) {
    const before = JSON.stringify(input);
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members.map(m => m.amounts?.[0]?.quantity)).toMatchObject([
      { value: amount, unit: "tab" }, { value: amount, unit: "tab" }
    ]);
    expect(members.map(m => m.syntax?.instructionGraph?.actions.map(a => a.predicate.lemma))).toEqual([
      ["dissolve", "drink"], ["dissolve", "drink", "hold"]
    ]);
    expect(members.map(m => m.excludedWeekdays)).toEqual([undefined, ["mon"]]);
    expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual([
      "2027-01-04T08:00:00+00:00", "2027-01-06T08:00:00+00:00", "2027-01-06T22:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: 3 * amount, unit: "tab" });
    expect(JSON.stringify(input)).toBe(before);
  }
});

it("retains one follow-up with the bedtime guard and the full preparation at both times", () => {
  const source = "Dissolve 1 tablet in water and drink" + schedule + "Hold the bedtime dose if pulse < 60. Call the clinic.";
  for (const input of views(source)) {
    const before = JSON.stringify(input);
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members.map(m => m.syntax?.instructionGraph?.actions.map(a => a.predicate.lemma))).toEqual([
      ["dissolve", "drink"], ["dissolve", "drink", "hold", "call"]
    ]);
    for (const locale of ["en", "th"]) {
      const label = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
      expect(label.split(locale === "en" ? "dissolve" : "ละลาย")).toHaveLength(3);
      expect(label.split(locale === "en" ? "call the clinic" : "ติดต่อคลินิก")).toHaveLength(2);
    }
    for (const pulse of [50, 80]) {
      const evaluateCondition = (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
        evaluateMedicationCondition(condition, { pulse });
      const times = pulse === 50 ? ["08:00"] : ["08:00", "22:00"];
      const due: string[] = [];
      for (const day of ["2027-01-04", "2027-01-06"]) {
        for (const time of times) due.push(day + "T" + time + ":00+00:00");
      }
      expect(nextDueDoses(input, { ...query, evaluateCondition, limit: due.length })).toEqual(due);
      expect(calculateTotalUnits({ ...query, evaluateCondition, dosage: input })).toMatchObject({
        totalUnits: due.length, unit: "tab"
      });
    }
    expect(JSON.stringify(input)).toBe(before);
  }
});
