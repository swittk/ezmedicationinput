import { expect, it } from "vitest";
import { FhirPeriodUnit, calculateTotalUnits, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { orderedAt: from, from, timeZone: "UTC", limit: 6,
  frequencyDefaults: { byCode: { QD: ["08:00"], BID: ["09:00", "20:00"] },
    byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["09:00", "20:00"] } } };

function views(source: string) {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]
    .map(input => JSON.parse(JSON.stringify(input)));
}

it.each([
  ["Take 1 tablet daily drink 5 mL solution BID", false],
  ["Drink 5 mL solution BID take 1 tablet daily", true],
  ["รับประทาน 1 เม็ด วันละครั้ง ดื่มสารละลาย 5 มล วันละ 2 ครั้ง", false],
  ["ดื่มสารละลาย 5 มล วันละ 2 ครั้ง รับประทาน 1 เม็ด วันละครั้ง", true]
] as const)("keeps both independently scheduled medicines without a written separator: %s", (text, reverse) => {
  for (const input of views(text)) {
    const course = importCanonicalCourse(input), amounts: (string | number | undefined)[][] = [];
    for (const stage of course.stages) for (const member of stage.administrations) {
      const amount = member.amounts?.[0]?.quantity;
      amounts.push([amount?.value, amount?.unit, member.schedule?.recurrence?.frequency]);
    }
    expect(amounts).toEqual(reverse ? [[5, "mL", 2], [1, "tab", 1]] : [[1, "tab", 1], [5, "mL", 2]]);
    expect(nextDueDosesDetailed(input, query).map(due => {
      const a = due.administration.amounts?.[0]?.quantity;
      return [due.time.slice(8, 16), a?.value, a?.unit];
    })).toEqual([["01T08:00", 1, "tab"], ["01T09:00", 5, "mL"], ["01T20:00", 5, "mL"],
      ["02T08:00", 1, "tab"], ["02T09:00", 5, "mL"], ["02T20:00", 5, "mL"]]);
    expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toThrow(/cannot sum medication supply/i);
  }
});

it("distinguishes separately clocked water from unclocked accompaniment", () => {
  for (const input of views("Take 1 tablet daily drink 200 mL water at 10:00")) {
    const hits = nextDueDosesDetailed(input, { ...query, limit: 2 });
    expect(hits.map(h => [h.time.slice(11, 16), h.administration.amounts?.[0]?.quantity?.unit]))
      .toEqual([["08:00", "tab"], ["10:00", "mL"]]);
  }
  for (const input of views("Take 1 tablet daily drink 200 mL water")) {
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 2, unit: "tab" });
  }
});

it("does not make both alternatives due or release a signed beverage", () => {
  for (const input of views("Take 1 tablet daily or drink 5 mL solution BID")) {
    expect(() => nextDueDosesDetailed(input, query)).toThrow(/choose one branch/i);
  }
  for (const input of views("Take 1 tablet daily and do not drink 5 mL solution BID")) {
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 2, unit: "tab" });
  }
});

it("keeps each local measured medicine and its time across repeated paired instructions", () => {
  const text = [1, 2, 3, 4].map(n => `Take ${n} tablets daily drink ${n * 5} mL solution BID.`).join(" ");
  for (const input of views(text)) {
    const pairs: (string | number | undefined)[][] = [];
    for (const st of importCanonicalCourse(input).stages) for (const a of st.administrations) {
      const amount = a.amounts?.[0]?.quantity;
      pairs.push([amount?.value, amount?.unit, a.schedule?.recurrence?.frequency]);
    }
    expect(pairs).toEqual([[1, "tab", 1], [5, "mL", 2], [2, "tab", 1], [10, "mL", 2],
      [3, "tab", 1], [15, "mL", 2], [4, "tab", 1], [20, "mL", 2]]);
  }
});
