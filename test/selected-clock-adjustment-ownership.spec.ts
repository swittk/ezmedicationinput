import { expect, it } from "vitest";
import { calculateTotalUnits, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const orderedAt = "2027-01-01T00:00:00Z";
const query = { orderedAt, from: orderedAt, timeZone: "UTC", limit: 10, durationValue: 10, durationUnit: "d" as const };

function fresh(source: string) {
  const p = parseSig(source);
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]
    .map(view => JSON.parse(JSON.stringify(view)));
}

it.each([
  ["ครั้งเดียว", [1, 2, 2, 2, 2, 2, 2, 2], 15],
  ["เป็นเวลา 3 วัน", [1, 1, 1, 2, 2, 2, 2, 2, 2, 2], 17],
  ["", [1, 1, 1, 1, 1, 1, 1, 1, 1, 1], 10],
] as const)("changes the actual Thai clock only at its authored phase endpoint: %s", (bound, quantities, supply) => {
  const source = "รับประทาน 1 เม็ด เวลา 20:00 " + bound + " จากนั้นเพิ่มเฉพาะมื้อ 20:00 เป็น 2 เม็ด เป็นเวลา 7 วัน";
  for (const view of fresh(source)) {
    const due = nextDueDosesDetailed(view, query);
    expect(due.map(d => d.administration.amounts?.[0]?.quantity?.value)).toEqual(quantities);
    expect(due.map(d => d.time.slice(11, 16))).toEqual(quantities.map(() => "20:00"));
    expect(calculateTotalUnits({ ...query, dosage: view }).totalUnits).toBe(supply);
  }
});

it.each([
  "Take 1 tablet at 20:00 for 3 days, then increase only the 15:00 dose to 2 tablets daily for 7 days",
  "รับประทาน 1 เม็ด เวลา 20:00 เป็นเวลา 3 วัน จากนั้นเพิ่มเฉพาะมื้อ 15:00 เป็น 2 เม็ด เป็นเวลา 7 วัน",
])("does not turn an absent named clock into a new medication: %s", source => {
  expect(parseSig(source).meta.leftoverText).toContain("15:00");
  for (const view of fresh(source)) {
    expect(nextDueDosesDetailed(view, query).map(d => [d.time.slice(11,16), d.administration.amounts?.[0]?.quantity?.value]))
      .toEqual([["20:00", 1], ["20:00", 1], ["20:00", 1]]);
    expect(calculateTotalUnits({ ...query, dosage: view }).totalUnits).toBe(3);
  }
});

it("permits a separately authored second dose at a different clock", () => {
  for (const view of fresh("Take 1 tablet at 20:00 for 3 days, then take 2 tablets at 15:00 every day for 7 days")) {
    const due = nextDueDosesDetailed(view, query);
    expect(due[3].time.slice(8,16)).toBe("04T15:00");
    expect(due[3].administration.amounts?.[0]?.quantity?.value).toBe(2);
    expect(calculateTotalUnits({ ...query, dosage: view }).totalUnits).toBe(17);
  }
});

it.each([
  "Do not take 1 tablet at 20:00 for 3 days, then increase only the 20:00 dose to 2 tablets daily for 7 days",
  "ห้ามรับประทาน 1 เม็ด เวลา 20:00 เป็นเวลา 3 วัน จากนั้นเพิ่มเฉพาะมื้อ 20:00 เป็น 2 เม็ด เป็นเวลา 7 วัน",
])("a clock in a prohibition is not a positive dose to increase: %s", source => {
  for (const view of fresh(source)) {
    expect(nextDueDosesDetailed(view, query)).toEqual([]);
    expect(() => calculateTotalUnits({ ...query, dosage: view })).toThrow();
  }
});
