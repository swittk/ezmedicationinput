import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig } from "../src";

const from = "2027-01-04T00:00:00Z";
const week = { orderedAt: from, from, eventClock: { MORN: "08:00", HS: "22:00" }, timeZone: "UTC",
  durationValue: 7, durationUnit: FhirPeriodUnit.Day };

it.each([
  ["Hold 2 tablets on Friday and take 2 tablets every morning and 1 tablet at bedtime.", 2, 1, 2, ["08"]],
  ["Hold 1 tablet on Friday and take 2 tablets every morning and 1 tablet at bedtime.", 2, 1, 1, ["08"]],
  ["Hold 2 tablets on Friday and take 1 tablet at 08:00 and 2 tablets at 22:00.", 1, 2, 2, ["08"]],
  ["Withhold 2 tablets on Friday and Sunday and take 2 tablets every morning and 1 tablet at bedtime.", 2, 1, 2, ["08", "10"]],
  ["ห้ามกิน 2 เม็ดวันศุกร์ และกิน 1 เม็ดเช้า และ 2 เม็ดก่อนนอน", 1, 2, 2, ["08"]],
  ["Hold 3 tablets on Friday and take 2 tablets every morning and 1 tablet at bedtime.", 2, 1, 3, []]
] as const)("selects the sole matching timed dose without adding other doses in %s",
  (source, am, hs, held, excluded) => {
    const parsed = parseSig(source);
    const expected: [string, number][] = [];
    for (const day of ["04", "05", "06", "07", "08", "09", "10"]) {
      const skip = excluded.some(d => d === day);
      if (!skip || am !== held) expected.push([`2027-01-${day}T08:00:00+00:00`, am]);
      if (!skip || hs !== held) expected.push([`2027-01-${day}T22:00:00+00:00`, hs]);
    }
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const dosage = JSON.parse(JSON.stringify(input));
      const members = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
      expect(members.map(m => m.amounts?.[0].quantity?.value)).toEqual([am, hs]);
      const actions = members.flatMap(m => m.syntax?.instructionGraph?.actions ?? []);
      expect(actions.filter(a => a.polarity === "negate" || a.predicate.semanticClass === "withhold-administration")).toHaveLength(1);
      const doses = nextDueDosesDetailed(dosage, { ...week, limit: 15 });
      expect(doses.filter(t => t.time < "2027-01-11").map(t => [t.time, t.administration.amounts?.[0].quantity?.value]))
        .toEqual(expected);
      expect(calculateTotalUnits({ dosage, ...week }).totalUnits).toBe((am + hs) * 7 - excluded.length * held);
    }
  });

it.each([
  ["at 19:00 on Friday", 4, 4],
  ["2 tablets at 19:00 on Friday", 8, 12],
  ["take 2 tablets at 19:00 on Friday", 8, 12]
] as const)("selects Friday with Wednesday only when Friday borrows its amount in %s", (friday, count, total) => {
  const parsed = parseSig("Take 1 tablet at 08:00 on Monday or 2 tablets at 12:00 on Wednesday and " + friday + ".");
  const dosage = JSON.parse(JSON.stringify(parsed.fhirNext));
  const rows = importCanonicalCourse(dosage).stages[0].administrations;
  expect(rows).toHaveLength(3);
  expect(rows.slice(0, 2).map(row => {
    const { groupId, branchId } = row.choice!;
    const options = { ...week, durationValue: 28, alternativeChoices: { [groupId]: branchId } };
    const due = nextDueDosesDetailed(dosage, { ...options, limit: 12 }).filter(d => d.time < "2027-02-01");
    return [due.length, calculateTotalUnits({ ...options, dosage }).totalUnits];
  })).toEqual([[count, total], [8, 16]]);
});
