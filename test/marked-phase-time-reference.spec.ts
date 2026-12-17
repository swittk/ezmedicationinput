import { expect, it } from "vitest";
import { nextDueDosesDetailed, parseSig } from "../src";

it.each([
  ["at 08:00 and 20:00", ["08:00", "20:00"]],
  ["before breakfast and at bedtime", ["07:30", "22:00"]]
])("inherits the full %s timing into a new measured phase", (selector, positions) => {
  const parsed = parseSig("Take 1 tablet " + selector + " for 3 days, then take 2 tablets at the same times.");
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const course of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const due = nextDueDosesDetailed(course, {
      orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 8,
      eventClock: { ACM: "07:30", HS: "22:00" }
    });
    expect(due.map(dose => [dose.time, dose.administration.amounts?.[0]?.quantity?.value])).toEqual(
      ["01", "02", "03", "04"].flatMap(day =>
        positions.map(time => ["2027-01-" + day + "T" + time + ":00+00:00", day === "04" ? 2 : 1]))
    );
  }
});

it.each([
  ["at 08:00 and 20:00", "take 2 tablets at the same times for 2 days", ["08:00", "20:00"], "05"],
  ["before breakfast and at bedtime", "take 2 tablets at the same times for 2 days", ["07:30", "22:00"], "05"],
  ["at 08:00", "2 tablets at the same time until 2027-01-08", ["08:00"], "08"],
  ["at 08:00 and 20:00", "take 2 tablets the next day at the same times", ["08:00", "20:00"], "04"]
])("retains %s and the receiving phase's separate course %s", (selector, extent, positions, lastDay) => {
  const parsed = parseSig("Take 1 tablet " + selector + " for 3 days, then " + extent + ".");
  for (const course of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const due = nextDueDosesDetailed(course, {
      orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 20,
      eventClock: { ACM: "07:30", HS: "22:00" }
    });
    expect(due).toHaveLength(Number(lastDay) * positions.length);
    expect(due[3 * positions.length]).toMatchObject({
      time: "2027-01-04T" + positions[0] + ":00+00:00",
      administration: { amounts: [{ quantity: { value: 2, unit: "tab" } }] }
    });
    expect(due[due.length - 1].time).toBe("2027-01-" + lastDay + "T" + positions[positions.length - 1] + ":00+00:00");
  }
});

it("keeps the inherited times and separate Thai course duration", () => {
  const parsed = parseSig("กิน 1 เม็ด เวลา 08:00 และ 20:00 3 วัน แล้วรับประทาน 2 เม็ด เวลาเดิม นาน 2 วัน", { locale: "th" });
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const course of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const due = nextDueDosesDetailed(course, {
      orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 12
    });
    expect(due.map(dose => [dose.time, dose.administration.amounts?.[0]?.quantity?.value])).toEqual(
      ["01", "02", "03", "04", "05"].flatMap(day =>
        ["08:00", "20:00"].map(time => ["2027-01-" + day + "T" + time + ":00+00:00", day < "04" ? 1 : 2]))
    );
  }
});
