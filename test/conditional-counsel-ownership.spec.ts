import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 3,
  durationValue: 3, durationUnit: FhirPeriodUnit.Day };
function views(source: string) {
  const result = parseSig(source);
  expect(result.meta.leftoverText).toBeFalsy();
  return [result.meta.canonical.course!, JSON.parse(JSON.stringify(result.fhir)),
    JSON.parse(JSON.stringify(result.fhirNext)), JSON.parse(JSON.stringify(toFhirR5Dosages(result.fhir, result.course)))];
}

it.each([
  ["Take 1 tablet daily at 09:00. If dizzy, you may take it with food.", "take", "dizzy"],
  ["กิน 1 เม็ด เวลา 9:00 ทุกวัน. ถ้าคลื่นไส้ อาจกินพร้อมอาหาร", "take", "คลื่นไส้"],
  ["Take 1 tablet daily at 09:00. หากคลื่นไส้ อาจรับประทานพร้อมอาหาร", "take", "คลื่นไส้"],
  ["Take 1 tablet daily at 09:00. If the skin is irritated, may cover with an occlusive dressing.", "cover", "irritated"]
])("keeps the condition on permission, not on the standing medication: %s", (source, lemma, condition) => {
  for (const input of views(source)) {
    const rows = importCanonicalCourse(input).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].predicate).toBeUndefined();
    expect(rows[0].asNeeded).not.toBe(true);
    const graph = rows[0].syntax?.instructionGraph;
    const target = graph?.relations?.find(edge => edge.kind === "if" && edge.condition?.text?.includes(condition))?.toActionIndex;
    expect(target === undefined ? undefined : graph?.actions[target]).toMatchObject({ modality: "may", predicate: { lemma } });
    expect(nextDueDosesDetailed(input, query).map(event => [event.time, !!event.asNeeded])).toEqual([
      ["2027-01-04T09:00:00+00:00", false], ["2027-01-05T09:00:00+00:00", false], ["2027-01-06T09:00:00+00:00", false]
    ]);
    expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: 3, unit: "tab" });
  }
});

it.each([
  ["If nausea occurs, you may take 2 tablets with food.", 2],
  ["If rash may withhold the dose.", undefined],
  ["ถ้ามีผื่นอาจงดยา", undefined]
])("keeps a separately measured or withholding permission independent: %s", (advice, quantity) => {
  for (const input of views("Take 1 tablet daily at 09:00. " + advice)) {
    const rows = importCanonicalCourse(input).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[0].amounts?.[0]?.quantity?.value).toBe(1);
    expect(rows[0].predicate).toBeUndefined();
    expect(rows[1].amounts?.[0]?.quantity?.value).toBe(quantity);
  }
});
