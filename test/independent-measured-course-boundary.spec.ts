import { expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

it.each([
  {
    input: "Instill 1 drop in right eye at 08:00, 12:00 and 20:00 for 7 days and 1 drop in left eye at 08:00 and 20:00 for 3 days.",
    sites: ["right eye", "left eye"], amounts: [1, 1], first: ["08:00", "12:00", "20:00"], total: 27
  },
  {
    input: "Apply 1 g to the left arm at 08:00, 12:00 and 20:00 for 7 days and 2 g to the right arm at 08:00 and 20:00 for 3 days.",
    sites: ["left arm", "right arm"], amounts: [1, 2], first: ["08:00", "12:00", "20:00"], total: 33
  },
  {
    input: "Take 1 tablet at 08:00 and 20:00 for 7 days and 2 tablets at 08:00 and 20:00 for 3 days.",
    sites: [undefined, undefined], amounts: [1, 2], first: ["08:00", "20:00"], total: 26
  },
  {
    input: "รับประทาน 1 เม็ด เวลา 08:00 และ 20:00 นาน 7 วัน และ 2 เม็ด เวลา 08:00 และ 20:00 นาน 3 วัน",
    sites: [undefined, undefined], amounts: [1, 2], first: ["08:00", "20:00"], total: 26
  }
])("keeps the original owner of each Amount, Clock and Course: $input", ({ input, sites, amounts, first, total }) => {
  const parsed = parseSig(input);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const orderedAt = "2026-03-06T00:00:00Z";
  const query = { orderedAt, from: orderedAt, timeZone: "UTC", limit: 30 };
  for (const wire of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.target?.text ?? row.site?.text)).toEqual(sites);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual(amounts);
    expect(rows.map(row => row.schedule?.recurrence?.courseLength?.value)).toEqual([7, 3]);
    expect(rows.map(row => row.schedule?.recurrence?.clocks)).toEqual([
      first.map(time => time + ":00"), ["08:00:00", "20:00:00"]
    ]);
    expect(calculateTotalUnits({ dosage: wire, ...query, durationValue: 10, durationUnit: "d" }).totalUnits).toBe(total);
    const later = "2026-03-09";
    expect(nextDueDoses(wire, { ...query, from: later + "T00:00:00Z" }).filter(due => due.startsWith(later))
      .map(due => due.slice(11, 16))).toEqual(first);
    expect(nextDueDoses(wire, { ...query, from: "2026-03-13T00:00:00Z" })).toEqual([]);
  }
});

it("preserves a shared trailing Course without replacing either member's local clocks", () => {
  const parsed = parseSig("Instill 1 drop in right eye at 08:00, 12:00 and 20:00 and 1 drop in left eye at 08:00 and 20:00 for 7 days.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  const orderedAt = "2026-03-06T00:00:00Z";
  for (const dosage of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => [row.target?.text ?? row.site?.text, row.amounts?.[0]?.quantity?.value,
      row.schedule?.recurrence?.courseLength?.value, row.schedule?.recurrence?.clocks])).toEqual([
      ["right eye", 1, 7, ["08:00:00", "12:00:00", "20:00:00"]],
      ["left eye", 1, 7, ["08:00:00", "20:00:00"]]
    ]);
    expect(calculateTotalUnits({ dosage, orderedAt, from: orderedAt, timeZone: "UTC", durationValue: 10, durationUnit: "d" }).totalUnits).toBe(35);
    expect(nextDueDoses(dosage, { orderedAt, from: "2026-03-13T00:00:00Z", timeZone: "UTC", limit: 1 })).toEqual([]);
  }
});
