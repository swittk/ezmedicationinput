import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

it.each([
  { source: "At 8 am and 8 pm, do not take 1 tablet, then take 2 tablets at 10 pm.", times: ["08:00:00", "20:00:00"] },
  { source: "At 7 am, 2 pm and 8 pm, do not take 1 tablet, then take 2 tablets at 10 pm.", times: ["07:00:00", "14:00:00", "20:00:00"] },
  { source: "At 8 am and at 8 pm, do not take 1 tablet, then take 2 tablets at 10 pm.", times: ["08:00:00", "20:00:00"] },
  { source: "At 8 am and at 8 pm. Do not take 1 tablet. Take 2 tablets at 10 pm.", times: [], leftover: "At 8 am and at 8 pm" },
  { source: "เวลา 08:00 และเวลา 20:00, ห้ามรับประทาน 1 เม็ด จากนั้นรับประทาน 2 เม็ดเวลา 22:00", times: ["08:00:00", "20:00:00"] },
  { source: "เวลา 08:00 และ 20:00 ห้ามรับประทาน 1 เม็ด จากนั้นรับประทาน 2 เม็ดเวลา 22:00", times: ["08:00:00", "20:00:00"] },
  { source: "At 8 am and 8 pm. Do not take 1 tablet. Take 2 tablets at 10 pm.", times: [], leftover: "At 8 am and 8 pm" }
])("retains exactly the measured warning's original clock positions: $source", ({ source, times, leftover }) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBe(leftover);
  for (const value of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const wire = JSON.parse(JSON.stringify(value));
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    const warnings = rows.flatMap(r => r.syntax?.instructionGraph?.actions ?? []).filter(f => f.polarity === "negate");
    expect(warnings).toHaveLength(1);
    expect(warnings[0].args.find(a => a.role === "amount")?.quantity?.value).toBe(1);
    expect(warnings[0].args.filter(a => a.role === "time").map(a => a.normalized)).toEqual(times);
    expect(rows.flatMap(r => r.amounts?.map(a => a.quantity?.value) ?? [])).toEqual([2]);
    const from = "2027-01-04T00:00:00Z";
    expect(nextDueDoses(wire, { from, orderedAt: from, timeZone: "UTC", limit: 2 }))
      .toEqual(["2027-01-04T22:00:00+00:00", "2027-01-05T22:00:00+00:00"]);
  }
});
