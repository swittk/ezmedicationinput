import { expect, it } from "vitest";
import { nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const week = { orderedAt: from, from, timeZone: "UTC", limit: 22,
  eventClock: { MORN: "07:15", EVE: "19:30", HS: "21:45" } };
const days = ["04", "05", "06", "07", "08", "09", "10"];

it.each([
  { source: "Apply to the left arm in the morning, on Fridays apply to the right arm at bedtime.",
    doses: days.map(day => [day + "T07:15", "left arm", undefined])
      .concat([["08T21:45", "right arm", undefined]]) },
  { source: "Use 1 spray in each nostril in the morning and evening skip the evening dose on Sunday.",
    doses: days.map(day => [day + "T07:15", "both nostrils", 1])
      .concat(days.slice(0, 6).map(day => [day + "T19:30", "both nostrils", 1])) },
  { source: "กิน 1 เม็ดเช้าเย็นวันจันทร์และวันศุกร์, งดมื้อเช้าวันศุกร์.",
    doses: [["04T07:15", undefined, 1], ["04T19:30", undefined, 1], ["08T19:30", undefined, 1]] }
])("keeps the selected positions and the subsequent time owner in $source", ({ source, doses }) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const data of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const due = nextDueDosesDetailed(JSON.parse(JSON.stringify(data)), week).filter(d => d.time < "2027-01-11");
    expect(due.map(d => [d.time.slice(8, 16), d.administration.target?.text,
      d.administration.amounts?.[0]?.quantity?.value])).toEqual(doses.slice().sort());
  }
});
