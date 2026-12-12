import { expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC",
  eventClock: { HS: "21:00", MORN: "08:00" } };

it.each([
  { locale: "en", source: "Instill 1 drop in each eye four times daily for 5 days then three times daily for 4 days then twice daily for 3 days then at bedtime",
    site: "both eyes", day: 15, due: 41, drops: 82 },
  { locale: "th", source: "หยอดตาขวา 1 หยด ทุก 2 ชั่วโมง 7 วัน จากนั้น วันละ 4 ครั้ง 5 วัน จากนั้น วันละ 2 ครั้ง 3 วัน จากนั้น ก่อนนอน",
    site: "right eye", day: 17, due: 112, drops: 112 }
])("retains the final bedtime administration after the bounded $locale eye taper", c => {
  const r = parseSig(c.source, { locale: c.locale });
  for (const form of [r.meta.canonical.course!, JSON.parse(JSON.stringify(r.fhir)), JSON.parse(JSON.stringify(r.fhirNext))]) {
    const members = importCanonicalCourse(form).stages.map(s => s.administrations[0]);
    expect(members).toHaveLength(4);
    expect(members.map(m => m.target?.text)).toEqual(Array(4).fill(c.site));
    expect(members[3].amounts?.[0].quantity?.value).toBe(1);
    expect(members[3].schedule?.recurrence?.anchors).toEqual(["HS"]);
    expect(members[3].schedule?.recurrence?.frequency).toBeUndefined();
    const due = nextDueDoses(form, { ...query, limit: c.due });
    expect(due[c.due - 1]).toBe(`2026-12-${c.day}T21:00:00+00:00`);
    expect(calculateTotalUnits({ ...query, dosage: form, durationValue: c.day, durationUnit: "d" }))
      .toMatchObject({ totalUnits: c.drops, unit: "drop" });
  }
});

it.each([
  ["Take 2 tablets every morning for 2 days then 1 tablet for 3 days", "en"],
  ["รับประทานยา 2 เม็ด ทุกเช้า 2 วัน จากนั้น 1 เม็ด 3 วัน", "th"]
])("keeps the administered morning when only the amount and bound change · %s", (s, locale) => {
  const r = parseSig(s, { locale });
  for (const form of [r.meta.canonical.course!, JSON.parse(JSON.stringify(r.fhir)), JSON.parse(JSON.stringify(r.fhirNext))]) {
    expect(nextDueDoses(form, { ...query, limit: 6 })).toEqual([1, 2, 3, 4, 5].map(day =>
      `2026-12-0${day}T08:00:00+00:00`));
    expect(calculateTotalUnits({ ...query, dosage: form, durationValue: 5, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 7, unit: "tab" });
  }
});
