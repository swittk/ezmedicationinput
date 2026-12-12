import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const week = { orderedAt: from, from, timeZone: "UTC", limit: 16,
  eventClock: { MORN: "07:15", EVE: "19:30" } };

it.each([
  { source: "Take 1 tablet in the morning, Shake before use, pour into the palm, then wash the face and rinse with water.",
    sites: ["face"], quantity: 1, unit: "tab", times: ["07:15"] },
  { source: "ใช้ 2 มล. เช้าเย็น, เขย่าขวดก่อนใช้, ทาที่แขน, ล้างมือ.",
    sites: ["arm", "hand"], quantity: 2, unit: "mL", times: ["07:15", "19:30"] }
])("keeps the measured member separate from later procedure sites in $source", ({ source, sites, quantity, unit, times }) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const data of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const dosage = JSON.parse(JSON.stringify(data));
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(row => row.target?.text)).toEqual([undefined, ...sites]);
    expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: quantity, unit });
    for (const row of rows.slice(1)) expect(row.amounts?.length ?? 0).toBe(0);
    const due = nextDueDosesDetailed(dosage, week).filter(d => d.time < "2027-01-11");
    expect(due).toHaveLength(7 * times.length);
    for (let i = 0; i < due.length; i++) {
      expect(due[i].time.slice(11, 16)).toBe(times[i % times.length]);
      expect(due[i].administration.amounts?.[0]?.quantity).toMatchObject({ value: quantity, unit });
    }
  }
});
