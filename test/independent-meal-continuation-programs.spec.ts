import { expect, it } from "vitest";
import { calculateTotalUnits, EventTiming, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
  eventClock: { C: "08:00" }, limit: 70 };
function verify(parts: readonly string[], expected: readonly string[][]) {
  const source = parts.map((day, i) =>
    `Take ${i + 1} ${i ? "tablets" : "tablet"} daily except ${day}${day.endsWith(".") ? "" : "."} Take with food.`).join(" ");
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const dosage of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext),
      toFhirR5Dosages(structuredClone(parsed.fhirNext))]) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
    expect(rows.map(r => [r.amounts?.[0]?.quantity.value, r.excludedWeekdays, r.schedule?.recurrence?.anchors]))
      .toEqual(expected.map((days, i) => [i + 1, days, [EventTiming.Meal]]));
    const due = nextDueDosesDetailed(dosage, query).filter(o => o.time < "2027-01-11");
    const total = expected.reduce((sum, days, i) => sum + (7 - days.length) * (i + 1), 0);
    expect(due.reduce((sum, o) => sum + (o.administration.amounts?.[0]?.quantity.value ?? 0), 0)).toBe(total);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(total);
  }
}

it("keeps each of eight independent weekday-excluded amounts on its own meal schedule", () => {
  verify(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday", "Monday"],
    [["mon"], ["tue"], ["wed"], ["thu"], ["fri"], ["sat"], ["sun"], ["mon"]]);
});
it("does not close the preceding schedule at a dot inside its selected weekday list", () => {
  verify(["Mon., Wed., and Fri.", "Tue. and Fri.", "Wednesday", "Thursday"],
    [["mon", "wed", "fri"], ["tue", "fri"], ["wed"], ["thu"]]);
});

it.each([
  "Take 1 tablet daily except Monday and Wednesday take with food. Take 2 tablets daily except Tuesday and Friday after food.",
  "กินยา 1 เม็ด ทุกวันยกเว้นวันจันทร์และวันพุธ กินพร้อมอาหาร. กินยา 2 เม็ด ทุกวันยกเว้นวันอังคารและวันศุกร์ หลังอาหาร.",
])("keeps a repeated or bare meal on its own weekday-excluded dose: %s", source => {
  const p = parseSig(source), plan = { ...query, eventClock: { C: "07:45", PC: "09:15" } };
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext),
      toFhirR5Dosages(structuredClone(p.fhirNext))]) {
    const rows = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
    expect(rows.map(r => [r.amounts?.[0]?.quantity.value, r.excludedWeekdays, r.schedule?.recurrence?.anchors]))
      .toEqual([[1, ["mon", "wed"], [EventTiming.Meal]], [2, ["tue", "fri"], [EventTiming["After Meal"]]]]);
    const due = nextDueDosesDetailed(input, plan).filter(o => o.time < "2027-01-11");
    for (const [value, time, dates] of [[1, "07:45:00", [5, 7, 8, 9, 10]], [2, "09:15:00", [4, 6, 7, 9, 10]]] as const) {
      expect(due.filter(o => o.administration.amounts?.[0]?.quantity.value === value).map(o => o.time))
        .toEqual(dates.map(d => `2027-01-${d < 10 ? "0" : ""}${d}T${time}+00:00`));
    }
    expect(calculateTotalUnits({ ...plan, dosage: input }).totalUnits).toBe(15);
  }
});
