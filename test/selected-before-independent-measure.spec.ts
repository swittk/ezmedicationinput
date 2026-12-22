import { expect, it } from "vitest";
import { AdviceArgumentRole, AdviceRelation, FhirPeriodUnit, calculateTotalUnits, formatSig, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const window = { orderedAt: from, from, timeZone: "UTC", limit: 4, durationValue: 2, durationUnit: FhirPeriodUnit.Day };
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
function shapes(result: ReturnType<typeof parseSig>) {
  return [fresh(result.meta.canonical.course!), fresh(result.fhir), fresh(result.fhirNext),
    fresh(toFhirR5Dosages(fresh(result.fhirNext)))];
}

function retainsClosedPreparation(dosage: ReturnType<typeof shapes>[number], amount: number) {
  const administrations = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
  expect(administrations).toHaveLength(1);
  const [member] = administrations;
  expect(member.amounts?.map(amount => amount.quantity)).toMatchObject([{ value: amount, unit: "mL" }]);
  expect(member.route?.coding?.[0]?.code).toBe("26643006");
  expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1 });
  const shake = member.syntax?.instructionGraph?.actions.find(a => a.predicate.lemma === "shake");
  expect(shake?.args).toEqual(expect.arrayContaining([
    expect.objectContaining({role: AdviceArgumentRole.Container, conceptId: "bottle"}),
    expect.objectContaining({role: AdviceArgumentRole.Activity, relation: AdviceRelation.Before, conceptId: "use"}),
  ]));
  expect(member.schedule?.activityTiming?.length ?? 0).toBe(0);
  expect(nextDueDoses(dosage, window)).toEqual([
    "2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00",
    "2027-01-05T08:00:00+00:00", "2027-01-05T20:00:00+00:00",
  ]);
  expect(calculateTotalUnits({...window, dosage})).toMatchObject({ totalUnits: amount * 4, unit: "mL" });
}

it.each([
  ["en", "Shake bottle before use. Take 5 mL orally twice daily.", 5],
  ["th", "เขย่าขวดก่อนใช้. รับประทานครั้งละ 2.5 มิลลิลิตร วันละ 2 ครั้ง.", 2.5],
] as const)("keeps %s Before-use preparation on the original action across detached output and cold normalized text", (locale, source, amount) => {
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const dosage of shapes(parsed)) {
    retainsClosedPreparation(dosage, amount);
    for (const outputLocale of ["en","th"] as const) {
      const text = formatSig(dosage, "long", { locale: outputLocale, realizationMode: "normalized" });
      const reparsed = parseSig(text, { locale: outputLocale });
      expect(reparsed.meta.leftoverText).toBeFalsy();
      for (const original of shapes(reparsed)) retainsClosedPreparation(original, amount);
    }
  }
});
