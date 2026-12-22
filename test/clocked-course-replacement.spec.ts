import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const first = "รับประทานครึ่งเม็ดเวลา 7.00 12.00 และ 17.00 น. 1 สัปดาห์";
const change = " จากนั้นเพิ่มเป็น 1 เม็ดเวลา ";
const one = ["07:00", "12:00", "17:00"];
const orderedAt = "2026-11-02T00:00:00+07:00";

describe("a finite measured course before an overt replacement", () => {
  it.each([
    { source: first + change + "7.00 12.00 และ 17.00 น.", locale: "th" as const, second: one },
    { source: first + change + "8.00 และ 18.00 น.", locale: "th" as const, second: ["08:00", "18:00"] },
    { source: "Take half a tablet at 07:00, 12:00 and 17:00 for 1 week, then increase to 1 tablet at 07:00, 12:00 and 17:00.",
      locale: "en" as const, second: one },
    { source: first, locale: "th" as const, second: [] },
    { source: "Take half a tablet at 07:00, 12:00 and 17:00 for 1 week, then do not take 1 tablet at 07:00.",
      locale: "en" as const, second: [] }
  ])("keeps every independently authored dose and time: $source", ({ source, locale, second }) => {
    const p = parseSig(source, { locale, context: { dosageForm: "tablet" } });
    const expected: [string, number][] = [];
    for (let i = 0; i < 10; i++) {
      const date = i + 2 < 10 ? "0" + (i + 2) : String(i + 2);
      for (const clock of i < 7 ? one : second) expected.push(["2026-11-" + date + "T" + clock, i < 7 ? 0.5 : 1]);
    }
    const query = { orderedAt, from: orderedAt, timeZone: "Asia/Bangkok", limit: 40 };
    for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
      const wire = JSON.parse(JSON.stringify(view));
      const hits = nextDueDosesDetailed(wire, query).filter(hit => hit.time.slice(0, 10) <= "2026-11-11");
      expect(hits.map(hit => [hit.time.slice(0, 16), hit.administration.amounts?.[0]?.quantity?.value])).toEqual(expected);
      expect(calculateTotalUnits({ dosage: wire, ...query, durationValue: 10, durationUnit: FhirPeriodUnit.Day }).totalUnits)
        .toBe(10.5 + 3 * second.length);
    }
  });
});
