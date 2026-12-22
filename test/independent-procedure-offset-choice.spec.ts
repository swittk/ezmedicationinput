import { expect, it } from "vitest";
import {
  AdviceArgumentRole, FhirPeriodUnit, calculateTotalUnits, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const english = "35 minutes before breakfast or 50 minutes after dinner";
const thai = "35 นาที ก่อนอาหารเช้า หรือ 50 นาที หลังอาหารเย็น";
const later = "20 minutes before lunch or 10 minutes after dinner";
const from = "2027-01-01T00:00:00Z";
const query = {
  from, orderedAt: from, timeZone: "UTC", limit: 12,
  durationValue: 12, durationUnit: FhirPeriodUnit.Day,
  frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } }
};
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

function parsedViews(source: string) {
  const p = parseSig(source);
  expect(p.meta.leftoverText ?? "").toBe("");
  return [
    p.meta.canonical.course!, fresh(p.fhir), fresh(p.fhirNext),
    fresh(toFhirR5Dosages(p.fhir, p.course))
  ];
}

it.each([
  [`Take 1 tablet daily for 8 days; rinse mouth ${english}`, 8, 1, [english]],
  [`Rinse mouth ${english}. Take 1 tablet daily for 8 days.`, 8, 1, [english]],
  [`กิน 1 เม็ด วันละครั้ง 8 วัน; บ้วนปาก ${thai}`, 8, 1, [thai]],
  [`Rinse mouth ${english}. Take 2 tablets daily for 6 days; rinse mouth ${later}.`, 6, 2, [english, later]]
] as const)("keeps the independent medication and the procedure's own full offset choice: %s", (source, days, amount, advice) => {
  for (const wire of parsedViews(source)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    const measured = rows.filter(row => row.amounts?.length);
    expect(measured).toHaveLength(1);
    const recurrence = measured[0].schedule?.recurrence;
    expect(recurrence).toMatchObject({ frequency: 1, courseLength: { value: days } });
    expect(recurrence?.offset).toBeUndefined();
    expect(recurrence?.anchors ?? []).toEqual([]);
    const rinses = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? [])
      .filter(action => action.predicate.lemma === "rinse_mouth");
    expect(rinses.map(action => action.args)).toEqual(advice.map(text => [expect.objectContaining({
      role: AdviceArgumentRole.Time, text, authoredPhrase: true
    })]));
    const due = nextDueDosesDetailed(wire, query);
    expect(due.map(row => row.administration.amounts?.[0]?.quantity?.value)).toEqual(Array(days).fill(amount));
    expect(calculateTotalUnits({ dosage: wire, ...query }).totalUnits).toBe(days * amount);
  }
});

it("keeps a standalone selected Rinse choice as advice, not an administration", () => {
  for (const wire of parsedViews(`Rinse mouth ${english}`)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.every(row => !row.amounts?.length && !row.schedule)).toBe(true);
    expect(rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? [])[0]?.args).toMatchObject([
      { role: AdviceArgumentRole.Time, text: english, authoredPhrase: true }
    ]);
    expect(nextDueDosesDetailed(wire, query)).toEqual([]);
  }
});
