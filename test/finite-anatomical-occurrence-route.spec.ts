import { expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const at = "2026-01-05T00:00:00Z";
const query = { orderedAt: at, from: at, timeZone: "UTC", limit: 8, durationValue: 7, durationUnit: "d" as const };
function inputs(source: string) {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
    JSON.parse(JSON.stringify(parsed.fhirNext))];
}

it("keeps a measured bilateral site through a finite anatomical occurrence route", () => {
  for (const dosage of inputs("Instill 1 drop in both eyes at 08:00 and 20:00 for 2 doses per eye.")) {
    const due = nextDueDosesDetailed(dosage, query);
    expect(due.map(row => [row.time, row.administration.target?.coding?.[0]?.code, row.administration.amounts[0]?.quantity?.value]))
      .toEqual([["2026-01-05T08:00:00+00:00", "40638003", 1], ["2026-01-05T20:00:00+00:00", "40638003", 1]]);
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 4, unit: "drop" });
  }
});

it.each(["per ear", "orally"])("does not resolve an eye dose through a conflicting finite anatomical occurrence route: %s", route => {
  for (const dosage of inputs("Instill 1 drop in the left eye and right eye at 08:00 and 20:00 for 2 doses " + route + ".")) {
    const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(members.some(member => member.amounts?.some(amount => amount.quantity !== undefined))).toBe(false);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(expect.objectContaining({ code: "missing-dose" }));
  }
});
