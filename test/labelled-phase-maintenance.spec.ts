import { expect, it } from "vitest";
import { calculateTotalUnits, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const start = "2026-11-02T00:00:00+07:00";
const query = { orderedAt: start, from: start, timeZone: "Asia/Bangkok", limit: 70, durationValue: 28, durationUnit: "d" as const };
const weeks = "Week 1: take half a tablet twice daily. Week 2: take 1 tablet twice daily.";
it.each([
  [weeks, "en", 0],
  [weeks + " Then take 1 tablet daily.", "en", 14],
  [weeks + " Then take 1 tablet daily indefinitely.", "en", 14],
  [weeks + " Then take 1 tablet daily for 3 days.", "en", 3],
  ["สัปดาห์ที่ 1 กินครึ่งเม็ดวันละสองครั้ง. สัปดาห์ที่ 2 กิน 1 เม็ดวันละสองครั้ง. จากนั้นกิน 1 เม็ดวันละครั้ง.", "th", 14]
] as const)("keeps finite labelled weeks distinct from actual ongoing maintenance: %s", (source, locale, onward) => {
  const p = parseSig(source, { locale, context: { dosageForm: "tablet" } });
  for (const raw of [p.meta.canonical.course!, p.fhirNext, toFhirR5Dosages(p.fhir, p.course), toFhirR5Dosages(p.fhirNext)]) {
    const w = JSON.parse(JSON.stringify(raw)), due = nextDueDosesDetailed(w, query);
    for (let i = 0; i < 28; i++) {
      const value = i < 7 ? 0.5 : 1;
      const clocks = i < 14 ? ["08:00", "20:00"] : i < 14 + onward ? ["09:00"] : [];
      const date = "2026-11-" + ("0" + (i + 2)).slice(-2);
      expect(due.filter(hit => hit.time.startsWith(date)).map(hit => [hit.time.slice(11,16), hit.administration.amounts?.[0]?.quantity?.value]))
        .toEqual(clocks.map(clock => [clock, value]));
    }
    expect(calculateTotalUnits({ dosage: w, ...query }).totalUnits).toBe(21 + onward);
  }
});

it("keeps the final capsule separate from both labelled tablet courses", () => {
  const p = parseSig(weeks + " Then take 2 capsules daily.");
  for (const raw of [p.meta.canonical.course!, p.fhirNext, toFhirR5Dosages(p.fhir, p.course), toFhirR5Dosages(p.fhirNext)]) {
    const w = JSON.parse(JSON.stringify(raw)), due = nextDueDosesDetailed(w, query);
    expect(due.filter(hit => hit.time.startsWith("2026-11-02")).map(hit => hit.administration.amounts?.[0]?.quantity?.value)).toEqual([0.5, 0.5]);
    expect(due.filter(hit => hit.time.startsWith("2026-11-16")).map(hit => hit.administration.amounts?.[0]?.quantity?.value)).toEqual([2]);
    expect(() => calculateTotalUnits({ dosage: w, ...query })).toThrow(expect.objectContaining({ code: "incompatible-dose-units" }));
  }
});

it.each(["Then hold 1 tablet daily.", "Then something else."])("does not turn %s into permission to overlap the two earlier weeks", tail => {
  const p = parseSig(weeks + " " + tail);
  for (const raw of [p.meta.canonical.course!, p.fhirNext, toFhirR5Dosages(p.fhir, p.course), toFhirR5Dosages(p.fhirNext)]) {
    const w = JSON.parse(JSON.stringify(raw));
    const early = nextDueDosesDetailed(w, { ...query, limit: 4 }).filter(hit => hit.time.startsWith("2026-11-02"));
    expect(early.map(hit => [hit.time.slice(11, 16), hit.administration.amounts?.[0]?.quantity?.value]))
      .toEqual([["08:00", 0.5], ["20:00", 0.5]]);
  }
});
