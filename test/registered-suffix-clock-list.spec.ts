import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses,
  nextDueDosesDetailed, parseSig } from "../src";
import { lexInput } from "../src/lexer/lex";

const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
  timeZone: "UTC", limit: 3 };
const lead = "รับประทาน 1 เม็ด เวลา ";

function check(source: string, clocks: string[]) {
  for (const token of lexInput(source))
    expect(token.sourceText).toBe(source.slice(token.sourceStart, token.sourceEnd));
  const result = parseSig(source);
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const times = clocks.map(t => "2027-01-01T" + t + "+00:00");
  for (const dosage of [result.meta.canonical.course!, fresh(result.fhir), fresh(result.fhirNext)]) {
    const saved = structuredClone(dosage);
    const members = importCanonicalCourse(dosage).stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(members[0].schedule?.recurrence?.clocks).toEqual(clocks);
    expect(nextDueDoses(dosage, query)).toEqual(times);
    expect(nextDueDosesDetailed(dosage, query).map(d => d.time)).toEqual(times);
    expect(calculateTotalUnits({ ...query, dosage, durationUnit: FhirPeriodUnit.Day, durationValue: 1 }))
      .toMatchObject({ totalUnits: 3, unit: "tab" });
    expect(dosage).toStrictEqual(saved);
  }
}

it("retains two later clocks after an adjacent Thai clock suffix and slash", () => {
  check(lead + "8 น./20:00/22:00", ["08:00:00", "20:00:00", "22:00:00"]);
});

it("retains both later clocks after a separated Thai suffix and slash", () => {
  for (const list of ["8 น. /20:00/22:00", "8 น. / 20:00 / 22:00"])
    check(lead + list, ["08:00:00", "20:00:00", "22:00:00"]);
});

it("recognizes the attached Thai suffix in a complete clock list", () => {
  check(lead + "8น./20:00/22:00", ["08:00:00", "20:00:00", "22:00:00"]);
});

it("keeps a complete English meridiem at each slash boundary", () => {
  check("Take 1 tablet at 8 a.m./2 p.m./8 p.m.", ["08:00:00", "14:00:00", "20:00:00"]);
});
