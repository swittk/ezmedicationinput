import { expect, it } from "vitest";
import { parseSig, importCanonicalCourse, nextDueDosesDetailed, calculateTotalUnits,
  toFhirR5Dosages, AdviceArgumentRole, AdviceRelation, FhirPeriodUnit } from "../src";
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const when = "2027-01-04T00:00:00Z";
const query = { from: when, orderedAt: when, timeZone: "UTC" };
function assertLocalCompanions(source: string, day: readonly (readonly [number, string, string])[]) {
  const parsed = parseSig(source), r6 = fresh(parsed.fhirNext);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), r6, toFhirR5Dosages(r6)]) {
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    const medicine = members.filter(member => member.amounts?.length);
    const selected = medicine.map(member => [member.amounts?.[0].quantity?.value,
      member.syntax?.instructionGraph?.actions?.flatMap(action => action.args
        .filter(arg => arg.role === AdviceArgumentRole.Substance && arg.relation === AdviceRelation.With)
        .map(arg => arg.normalized))]);
    expect(selected).toEqual(day.map(([amount, , water]) => [amount, [water]]));
    const due = nextDueDosesDetailed(input, { ...query, limit: 2 * day.length });
    expect(due.map(row => [row.administration.amounts?.[0]?.quantity?.value, row.time])).toEqual(
      ["04", "05"].flatMap(date => day.map(([amount, clock]) => [amount, "2027-01-" + date + "T" + clock + ":00+00:00"])));
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: day.reduce((sum, [amount]) => sum + amount, 0), unit: "tab" });
  }
}
it.each([
  ["Take 1 tablet daily at 08:00; take with plenty of water", "plenty of water"],
  ["กินยา 1 เม็ด ทุกวัน เวลา 08:00; กินพร้อมน้ำ", "water"],
] as const)("retains the registered With companion without borrowing or losing medicinal supply: %s", (source, water) => {
  assertLocalCompanions(source, [[1, "08:00", water]]);
});
it("keeps each marked administration companion with its own amount and Clock on the full program", () => {
  const day = [[1, "08:00", "water"], [2, "14:00", "milk"], [3, "16:00", "plenty of water"], [4, "19:00", "water"]] as const;
  assertLocalCompanions(day.map(([amount, clock, water]) =>
    "Take " + amount + " tablets daily at " + clock + "; take with " + water + ".").join(" "), day);
});
