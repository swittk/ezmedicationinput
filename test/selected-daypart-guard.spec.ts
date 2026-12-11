import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, formatSig,
  importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", eventClock: { MORN: "08:00", HS: "22:00" },
  durationValue: 7, durationUnit: FhirPeriodUnit.Day };

it.each([
  ["Dissolve 1 tablet in water and drink in the morning and at bedtime on Monday and Wednesday. Hold the morning dose if pulse < 60.", "en"],
  ["ละลาย 1 เม็ดในน้ำ แล้วดื่มตอนเช้าและก่อนนอน วันจันทร์และวันพุธ งดยามื้อเช้าถ้าชีพจร < 60", "th"]
] as const)("binds one guarded warning to the selected morning administration in %s", (source, locale) => {
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const input = JSON.parse(JSON.stringify(value));
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members.map(m => m.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["HS"]]);
    expect(members.map(m => m.predicate?.kind)).toEqual(["not", undefined]);
    const graphs = members.map(m => m.syntax?.instructionGraph);
    expect(graphs.map(g => g?.actions.map(a => a.predicate.lemma))).toEqual([
      ["dissolve", "drink", locale === "en" ? "hold" : "withhold-administration"], ["dissolve", "drink"]
    ]);
    expect(graphs[0]?.relations?.filter(r => r.kind === "if")).toMatchObject([
      { toActionIndex: 2, targetBindingComplete: true }
    ]);
    for (const language of ["en", "th"]) {
      const label = formatSig(input, "long", { locale: language, realizationMode: "normalized" });
      expect(label.split("< 60")).toHaveLength(2);
    }
    for (const pulse of [50, 60, 80]) {
      const evaluateCondition = (p: Parameters<typeof evaluateMedicationCondition>[0]) =>
        evaluateMedicationCondition(p, { pulse, ชีพจร: pulse });
      const times = pulse < 60 ? ["22:00"] : ["08:00", "22:00"];
      const due: string[] = [];
      for (const day of ["2027-01-04", "2027-01-06"]) {
        for (const time of times) due.push(day + "T" + time + ":00+00:00");
      }
      expect(nextDueDoses(input, { ...query, evaluateCondition, limit: due.length })).toEqual(due);
      expect(calculateTotalUnits({ ...query, evaluateCondition, dosage: input })).toMatchObject({
        totalUnits: due.length, unit: "tab"
      });
    }
  }
});

it("keeps later positions separate when only the morning dose has a warning", () => {
  const source = "Take 1 tablet in the morning and at noon and at bedtime. Hold the morning dose if pulse < 60.";
  const parsed = parseSig(source);
  for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const input = JSON.parse(JSON.stringify(value));
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members.map(m => m.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["NOON"], ["HS"]]);
    expect(members.map(m => m.syntax?.instructionGraph?.actions.some(a =>
      a.predicate.lemma === "hold") ?? false)).toEqual([true, false, false]);
    for (const pulse of [50, 60]) {
      const opts = { ...query, eventClock: { MORN: "08:00", NOON: "12:00", HS: "22:00" },
        evaluateCondition: (p: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(p, { pulse }) };
      const noon = "2027-01-04T12:00:00+00:00";
      const bedtime = "2027-01-04T22:00:00+00:00";
      const expected = pulse < 60 ? [noon, bedtime] : ["2027-01-04T08:00:00+00:00", noon, bedtime];
      expect(nextDueDoses(input, { ...opts, limit: expected.length })).toEqual(expected);
      expect(calculateTotalUnits({ ...opts, dosage: input })).toMatchObject({
        totalUnits: 7 * expected.length, unit: "tab"
      });
    }
  }
});
