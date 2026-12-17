import { expect, it } from "vitest";
import { FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-01T00:00:00Z";
const eventClock = { ACM: "07:30", PCM: "08:30", PCD: "12:30", ACV: "17:30", PCV: "18:30",
  MORN: "08:00", NOON: "12:00", HS: "22:00" } as const;
const query = { from, orderedAt: from, timeZone: "UTC", eventClock, limit: 3,
  durationValue: 1, durationUnit: FhirPeriodUnit.Day };

it.each([
  ["รับประทาน 1 เม็ดหลังอาหารเช้าและเที่ยง ครึ่งเม็ดก่อนนอน", "PCM", "PCD", 1, 0.5],
  ["กิน 1 เม็ดก่อนอาหารเช้าและเย็น ครึ่งเม็ดก่อนนอน", "ACM", "ACV", 1, 0.5],
  ["กิน 1 เม็ดหลังอาหารเที่ยงและเย็น ครึ่งเม็ดก่อนนอน", "PCD", "PCV", 1, 0.5],
  ["กิน 2 เม็ดเช้าและเที่ยง 1 เม็ดก่อนนอน", "MORN", "NOON", 2, 1],
  ["Take 1 tablet after breakfast and lunch, half a tablet before bedtime.", "PCM", "PCD", 1, 0.5]
] as const)("does not let the later quantity take one of the earlier quantity's positions: %s",
  (source, first, second, amount, bedtimeAmount) => {
    const p = parseSig(source);
    expect(p.meta.leftoverText).toBeFalsy();
    for (const wire of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const view = JSON.parse(JSON.stringify(wire)) as typeof wire;
      const course = importCanonicalCourse(view);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations.map(d => [
        d.amounts?.[0].quantity?.value, d.schedule?.recurrence?.anchors, d.choice
      ])).toEqual([[amount, [first, second], undefined], [bedtimeAmount, ["HS"], undefined]]);
      expect(nextDueDosesDetailed(view, query).map(d => [
        d.time.slice(11, 16), d.administration.amounts?.[0].quantity?.value
      ])).toEqual([[eventClock[first], amount], [eventClock[second], amount], [eventClock.HS, bedtimeAmount]]);
    }
  });
