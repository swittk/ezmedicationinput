import { expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses,
  parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 12, durationValue: 2, durationUnit: FhirPeriodUnit.Day,
  frequencyDefaults: { byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] },
    byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } } };

it.each([
  ["Clean the skin and let dry. Apply 1 g to the affected area once daily. Wash hands after applying.",
    ["clean", "dry", "wash"], "affected area", 1, "applying"],
  ["ล้างมือแล้วเช็ดมือให้แห้ง. ทายา 1 กรัม บริเวณแผล วันละ 2 ครั้ง. ล้างมือหลังจากทายา.",
    ["wash", "wipe", "dry", "wash"], "wound", 2, "ทายา"],
] as const)("keeps a real 1 g schedule between separately owned original care: %s", (source, expected, site, frequency, activity) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const r6 = structuredClone(parsed.fhirNext);
  for (const input of [structuredClone(parsed.meta.canonical.course!), structuredClone(parsed.fhir), r6,
    structuredClone(toFhirR5Dosages(r6))]) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const row = rows[0], actions = row.syntax?.instructionGraph?.actions ?? [];
    expect(actions.map(a => a.predicate.lemma)).toEqual(expected);
    expect(row.target?.text).toBe(site);
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
    expect(row.schedule?.recurrence).toMatchObject({ frequency, period: 1, periodUnit: FhirPeriodUnit.Day });
    expect(actions[actions.length - 1].args[1]).toMatchObject({
      role: AdviceArgumentRole.Activity, relation: "after", text: activity,
    });
    const slots = frequency === 1 ? ["08:00"] : ["08:00", "20:00"];
    const expectedDue = ["01", "02"].flatMap(day => slots.map(slot => "2027-01-" + day + "T" + slot + ":00+00:00"));
    expect(nextDueDoses(input, query).filter(time => time < "2027-01-03")).toEqual(expectedDue);
    expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({
      totalUnits: frequency * 2, unit: "g", quantityKind: "scheduled",
    });
  }
});

it("keeps a complete caller-declared material rather than splitting its apparent After Activity", () => {
  const s = "Clean the skin and let dry. Apply 1 g to the affected area once daily. Wash hands with water after applying.";
  const parsed = parseSig(s, { instructionConceptMap: {
    "water after applying": { code: "declared-liquid", display: "Whole wash liquid", role: AdviceArgumentRole.Material },
  } });
  const r6 = structuredClone(parsed.fhirNext);
  for (const input of [structuredClone(parsed.meta.canonical.course!), structuredClone(parsed.fhir), r6,
    structuredClone(toFhirR5Dosages(r6))]) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    const wash = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []).find(a => a.predicate.lemma === "wash");
    expect(wash?.args).toMatchObject([
      { role: AdviceArgumentRole.Site, text: "hands" },
      { role: AdviceArgumentRole.Material, text: "water after applying", coding: { code: "declared-liquid" } },
    ]);
    expect(wash?.args.some(arg => arg.role === AdviceArgumentRole.Activity)).toBe(false);
    expect(rows.flatMap(row => row.amounts ?? []).map(a => [a.quantity?.value, a.quantity?.unit])).toEqual([[1, "g"]]);
  }
});

it.each([
  ["en", "Clean the skin and let dry. Apply 1 g to the affected area once daily. Wash hands after applying.",
    ["clean", "dry", "wash"], "affected area", 1],
  ["th", "ล้างมือแล้วเช็ดมือให้แห้ง. ทายา 1 กรัม บริเวณแผล วันละ 2 ครั้ง. ล้างมือหลังจากทายา.",
    ["wash", "wipe", "dry", "wash"], "wound", 2],
] as const)("keeps the original %s care graph schedulable through both generated locales", (sourceLocale, source, expected, site, frequency) => {
  const wires = (candidate: ReturnType<typeof parseSig>) => {
    const r6 = structuredClone(candidate.fhirNext);
    return [structuredClone(candidate.meta.canonical.course!), structuredClone(candidate.fhir), r6,
      structuredClone(toFhirR5Dosages(r6))];
  };
  const initial = parseSig(source, { locale: sourceLocale });
  for (const supplied of wires(initial)) {
    for (const locale of ["en", "th"] as const) {
      const literal = formatSig(supplied, "long", { locale, realizationMode: "normalized" });
      const parsed = parseSig(literal, { locale });
      expect(parsed.meta.leftoverText).toBeFalsy();
      for (const input of wires(parsed)) {
        const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(rows).toHaveLength(1);
        const row = rows[0], graph = row.syntax?.instructionGraph, actions = graph?.actions ?? [];
        expect(actions.map(action => action.predicate.lemma)).toEqual(expected);
        expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
        expect(row.target?.text).toBe(site);
        expect(row.schedule?.recurrence).toMatchObject({ frequency, period: 1, periodUnit: FhirPeriodUnit.Day });
        expect(actions[actions.length - 1].args.filter(arg => arg.role === AdviceArgumentRole.Activity))
          .toMatchObject([{ role: AdviceArgumentRole.Activity, relation: "after", conceptId: "application" }]);
        const slots = frequency === 1 ? ["08:00"] : ["08:00", "20:00"];
        const expectedDue = ["01", "02"].flatMap(day => slots.map(slot => "2027-01-" + day + "T" + slot + ":00+00:00"));
        expect(nextDueDoses(input, query).filter(time => time < "2027-01-03")).toEqual(expectedDue);
        expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({
          totalUnits: frequency * 2, unit: "g", quantityKind: "scheduled",
        });
      }
    }
  }
});
