import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const day = { orderedAt: from, from, timeZone: "UTC", limit: 10,
  eventClock: { MORN: "07:15", EVE: "19:30", HS: "21:45" } };

it.each([
  { source: "ทายาที่แขนซ้ายเช้าเย็น ทาที่แขนขวาก่อนนอน.",
    sites: ["left arm", "right arm"], events: [["07:15", 0], ["19:30", 0], ["21:45", 1]] },
  { source: "Apply to the left arm in the morning and evening apply to the right arm at bedtime.",
    sites: ["left arm", "right arm"], events: [["07:15", 0], ["19:30", 0], ["21:45", 1]] },
  { source: "หยอดตาขวาเช้าเย็น หยอดตาซ้ายก่อนนอน.",
    sites: ["right eye", "left eye"], events: [["07:15", 0], ["19:30", 0], ["21:45", 1]] },
  { source: "Apply to the left arm at 08:00 apply to the right arm at 18:00.",
    sites: ["left arm", "right arm"], events: [["08:00", 0], ["18:00", 1]] },
  { source: "Apply to the left arm in the morning apply 1 g to the right arm at bedtime.",
    sites: ["left arm", "right arm"], events: [["07:15", 0], ["21:45", 1]], grams: 1 },
  { source: "Apply to the left arm in the morning, apply to the right arm in the morning.",
    sites: ["left arm", "right arm"], events: [["07:15", 0], ["07:15", 1]] },
  { source: "Apply to the forehead at bedtime do not apply to the eyelids in the morning.",
    sites: ["forehead"], events: [["21:45", 0]] },
  { source: "หยอดตาขวาเช้าเย็น ห้ามหยอดตาซ้ายก่อนนอน.",
    sites: ["right eye"], events: [["07:15", 0], ["19:30", 0]] }
])("keeps each selected treatment site with its own timing in $source", ({ source, sites, events, grams }) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const data of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const dosage = JSON.parse(JSON.stringify(data));
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows.map(row => row.target?.text)).toEqual(sites);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual(sites.map((_, i) => i === 1 ? grams : undefined));
    const due = nextDueDosesDetailed(dosage, day).filter(d => d.time < "2027-01-05");
    expect(due.map(d => [d.time.slice(0, 16), d.administration.target?.text]))
      .toEqual(events.map(([time, site]) => ["2027-01-04T" + time, sites[Number(site)]]));
  }
});
