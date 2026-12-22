import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, type CanonicalAdministration,
  parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { orderedAt: from, from, timeZone: "UTC", limit: 24, durationValue: 7, durationUnit: FhirPeriodUnit.Day };
const cases = [
  { locale: "en", warning: "If dizzy, do not chew or take 2 tablets twice daily on Fridays.",
    medication: "Take 1 tablet at noon.", other: "Take 3 tablets at 6 am." },
  { locale: "th", warning: "ถ้าเวียนศีรษะ ห้ามบดหรือรับประทาน 2 เม็ด วันละสองครั้ง วันศุกร์.",
    medication: "รับประทาน 1 เม็ด เวลา 12:00.", other: "รับประทาน 3 เม็ด เวลา 06:00." }
] as const;

function wires(source: string, locale: "en" | "th") {
  const p = parseSig(source, { locale });
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  expect(p.meta.leftoverText).toBeUndefined();
  return [p.meta.canonical.course!, fresh(p.fhir), fresh(p.fhirNext), fresh(toFhirR5Dosages(p.fhirNext))];
}
function administrations(value: ReturnType<typeof wires>[number]) {
  const rows: CanonicalAdministration[] = [];
  for (const stage of importCanonicalCourse(value).stages)
    for (const row of stage.administrations) rows.push(row);
  return rows;
}
function dueAmounts(value: ReturnType<typeof wires>[number], predicate: boolean) {
  return nextDueDosesDetailed(value, { ...query, evaluateCondition: () => predicate })
    .filter(row => row.time.slice(0, 10) < "2027-01-11")
    .map(row => row.administration.amounts?.[0]?.quantity?.value);
}

it.each(cases)("retains a disjoint measured warning as advice in either source order ($locale)", ({ locale, warning, medication }) => {
  for (const source of [warning + " " + medication, medication + " " + warning]) {
    for (const value of wires(source, locale)) {
      const rows = administrations(value);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(rows[0].conditionTarget).toBeUndefined();
      expect(rows[0].predicate).toBeUndefined();
      const graph = rows[0].syntax!.instructionGraph!;
      expect(graph.actions).toHaveLength(2);
      expect(graph.actions.every(a => a.polarity === "negate" &&
        a.args.some(x => x.role === "time" && x.normalized === "fri") &&
        a.args.some(x => x.role === "time" && x.normalized === "BID"))).toBe(true);
      expect(graph.actions[1].args).toContainEqual(expect.objectContaining({ role: "amount", quantity: { value: 2, unit: "tab" } }));
      expect(graph.relations).toEqual([expect.objectContaining({ kind: "if", toActionIndex: 0 }),
        expect.objectContaining({ kind: "if", toActionIndex: 1 })]);
      for (const predicate of [true, false]) {
        expect(dueAmounts(value, predicate)).toEqual(Array(7).fill(1));
        expect(calculateTotalUnits({ ...query, dosage: value, evaluateCondition: () => predicate }).totalUnits).toBe(7);
      }
    }
  }
});

it.each(cases)("does not allocate a warning between two independently measured doses ($locale)", ({ locale, warning, medication, other }) => {
  for (const value of wires([medication, warning, other].join(" "), locale)) {
    const rows = administrations(value);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, undefined, 3]);
    for (const row of [rows[0], rows[2]]) {
      expect(row.conditionTarget).toBeUndefined();
      expect(row.predicate).toBeUndefined();
    }
    expect(rows[1].conditionTarget).toBeUndefined();
    expect(rows[1].syntax?.instructionGraph?.actions?.map(a => a.polarity)).toEqual(["negate", "negate"]);
    const expected: number[] = [];
    for (let i = 0; i < 7; i++) expected.push(3, 1);
    for (const predicate of [true, false]) expect(dueAmounts(value, predicate)).toEqual(expected);
  }
});

it.each([
  ["en", "Take 2 tablets at noon on Fridays. If dizzy, do not take 2 tablets on Fridays."],
  ["th", "รับประทาน 2 เม็ด เวลา 12:00 วันศุกร์. ถ้าเวียนศีรษะ ห้ามรับประทาน 2 เม็ด วันศุกร์."]
] as const)("retains a genuinely selected guarded dose rather than converting it into advice (%s)", (locale, source) => {
  for (const value of wires(source, locale)) {
    expect(dueAmounts(value, true)).toEqual([2]);
    expect(dueAmounts(value, false)).toEqual([]);
  }
});
