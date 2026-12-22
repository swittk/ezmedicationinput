import { expect, it } from "vitest";
import { AdviceArgumentRole, FhirPeriodUnit, calculateTotalUnits, importCanonicalCourse, nextDueDoses,
  parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4, durationValue: 2, durationUnit: FhirPeriodUnit.Day,
  frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } } };
const due = [
  "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
  "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00",
];
function views(text: string, options?: ParseOptions) {
  const p = parseSig(text, options);
  expect(p.meta.leftoverText).toBeFalsy();
  const r6 = structuredClone(p.fhirNext);
  return [structuredClone(p.meta.canonical.course!), structuredClone(p.fhir), r6, structuredClone(toFhirR5Dosages(r6))];
}

it.each([
  ["Wash hands after applying cream to left arm twice daily", /hands/, /left arm/, "53120007:272741003=7771000"],
  ["ล้างมือหลังทายาที่แขนซ้าย วันละ 2 ครั้ง", /มือ/, /แขนซ้าย/, "53120007:272741003=7771000"],
  ["Wash left knee after applying cream to right arm twice daily", /left knee/, /right arm/, "53120007:272741003=24028007"],
] as const)("retains both original sites and the selected application without inventing a dose: %s", (text, first, second, site) => {
  for (const input of views(text)) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const row = rows[0], graph = row.syntax?.instructionGraph;
    const actions = graph?.actions ?? [];
    expect(actions.map(a => a.predicate.lemma)).toEqual(["wash", "apply"]);
    expect(actions[0].args.find(a => a.role === AdviceArgumentRole.Site)?.text).toMatch(first);
    expect(actions[1].args.find(a => a.role === AdviceArgumentRole.Site)?.text).toMatch(second);
    expect(graph?.relations).toMatchObject([{ kind: "after", fromActionIndex: 0, toActionIndex: 1 }]);
    expect(row.target?.coding?.[0].code).toBe(site);
    expect(row.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day });
    expect(row.amounts?.length ?? 0).toBe(0);
    expect(nextDueDoses(input, query)).toEqual(due);
    expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrowError(expect.objectContaining({ code: "missing-dose" }));
  }
});

it("does not make the administered quantity part of the aftercare Action", () => {
  for (const input of views("Wash hands after applying 1 FTU to left arm twice daily")) {
    const [row] = importCanonicalCourse(input).stages[0].administrations;
    const [wash, apply] = row.syntax?.instructionGraph?.actions ?? [];
    expect(wash.predicate.lemma).toBe("wash");
    expect(wash.args.some(a => a.role === AdviceArgumentRole.Amount)).toBe(false);
    expect(apply.predicate.lemma).toBe("apply");
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "FTU" });
    expect(nextDueDoses(input, query)).toEqual(due);
    expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: 4, unit: "FTU" });
  }
});

it("retains the original located application before a complete anaphoric Thai After Activity", () => {
  for (const input of views("ทายาที่แขนซ้าย วันละ 2 ครั้ง ล้างมือหลังทา")) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const [row] = rows;
    const actions = row.syntax?.instructionGraph?.actions ?? [];
    expect(row.operation?.coding?.[0]?.code ?? row.syntax?.method?.coding?.code).toBe("738991002");
    expect(actions.map(a => a.predicate.lemma)).toEqual(["wash"]);
    expect(row.target?.coding?.[0].code).toBe("53120007:272741003=7771000");
    expect(actions[0].args).toMatchObject([
      { role: AdviceArgumentRole.Site, text: "มือ" },
      { role: AdviceArgumentRole.Activity, relation: "after", text: "ทา" },
    ]);
    expect(row.amounts?.length ?? 0).toBe(0);
    expect(nextDueDoses(input, query)).toEqual(due);
    expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrowError(expect.objectContaining({ code: "missing-dose" }));
  }
});
