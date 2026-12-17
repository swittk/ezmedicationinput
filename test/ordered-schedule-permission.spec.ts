import { expect, it } from "vitest";
import { EventTiming, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

const start = "2027-01-01T00:00:00Z";
const query = {
  orderedAt: start, from: start, timeZone: "UTC", limit: 1,
  eventClock: { [EventTiming.Noon]: "12:15", [EventTiming["After Breakfast"]]: "08:45" },
  frequencyDefaults: { byFrequency: { "freq:1/d": ["07:30"] } }
};

it.each([
  ["Take 1 tablet as needed or at noon.", 0, "12:15"],
  ["Take 1 tablet at noon or as needed.", 1, "12:15"],
  ["Take 1 tablet as needed or daily.", 0, "07:30"],
  ["Take 1 tablet daily or as needed.", 1, "07:30"],
  ["Take 1 capsule as needed or 08:00.", 0, "08:00"],
  ["Use 1 drop as needed or after breakfast.", 0, "08:45"],
  ["Use 1 drop after breakfast or as needed.", 1, "08:45"],
  ["ทาน 1 เม็ด เมื่อจำเป็น หรือ ทุกวัน", 0, "07:30"]
] as const)("keeps the authored time and indication as separate options in %s", (source, prn, time) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const raw of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const wire = JSON.parse(JSON.stringify(raw));
    const { stages } = importCanonicalCourse(wire);
    expect(stages.map(stage => stage.administrations.length)).toEqual([2]);
    const rows = stages[0].administrations;
    const indicated = rows[prn], timed = rows[1 - prn];
    expect(indicated.amounts?.[0].quantity?.value).toBe(1);
    expect(timed.amounts?.[0].quantity?.value).toBe(1);
    expect(indicated.asNeeded).toBe(true);
    expect(indicated.syntax?.prn?.reason).toBeUndefined();
    expect(indicated.schedule?.recurrence).toBeUndefined();
    expect(timed.asNeeded).not.toBe(true);
    expect(indicated.choice?.groupId).toBeTruthy();
    expect(indicated.choice?.groupId).toBe(timed.choice?.groupId);
    expect(indicated.choice?.branchId).not.toBe(timed.choice?.branchId);
    expect(() => nextDueDoses(wire, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    const choice = timed.choice!;
    expect(nextDueDoses(wire, { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } }))
      .toEqual(["2027-01-01T" + time + ":00+00:00"]);
  }
});

it("keeps a cadence that actually qualifies the PRN instruction", () => {
  const parsed = parseSig("Take 1 tablet daily as needed.");
  const [row] = parsed.meta.canonical.course!.stages[0].administrations;
  expect(row.choice).toBeUndefined();
  expect(row.asNeeded).toBe(true);
  expect(row.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
});
