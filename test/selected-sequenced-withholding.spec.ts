import { expect, it } from "vitest";
import { AdviceRelation, calculateTotalUnits, evaluateMedicationCondition, formatSig, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages, type MedicationCondition } from "../src";

const fixtures = [
  ["en", "Take 1 tablet at 08:00. Then hold if pulse < 60.", false],
  ["en", "Take 1 tablet at 08:00; then hold the dose if pulse < 60.", false],
  ["en", "Take 1 tablet at 08:00. Then hold if pulse < 60. Take 2 tablets at 20:00.", true],
  ["en", "Take 2 tablets at 20:00. Take 1 tablet at 08:00. Then hold if pulse < 60.", true],
  ["th", "กิน 1 เม็ด เวลา 08:00. จากนั้นงดยาถ้าชีพจรน้อยกว่า 60", false],
  ["th", "กิน 1 เม็ด เวลา 08:00. จากนั้นงดยาถ้าชีพจรน้อยกว่า 60. กิน 2 เม็ด เวลา 20:00", true],
  ["th", "กิน 2 เม็ด เวลา 20:00. กิน 1 เม็ด เวลา 08:00. จากนั้นงดยาถ้าชีพจรน้อยกว่า 60", true],
] as const;

function forms(parsed: ReturnType<typeof parseSig>) {
  const r6 = structuredClone(parsed.fhirNext);
  return [structuredClone(parsed.meta.canonical.course!), structuredClone(parsed.fhir), r6,
    structuredClone(toFhirR5Dosages(r6))];
}

it.each(fixtures)("holds only the selected member after an authored Then (%s: %s)", (locale, source, paired) => {
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  function verify(input: ReturnType<typeof forms>[number]) {
    const rows = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(paired ? 2 : 1);
    const held = rows.find(row => row.amounts?.[0].quantity.value === 1);
    expect(held?.schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
    const graph = held?.syntax?.instructionGraph;
    expect(graph?.actions).toHaveLength(1);
    expect(graph?.actions[0].predicate.semanticClass).toBe("withhold-administration");
    expect(graph?.relations).toContainEqual(expect.objectContaining({
      kind: AdviceRelation.Then, administrationSource: true, toActionIndex: 0
    }));
    expect(graph?.relations).toContainEqual(expect.objectContaining({
      kind: AdviceRelation.If, toActionIndex: 0, targetBindingComplete: true
    }));
    if (paired) {
      const other = rows.find(row => row.amounts?.[0].quantity.value === 2);
      expect(other?.schedule?.recurrence?.clocks).toEqual(["20:00:00"]);
      expect(other?.predicate).toBeUndefined();
      expect(other?.syntax?.instructionGraph?.actions.length ?? 0).toBe(0);
    }
    for (const pulse of [59, 60, 80]) {
      const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z",
        timeZone: "UTC", limit: 2,
        evaluateCondition: (condition: MedicationCondition) =>
          evaluateMedicationCondition(condition, { pulse, "ชีพจร": pulse }) };
      const expected = paired
        ? (pulse < 60 ? ["2027-01-01T20:00:00+00:00", "2027-01-02T20:00:00+00:00"]
          : ["2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00"])
        : pulse < 60 ? [] : ["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"];
      expect(nextDueDoses(input, query)).toEqual(expected);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: (paired ? 4 : 0) + (pulse < 60 ? 0 : 2), unit: "tab" });
    }
  }
  for (const input of forms(parsed)) {
    verify(input);
    for (const target of ["en", "th"] as const) {
      const preview = formatSig(input, "long", { locale: target, realizationMode: "normalized" });
      const cold = parseSig(preview, { locale: target });
      expect(cold.meta.leftoverText).toBeFalsy();
      verify(cold.meta.canonical.course!);
    }
  }
});
