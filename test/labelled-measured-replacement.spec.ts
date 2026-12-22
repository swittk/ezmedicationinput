import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const first = "สัปดาห์แรกกินครึ่งเม็ดหลังอาหารเช้าและเย็น";
const second = "สัปดาห์ที่สองเพิ่มเป็น 1 เม็ด";
const after = ["08:00", "19:00"];
const day = "2026-11-02T00:00:00+07:00";
const options = { orderedAt: day, from: day, timeZone: "Asia/Bangkok", limit: 40,
  eventClock: { PCM: "08:00", PCV: "19:00", ACM: "07:30", ACV: "17:30" } };

describe("consecutive labelled periods with an independently measured replacement", () => {
  it.each([
    { text: first + " " + second + "หลังอาหารเช้าและเย็น", right: after, locale: "th" as const },
    { text: first + " " + second + "ก่อนอาหารเช้าและเย็น", right: ["07:30", "17:30"], locale: "th" as const },
    { text: "Week 1: take half a tablet after breakfast and dinner. Week 2: increase to 1 tablet after breakfast and dinner.",
      right: after, locale: "en" as const },
    { text: first + " สัปดาห์ที่สองกิน 1 เม็ดหลังอาหารเช้าและเย็น", right: after, locale: "th" as const },
    { text: first, right: [], locale: "th" as const }
  ])("preserves both meal owners and the final bound: $text", ({ text, right, locale }) => {
    const p = parseSig(text, { locale, context: { dosageForm: "tablet" } });
    const expected: [string, number][] = [];
    for (let i = 0; i < 14; i++) {
      const date = i + 2 < 10 ? "0" + (i + 2) : String(i + 2);
      for (const clock of i < 7 ? after : right) expected.push(["2026-11-" + date + "T" + clock, i < 7 ? 0.5 : 1]);
    }
    for (const v of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
      const wire = JSON.parse(JSON.stringify(v));
      expect(nextDueDosesDetailed(wire, options).map(d => [d.time.slice(0, 16), d.administration.amounts?.[0]?.quantity?.value]))
        .toEqual(expected);
      expect(calculateTotalUnits({ ...options, dosage: wire, durationValue: 17, durationUnit: FhirPeriodUnit.Day }).totalUnits)
        .toBe(7 + 7 * right.length);
    }
  });
});
