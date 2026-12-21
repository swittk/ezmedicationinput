import { expect, it } from "vitest";
import { AdviceArgumentRole, FhirPeriodUnit, calculateTotalUnits, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const day = "2027-01-01T00:00:00Z";
const timing = { orderedAt: day, from: day, timeZone: "UTC", limit: 2,
  eventClock: { HS: "22:00" }, frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } } };
const views = (p: ReturnType<typeof parseSig>) =>
  [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)].map(input => JSON.parse(JSON.stringify(input)));

function administrations(course: ReturnType<typeof importCanonicalCourse>) {
  const rows: typeof course.stages[number]["administrations"] = [];
  for (const stage of course.stages) rows.push(...stage.administrations);
  return rows;
}

it.each([
  ["Take 2 tablets daily drink 150 mL water", 2, 150],
  ["รับประทาน 2 เม็ด วันละครั้ง ดื่มน้ำตาม 150 มล.", 2, 150],
  ["รับประทาน 1 เม็ด วันละครั้ง ดื่มน้ำ 75 มล.", 1, 75]
] as const)("only the medication owns the daily supply: %s", (source, tablets, volume) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of views(parsed)) {
    const course = importCanonicalCourse(input), members = administrations(course);
    expect(members).toHaveLength(1);
    const beverage = members[0].syntax?.instructionGraph?.actions.filter(a => a.predicate.lemma === "drink");
    expect(beverage).toHaveLength(1);
    expect(beverage![0].args).toContainEqual(expect.objectContaining({
      conceptId: "water", quantity: expect.objectContaining({ value: volume, unit: "mL" })
    }));
    expect(beverage![0].args.filter(a => a.role === AdviceArgumentRole.Amount)).toHaveLength(1);
    expect(nextDueDosesDetailed(input, timing).map(due =>
      [due.time.slice(8, 16), due.administration.amounts?.[0]?.quantity?.value])).toEqual([
        ["01T08:00", tablets], ["02T08:00", tablets]
      ]);
    expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 2 * tablets, unit: "tab" });
  }
});

it.each([
  ["Take 1 tablet daily drink 200 mL water. Take 2 capsules at bedtime.", false],
  ["Take 2 capsules at bedtime. Take 1 tablet daily drink 200 mL water.", true]
] as const)("keeps the other medicine and its own due dose: %s", (source, reverse) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of views(parsed)) {
    const members = administrations(importCanonicalCourse(input));
    expect(members.map(m => m.amounts?.[0]?.quantity?.unit)).toEqual(reverse ? ["cap", "tab"] : ["tab", "cap"]);
    const indices = members.map(m => m.syntax?.instructionGraph?.actions.some(a => a.predicate.lemma === "drink") ?? false);
    expect(indices).toEqual(reverse ? [false, true] : [true, false]);
    expect(nextDueDosesDetailed(input, timing).map(due =>
      [due.time.slice(11, 16), due.administration.amounts?.[0]?.quantity?.unit])).toEqual([["08:00","tab"],["22:00","cap"]]);
  }
});

it("retains each tablet and its measured water across four unit-ending sentences", () => {
  const parts = [1, 2, 3, 4].map(n => `รับประทาน ${n} เม็ด วันละครั้ง ดื่มน้ำตาม ${n * 50} มล.`);
  const parsed = parseSig(parts.join(" "));
  for (const input of views(parsed)) {
    const rows = administrations(importCanonicalCourse(input));
    expect(rows.map(m => [m.amounts?.[0]?.quantity?.value, m.syntax?.instructionGraph?.actions
      .find(a => a.predicate.lemma === "drink")?.args.find(a => a.conceptId === "water")?.quantity?.value]))
      .toEqual([[1, 50], [2, 100], [3, 150], [4, 200]]);
  }
});
