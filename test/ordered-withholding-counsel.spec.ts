import { expect, it } from "vitest";
import { AdviceRelation, calculateTotalUnits, evaluateMedicationCondition, formatSig, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["en", "Take 1 tablet at 08:00 daily. If pulse < 60, hold the dose, then call the clinic.", ", then", "hold"],
  ["th", "กินยา 1 เม็ด เวลา 08:00 วันละครั้ง. หากชีพจร < 60 งดยา แล้วโทรหาแพทย์.", "แล้ว", "withhold-administration"]
] as const)("keeps the original Hold→Call under its pulse guard in %s", (locale, source, marker, withholding) => {
  const result = parseSig(source, { locale });
  expect(result.meta.leftoverText).toBeFalsy();
  for (const value of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    const wire = JSON.parse(JSON.stringify(value));
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    const graph = rows[0].syntax?.instructionGraph!;
    const hold = graph.actions.findIndex(action => action.predicate.lemma === withholding);
    const call = graph.actions.findIndex(action => action.predicate.lemma === "call");
    expect(hold).toBeGreaterThanOrEqual(0);
    expect(call).toBeGreaterThan(hold);
    const link = graph.relations?.find(edge => edge.kind === AdviceRelation.Then &&
      edge.fromActionIndex === hold && edge.toActionIndex === call);
    expect(link?.span && source.slice(link.span.start, link.span.end)).toBe(marker);
    expect(link?.implicit).not.toBe(true);
    expect(graph.relations?.some(edge => edge.kind === AdviceRelation.If && edge.toActionIndex === call &&
      edge.condition?.measurement?.operation === "lt" && edge.condition.measurement.value === 60)).toBe(true);
    for (const pulse of [50, 80]) {
      const from = "2027-01-04T00:00:00Z";
      const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: "d" as const, limit: 7,
        frequencyDefaults: { byCode: { QD: ["08:00"] } },
        evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, { pulse, ชีพจร: pulse }) };
      const due = nextDueDosesDetailed(wire, query);
      expect(due.map(item => [item.time.slice(11, 16), item.administration.amounts?.[0]?.quantity?.value])).toEqual(
        pulse < 60 ? [] : Array.from({ length: 7 }, () => ["08:00", 1]));
      expect(calculateTotalUnits({ dosage: wire, ...query })).toMatchObject({ totalUnits: pulse < 60 ? 0 : 7, unit: "tab" });
    }
  }
});

it("does not extend a Hold predicate across a genuinely separate Call sentence", () => {
  const source = "Take 1 tablet daily. If pulse < 60, hold the dose. Call the clinic.";
  const result = parseSig(source);
  for (const value of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    const wire = JSON.parse(JSON.stringify(value));
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(formatSig(wire, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/unless pulse < 60\. Call the clinic\./);
    const graph = rows[0].syntax?.instructionGraph!;
    const call = graph.actions.findIndex(action => action.predicate.lemma === "call");
    expect(call).toBeGreaterThanOrEqual(0);
    expect(graph.relations?.some(edge => edge.toActionIndex === call &&
      (edge.kind === AdviceRelation.If || edge.kind === AdviceRelation.Then)) ?? false).toBe(false);
  }
});
