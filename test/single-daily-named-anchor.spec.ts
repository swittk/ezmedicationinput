import { parseClauseSign } from "../src/parser";
import { expect, it } from "vitest";
import { calculateTotalUnits, EventTiming, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-02T00:00:00Z";
const q = { from, orderedAt: from, timeZone: "UTC", limit: 2, durationValue: 1, durationUnit: FhirPeriodUnit.Day,
  eventClock: { HS: "21:00", CV: "18:30", MORN: "08:00" } };
const exact = ["2027-01-02T22:00:00+00:00", "2027-01-03T22:00:00+00:00"];

function views(source: string) {
  const p = parseSig(source);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  ["once daily at bedtime at 22:00", "HS"],
  ["with dinner and at 22:00 once daily", "CV"]
])("respects the explicit daily count and preserves both origins in %s", (phrase, code) => {
  for (const v of views("Take 1 tablet " + phrase)) {
    const before = JSON.stringify(v);
    for (const eventClock of [undefined, q.eventClock, { HS: "22:00", CV: "22:00" }]) {
      const opts = { ...q, eventClock };
      expect(nextDueDoses(v, opts)).toEqual(exact);
      const detailed = nextDueDosesDetailed(v, opts);
      for (const d of detailed) expect(d.origins).toEqual([{ kind: "anchor", code }, { kind: "clock", clock: "22:00:00" }]);
      expect(calculateTotalUnits({ ...opts, dosage: v }).totalUnits).toBe(1);
    }
    expect(JSON.stringify(v)).toBe(before);
  }
});

it.each([EventTiming.Dinner, EventTiming["Before Sleep"]])(
  "uses a bare %s position only once per day while preserving two explicit administrations", code => {
    for (const frequency of [1, 2]) {
      const row = { method: { text: "Take" }, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        timing: { repeat: { frequency, period: 1, periodUnit: FhirPeriodUnit.Day,
          when: [code], timeOfDay: ["22:00:00"] } } };
      const r6 = { step: [{ component: [structuredClone(row)] }] };
      for (const v of [[row], r6, importCanonicalCourse([row])]) {
        const expected = code === EventTiming.Dinner ? "18:30" : "21:00";
        expect(nextDueDoses(v, q)).toEqual(frequency === 1 ? exact : [
          "2027-01-02T" + expected + ":00+00:00", exact[0]
        ]);
        expect(calculateTotalUnits({ ...q, dosage: v }).totalUnits).toBe(frequency);
      }
    }
  });

it("preserves independent coarse dayparts, absent counts and explicit offsets", () => {
  for (const [phrase, time] of [
    ["in the morning and at 22:00", "08:00"],
    ["with dinner and at 22:00", "18:30"],
    ["30 minutes before dinner and at 22:00 twice daily", "18:00"]
  ]) {
    for (const v of views("Take 1 tablet " + phrase)) {
      expect(nextDueDoses(v, q)).toEqual(["2027-01-02T" + time + ":00+00:00", exact[0]]);
    }
  }
});

it.each([
  { source: "Before dinner, take 1 tablet at 20:00 daily for 2 days",
    times: ["20:00"], en: "before dinner at 8:00 pm", th: "ก่อนอาหารเย็น เวลา 20:00" },
  { source: "Take 1 tablet before dinner and at 8 pm daily for 2 days.",
    times: ["18:00", "20:00"], en: "before dinner and at 8:00 pm", th: "ก่อนอาหารเย็น และ เวลา 20:00" },
  { source: "ก่อนอาหารเช้า, รับประทาน 1 เม็ด เวลา 08:00 น. วันละ 1 ครั้ง นาน 2 วัน มิฉะนั้น, พบแพทย์",
    times: ["08:00"], en: "before breakfast at 8:00 am", th: "ก่อนอาหารเช้า เวลา 08:00" },
  { source: "Take 1 tablet before breakfast and at 08:00 daily for 2 days",
    times: ["07:00", "08:00"], en: "before breakfast and at 8:00 am", th: "ก่อนอาหารเช้า และ เวลา 08:00" },
  { source: "After lunch, take 1 tablet at 13:30 daily for 2 days",
    times: ["13:30"], en: "after lunch at 1:30 pm", th: "หลังอาหารกลางวัน เวลา 13:30" },
  { source: "Take 1 tablet with dinner and at 22:00 daily for 2 days",
    times: ["18:30", "22:00"], en: "with dinner and at 10:00 pm", th: "พร้อมอาหารเย็น และ เวลา 22:00" }
])("counts the positions selected for each day in $source", ({ source, times, en, th }) => {
  const expected: string[] = [];
  for (const day of ["02", "03"]) {
    for (const time of times) expected.push("2027-01-" + day + "T" + time + ":00+00:00");
  }
  const opts = { ...q, limit: 6, durationValue: 2,
    eventClock: { ACM: "07:00", ACV: "18:00", CV: "18:30", PCD: "12:00" } };
  for (const v of views(source)) {
    expect(nextDueDoses(v, opts)).toEqual(expected);
    expect(calculateTotalUnits({ ...opts, dosage: v }).totalUnits).toBe(expected.length);
    expect(formatSig(v, "long", { locale: "en", realizationMode: "normalized" })).toContain(en);
    expect(formatSig(v, "long", { locale: "th", realizationMode: "normalized" })).toContain(th);
  }
});

