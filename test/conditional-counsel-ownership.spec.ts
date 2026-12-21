import { expect, it } from "vitest";
import { corpus } from "./obgyn-original-corpus.fixture";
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

it.each([
  ["If dizzy may rinse the mouth.", "rinse"],
  ["If dizzy may rinse with water.", "rinse"],
  ["If dizzy may take an apple with food.", "take"],
  ["If nausea, should take with food.", "take"],
  ["ถ้าคลื่นไส้ อาจบ้วนปาก.", "rinse_mouth"]
])("keeps an independent procedure, non-medication object or recommendation on its own row: %s", (advice, action) => {
  for (const input of views("Take 1 tablet at 09:00 daily. " + advice)) {
    const rows = importCanonicalCourse(input).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[0].predicate).toBeUndefined();
    expect(rows[0].amounts?.[0]?.quantity?.value).toBe(1);
    expect(rows[0].schedule?.recurrence?.clocks).toEqual(["09:00:00"]);
    expect(rows[1].amounts?.length ?? 0).toBe(0);
    expect(rows[1].schedule).toBeUndefined();
    const graph = rows[1].syntax?.instructionGraph, edge = graph?.relations?.find(r => r.kind === "if");
    expect(edge?.toActionIndex === undefined ? undefined : graph?.actions[edge.toActionIndex]?.predicate.lemma).toBe(action);
  }
});

it.each([
  ["Take 1 tablet daily at 09:00. If nauseated, take it with food.", "nauseated"],
  ["กิน 1 เม็ด เวลา 9:00 ทุกวัน. หากคลื่นไส้ ให้รับประทานพร้อมอาหาร", "คลื่นไส้"]
])("keeps an unmeasured meal instruction within its selected condition: %s", (source, predicate) => {
  for (const input of views(source)) {
    const rows = importCanonicalCourse(input).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].predicate).toBeUndefined();
    expect(rows[0].asNeeded).not.toBe(true);
    const graph = rows[0].syntax?.instructionGraph;
    const edge = graph?.relations?.find(r => r.kind === "if" && r.condition?.text?.includes(predicate));
    const target = edge?.toActionIndex;
    expect(target === undefined ? undefined : graph?.actions[target]?.args)
      .toContainEqual(expect.objectContaining({ role: "time", relation: "with", normalized: "C" }));
    expect(nextDueDosesDetailed(input, query).map(e => e.time)).toEqual([
      "2027-01-04T09:00:00+00:00", "2027-01-05T09:00:00+00:00", "2027-01-06T09:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: 3, unit: "tab" });
  }
});

it.each(["If nauseated, take 2 tablets with food.", "หากคลื่นไส้ ให้รับประทาน 2 เม็ดพร้อมอาหาร"])(
  "does not drop a separately selected Amount to make meal advice: %s", instruction => {
    for (const input of views("Take 1 tablet daily at 09:00. " + instruction)) {
      const rows = importCanonicalCourse(input).stages[0].administrations;
      expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
      expect(rows[0].asNeeded).not.toBe(true);
      expect(rows[1].asNeeded).toBe(true);
    }
  });

it("keeps the selected meal counsel and adjacent measured warnings off the iron schedule", () => {
  const source = corpus.find(([name]) => name === "iron")![1];
  for (const input of views(source)) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(row.predicate).toBeUndefined();
    expect(row.asNeeded).not.toBe(true);
    expect(row.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d", anchors: ["ACM"] });
    const graph = row.syntax?.instructionGraph;
    expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["take", "separate-administration-from", "cause"]);
    expect(graph?.actions[0].args).toContainEqual(expect.objectContaining({ role: "time", relation: "with", normalized: "C" }));
    expect(graph?.actions[1].args).toEqual([expect.objectContaining({ role: "substance" }),
      expect.objectContaining({ role: "duration", quantity: { value: 2, unit: "h", comparator: ">=" } })]);
    expect(graph?.relations).toHaveLength(1);
    expect(graph?.relations?.[0]).toMatchObject({
      kind: "if", toActionIndex: 0, condition: { operator: "any", operands: [{}, {}] }
    });
  }
});
