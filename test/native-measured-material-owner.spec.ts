import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Drink 250 mL water before bedtime for 7 days", "HS", 7],
  ["Drink water 250 mL before bedtime", "HS", undefined],
  ["ดื่มน้ำ 250 มล. ก่อนนอน", "HS", undefined],
  ["Drink 250 mL water after meals daily", "PC", undefined]
] as const)("keeps the original measured material with its own event and course: %s", (text, anchor, courseLength) => {
  const p = parseSig(text);
  expect(p.meta.leftoverText).toBeFalsy();
  const from = "2027-01-01T00:00:00Z";
  for (const wire of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    const copy = JSON.parse(JSON.stringify(wire)) as typeof wire;
    const rows = importCanonicalCourse(copy).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 250, unit: "mL" });
    expect(rows[0].schedule?.recurrence?.anchors).toEqual([anchor]);
    expect(rows[0].schedule?.recurrence?.courseLength?.value).toBe(courseLength);
    const events = nextDueDosesDetailed(copy, { from, orderedAt: from, timeZone: "UTC",
      eventClock: { HS: "22:00", PC: "13:00" }, limit: 1 });
    expect(events.map(x => x.time.slice(11, 16))).toEqual([anchor === "HS" ? "22:00" : "13:00"]);
  }
});

it("does not turn a signed measured material into an executable dose", () => {
  const p = parseSig("Do not drink 250 mL water");
  const from = "2027-01-01T00:00:00Z";
  for (const wire of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    expect(rows.flatMap(row => row.amounts ?? [])).toEqual([]);
    expect(nextDueDosesDetailed(wire, { from, orderedAt: from, timeZone: "UTC", limit: 1 })).toEqual([]);
  }
});