it.each([
  { count: "daily", positions: 2, en: "twice daily at bedtime and at", th: "วันละ 2 ครั้ง ก่อนนอน และ เวลา" },
  { count: "once daily", positions: 1, en: "once daily at bedtime at", th: "วันละครั้ง ก่อนนอน เวลา" }
])("keeps the selected bedtime count and resolved origins for $count", ({ count, positions, en, th }) => {
  const source = "Take 1 tablet at bedtime and at 22:00 " + count;
  const p = parseSig(source, { locale: "en", context: { dosageForm: "tablet" } });
  const anchor = { kind: "anchor", code: "HS" }, clock = { kind: "clock", clock: "22:00:00" };
  for (const v of [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)]) {
    const m = importCanonicalCourse(v).stages[0].administrations[0];
    expect(m.schedule?.recurrence?.frequency).toBe(positions);
    expect(formatSig(v, "long", { locale: "en", realizationMode: "normalized" })).toContain(en);
    expect(formatSig(v, "long", { locale: "th", realizationMode: "normalized" })).toContain(th);
    for (const HS of [undefined, "21:00", "22:00"]) {
      const opts = { ...q, eventClock: HS ? { HS } : undefined };
      const details = nextDueDosesDetailed(v, opts);
      const split = positions === 2 && HS === "21:00";
      expect(details.map(d => d.time)).toEqual(split ? ["2027-01-02T21:00:00+00:00", exact[0]] : exact);
      // A separate unconfigured bedtime has no executable origin.
      // Coincident clocks on one administration retain both origins.
      const origins = positions === 2 && !HS ? [clock] : [anchor, clock];
      expect(details.map(d => d.origins)).toEqual(split ? [[anchor], [clock]] : [origins, origins]);
      if (positions === 1 || HS) {
        expect(calculateTotalUnits({ ...opts, dosage: v }).totalUnits).toBe(split ? 2 : 1);
      } else {
        expect(() => calculateTotalUnits({ ...opts, dosage: v })).toThrowError(
          expect.objectContaining({ code: "timing-required" }));
      }
    }
  }
});

it.each([
  { phrase: "with dinner and at 22:00 daily", count: 2 },
  { phrase: "with dinner and at 22:00 every day", count: 2 },
  { phrase: "with dinner and at 22:00 once daily", count: 1 },
  { phrase: "at bedtime and at 22:00 every day", count: 2 },
  { phrase: "at bedtime, 22:00 daily", count: 1 },
  { phrase: "at 8 AM in the morning and at bedtime every day", count: 2 },
  { phrase: "at 8 AM and in the morning and at bedtime every day", count: 3 },
  { phrase: "at 8 AM and in the morning and at bedtime daily", count: 3 }
])("selects the daily count in the grammatical sign for $phrase", ({ phrase, count }) => {
  const source = "Take 1 tablet " + phrase;
  const sign = parseClauseSign(source)!;
  expect(sign.synsem.head.schedule?.frequency).toBe(count);
  for (const v of views(source)) {
    const m = importCanonicalCourse(v).stages[0].administrations[0];
    expect(m.schedule?.recurrence?.frequency).toBe(count);
    const opts = { ...q, durationValue: 2, eventClock: { ...q.eventClock, MORN: "09:00" } };
    expect(calculateTotalUnits({ ...opts, dosage: v }).totalUnits).toBe(2 * count);
  }
});

it.each([" and at ", ", "])("retains the selected connector in the temporal feature for %s", link => {
  const sign = parseClauseSign("Take 1 tablet at bedtime" + link + "22:00 daily")!;
  const implicit = link === ", ";
  const marker = sign.synsem.valence.temporal?.coordinationRanges?.[0];
  expect(marker?.coordination).toBe("conjunction");
  expect(Boolean(marker?.implicit)).toBe(implicit);
  expect(sign.fs.features.SYNSEM).toHaveProperty(
    "features.VALENCE.features.TEMPORAL.features.COORDINATIONS.features.FIRST.features.VALUE.value",
    implicit ? { coordination: "conjunction", implicit: true } : "conjunction");
});

it.each([true, false])("requires an independent bedtime for complete supply with asNeeded=%s", asNeeded => {
  const row = { method: { text: "Take" }, asNeededBoolean: asNeeded,
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day,
      when: [EventTiming["Before Sleep"]], timeOfDay: ["22:00:00"] } } };
  const opts = { ...q, durationValue: 2 };
  const missing = { ...opts, eventClock: undefined };
  for (const input of [[row], importCanonicalCourse([row])]) {
    expect(nextDueDoses(input, missing)).toEqual(exact);
    expect(() => calculateTotalUnits({ ...missing, dosage: input })).toThrowError(
      expect.objectContaining({ code: "timing-required" }));
    expect(calculateTotalUnits({ ...opts, dosage: input })).toMatchObject({
      totalUnits: 4, quantityKind: asNeeded ? "maximum" : "scheduled"
    });
    expect(calculateTotalUnits({ ...opts, dosage: input, eventClock: { HS: "22:00" } }).totalUnits).toBe(2);
  }
});
