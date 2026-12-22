import { expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const week = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: "d" } as const;
const daily = ["04", "05", "06", "07", "08", "09", "10"];

function check(source: string, expected: [number, string[] | undefined][], units: number, dates = daily) {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const dosage of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => [row.amounts[0]?.quantity?.value, row.schedule?.recurrence?.dayOfWeek])).toEqual(expected);
    expect(calculateTotalUnits({ dosage, ...week })).toMatchObject({ totalUnits: units, unit: "tab" });
    expect(nextDueDoses(dosage, { ...week, limit: dates.length }).map(due => due.slice(0, 10))).toEqual(
      dates.map(date => `2027-01-${date}`));
  }
}

it.each([
  "Take 1 tablet on Monday, 2 tablets on Tuesday and 3 tablets on other days.",
  "Take 1 tablet on Monday, 2 tablets on Tuesday, 3 tablets on the other days.",
  "กินยา 1 เม็ดวันจันทร์, 2 เม็ดวันอังคาร และ 3 เม็ดวันอื่น."
])("uses all preceding weekdays for the final amount in %s", source => {
  check(source, [[1, ["mon"]], [2, ["tue"]], [3, ["wed", "thu", "fri", "sat", "sun"]]], 18);
});

it("keeps the whole list before the last conjunction", () => {
  check("Take 1 tablet on Monday, 2 tablets on Tuesday, 3 tablets on Friday and 4 tablets on other days.",
    [[1, ["mon"]], [2, ["tue"]], [3, ["fri"]], [4, ["wed", "thu", "sat", "sun"]]], 22);
});

it.each([
  "Take 1 tablet on Monday Wednesday Friday on other days take half a tablet",
  "Take 1 tablet on Monday Wednesday Friday and on the other days take half a tablet",
  "กินยา 1 เม็ด วันจันทร์ พุธ ศุกร์ และวันอื่นกินครึ่งเม็ด",
  "กินยา 1 เม็ด วันจันทร์ พุธ ศุกร์ วันอื่นกินครึ่งเม็ด"
])("binds the fronted remaining days to the half tablet in %s", source => {
  check(source, [[1, ["mon", "wed", "fri"]], [0.5, ["tue", "thu", "sat", "sun"]]], 5);
});

it.each([
  "Take 1 tablet on Monday, 2 tablets on Tuesday and 3 tablets on Friday.",
  "กินยา 1 เม็ดวันจันทร์, 2 เม็ดวันอังคาร และ 3 เม็ดวันศุกร์."
])("leaves unlisted days empty when the final day is explicit in %s", source => {
  check(source, [[1, ["mon"]], [2, ["tue"]], [3, ["fri"]]], 6, ["04", "05", "08", "11"]);
});

it.each(["Take 1 tablet every other day for 7 days.", "กินยา 1 เม็ด วันเว้นวัน 7 วัน"])(
  "keeps alternate days as an interval in %s", source => {
    check(source, [[1, undefined]], 4, ["04", "06", "08", "10"]);
  });
