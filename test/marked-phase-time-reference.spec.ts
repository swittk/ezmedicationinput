import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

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

it.each([
  ["at 08:00 or 20:00", ["08:00", "20:00"], undefined],
  ["at 07:00 or 12:00 or 19:00", ["07:00", "12:00", "19:00"], undefined],
  ["before breakfast or after dinner", ["07:30", "18:30"], ["ACM", "PCV"]]
] as const)("the new Amount refers to the chosen branch, not every position: %s", (timing, clocks, anchors) => {
  const result = parseSig("Take 1 tablet " + timing + " for 3 days, then take 2 tablets at the same times");
  expect(result.meta.leftoverText).toBeFalsy();
  const from = "2027-01-01T00:00:00Z";
  for (const wire of [result.meta.canonical.course!, toFhirR5Dosages(result.fhir, result.course), result.fhirNext]) {
    const input = JSON.parse(JSON.stringify(wire)) as typeof wire;
    const stages = importCanonicalCourse(input).stages;
    expect(stages).toHaveLength(2);
    for (const stage of stages) expect(stage.administrations).toHaveLength(clocks.length);
    for (let i = 0; i < clocks.length; i++) {
      const before = stages[0].administrations[i], after = stages[1].administrations[i], clock = clocks[i];
      const choice = before.choice!;
      expect(choice?.groupId).toBeTruthy();
      expect(after.choice).toEqual(choice);
      if (anchors) expect(after.schedule?.recurrence?.anchors).toEqual([anchors[i]]);
      else expect(after.schedule?.recurrence?.clocks).toEqual([clock + ":00"]);
      expect(after.schedule?.recurrence?.courseLength).toBeUndefined();
      const query = { from, orderedAt: from, timeZone: "UTC", limit: 5, eventClock: { ACM: "07:30", PCV: "18:30" },
        alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(nextDueDosesDetailed(input, query).map(d => [d.time, d.administration.amounts?.[0].quantity?.value]))
        .toEqual(["01", "02", "03", "04", "05"].map(day =>
          ["2027-01-" + day + "T" + clock + ":00+00:00", day < "04" ? 1 : 2]));
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 5, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 7, unit: "tab" });
    }
  }
});
