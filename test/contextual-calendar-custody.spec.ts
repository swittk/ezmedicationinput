import { expect, it } from "vitest";
import { AdviceModality, AdvicePolarity, calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 60, durationValue: 7,
  durationUnit: FhirPeriodUnit.Day };
function views(source: string) {
  const p = parseSig(source);
  return { parsed: p, rows: [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext),
    toFhirR5Dosages(structuredClone(p.fhirNext))] };
}

it.each([true, false])("keeps the three distinct authored modal and signed Calendars with their own dose (final period %s)", dot => {
  const programs = [
    { value: 1, verb: "need not", modality: AdviceModality.Need, day: "Monday", excluded: undefined, date: "2027-01-04" },
    { value: 2, verb: "do not", modality: undefined, day: "Tuesday", excluded: "tue", date: "2027-01-05" },
    { value: 3, verb: "must not", modality: AdviceModality.Must, day: "Wednesday", excluded: "wed", date: "2027-01-06" },
    { value: 4, verb: "need not", modality: AdviceModality.Need, day: "Thursday", excluded: undefined, date: "2027-01-07" }
  ] as const;
  const source = programs.map(({ value, verb, day }) =>
    "Take " + value + (value === 1 ? " tablet" : " tablets") + " daily for 7 days, " + verb + " take the dose on " + day)
    .join(". ") + (dot ? "." : "");
  const { parsed, rows } = views(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const row of rows) {
    const course = importCanonicalCourse(row), members = course.stages.flatMap(stage => stage.administrations);
    expect(members.map(x => x.amounts?.[0]?.quantity?.value)).toEqual([1, 2, 3, 4]);
    const due = nextDueDosesDetailed(row, query).filter(x => x.time < "2027-01-11");
    for (let i = 0; i < programs.length; i++) {
      const { value, verb, modality, day, date, excluded } = programs[i], member = members[i];
      expect(member.excludedWeekdays).toEqual(excluded ? [excluded] : undefined);
      const actions = member.syntax?.instructionGraph?.actions ?? [];
      const directive = actions.find(action => action.polarity === AdvicePolarity.Negate);
      expect(directive?.sourceText).toBe(verb + " take the dose on " + day);
      expect(directive?.modality).toBe(modality);
      const own = due.filter(o => o.administration.amounts?.[0]?.quantity?.value === value);
      expect(own).toHaveLength(excluded ? 6 : 7);
      expect(own.some(o => o.time.startsWith(date))).toBe(!excluded);
    }
    expect(calculateTotalUnits({ ...query, dosage: row }).totalUnits).toBe(65);
  }
});

it.each([". ", "; "])("keeps a negative necessity as advice across %s", punctuation => {
  const { rows } = views("Take 1 tablet daily for 7 days" + punctuation + "Need not take the dose on Mondays.");
  for (const input of rows) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.excludedWeekdays).toBeUndefined();
    expect(nextDueDosesDetailed(input, query).some(o => o.time.startsWith("2027-01-04"))).toBe(true);
    expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(7);
  }
});

it("does not turn a different nominal and finite amount into the standing course's exclusion", () => {
  const { rows } = views("Take 1 capsule daily for 7 days. Do not take 2 tablets on Mondays.");
  for (const input of rows) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "cap" });
    expect(member.excludedWeekdays).toBeUndefined();
    expect(nextDueDosesDetailed(input, query).some(o => o.time.startsWith("2027-01-04"))).toBe(true);
    expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(7);
  }
});
