import { expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const start = "2026-10-22T08:00:00+07:00";
const query = { orderedAt: start, from: start, timeZone: "Asia/Bangkok", durationValue: 3, durationUnit: "d" as const, limit: 20 };
function persisted(source: string) {
  const r = parseSig(source);
  return [r.meta.canonical.course!, r.fhir, r.fhirNext, toFhirR5Dosages(r.fhirNext)]
    .map(w => JSON.parse(JSON.stringify(w)) as typeof w);
}

it.each([
  ["Take 2 tablets, repeat 1 tablet twice daily", 2, 1, 2],
  ["กิน 2 เม็ด, กินซ้ำ 1 เม็ด วันละ 2 ครั้ง", 2, 1, 2],
  ["Take 1 tablet, repeat 1 tablet daily", 1, 1, 1]
] as const)("a separately measured Repeat does not authorize an untimed earlier dose: %s", (s, first, second, frequency) => {
  for (const w of persisted(s)) {
    const rows = importCanonicalCourse(w).stages.flatMap(stage => stage.administrations);
    expect(rows.map(a => a.amounts?.[0]?.quantity?.value)).toEqual([first, second]);
    expect(rows[0].schedule?.recurrence?.period).toBeUndefined();
    expect(rows[1].schedule?.recurrence).toMatchObject({ period: 1, periodUnit: "d", frequency });
    const due = nextDueDosesDetailed(w, query);
    expect(due).toHaveLength(query.limit);
    expect(due.every(hit => hit.administration.amounts?.[0]?.quantity?.value === second)).toBe(true);
    expect(() => calculateTotalUnits({ ...query, dosage: w })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([
  ["Give 500 mL over 2 hours, repeat 100 mL twice daily", 500, 100, 1100],
  ["Give 90 mL over 30 minutes, repeat 20 mL every 8 hours", 90, 20, 270]
] as const)("a measured loading infusion is not repeated at the new amount's frequency: %s", (s, first, second, total) => {
  for (const w of persisted(s)) {
    const [a, b] = importCanonicalCourse(w).stages[0].administrations;
    expect(a.schedule?.recurrence).toMatchObject({ count: 1 });
    expect(a.schedule?.recurrence?.period).toBeUndefined();
    expect(b.schedule?.recurrence?.period).toBeDefined();
    const onDayOne = nextDueDosesDetailed(w, query).filter(hit => hit.time.startsWith("2026-10-22"));
    expect(onDayOne.filter(hit => hit.administration.amounts?.[0]?.quantity?.value === first)).toHaveLength(1);
    expect(onDayOne.some(hit => hit.administration.amounts?.[0]?.quantity?.value === second)).toBe(true);
    expect(calculateTotalUnits({ ...query, dosage: w }).totalUnits).toBe(total);
  }
});

it("a separately timed earlier medicine still has its own noon visits", () => {
  const s = "Take 2 capsules at noon. Give 50 mL over 1 hour, repeat 10 mL twice daily.";
  for (const w of persisted(s)) {
    const visits = nextDueDosesDetailed(w, query);
    expect(visits.some(hit => hit.time.includes("T12:00") && hit.administration.amounts?.[0]?.quantity?.unit === "cap")).toBe(true);
    expect(() => calculateTotalUnits({ ...query, dosage: w })).toThrowError(expect.objectContaining({ code: "incompatible-dose-units" }));
  }
});

it("does not bypass selection between alternative measured doses", () => {
  for (const w of persisted("Take 2 tablets or repeat 1 tablet twice daily")) {
    const code = expect.objectContaining({ code: "alternative-choice-required" });
    expect(() => nextDueDosesDetailed(w, query)).toThrowError(code);
    expect(() => calculateTotalUnits({ ...query, dosage: w })).toThrowError(code);
  }
});

it("a signed follow-up cannot add its own measured dose to the loading infusion", () => {
  for (const w of persisted("Give 50 mL over 2 hours, do not repeat 5 mL twice daily")) {
    expect(nextDueDosesDetailed(w, query).map(d => d.administration.amounts?.[0]?.quantity?.value)).toEqual([50]);
    expect(calculateTotalUnits({ ...query, dosage: w }).totalUnits).toBe(50);
  }
});

it("keeps a real morning cadence alongside the separately measured follow-up", () => {
  for (const w of persisted("Take 2 tablets daily at 09:00, repeat 1 tablet twice daily")) {
    const [left, right] = importCanonicalCourse(w).stages[0].administrations;
    expect(left.schedule?.recurrence).toMatchObject({ frequency: 1, clocks: ["09:00:00"] });
    expect(right.schedule?.recurrence).toMatchObject({ frequency: 2 });
    expect(calculateTotalUnits({ ...query, dosage: w }).totalUnits).toBe(12);
  }
});

function expectDays(length: { value?: number; unit?: string; code?: string } | undefined, days: number) {
  expect(length?.value).toBe(days);
  expect(length?.code ?? length?.unit).toBe("d");
}

it.each([
  "Give 80 mL over 1 hour, repeat 40 mL twice daily for 3 days",
  "Give 80 mL over 1 hour, repeat 40 mL for 3 days twice daily"
])("keeps the duration with the separately measured Repeat in either order: %s", s => {
  const sevenDays = { ...query, durationValue: 7 };
  for (const w of persisted(s)) {
    const [a, b] = importCanonicalCourse(w).stages[0].administrations;
    expect(a.schedule?.recurrence).toMatchObject({ count: 1, occurrenceDuration: 1, occurrenceDurationUnit: "h" });
    expect(a.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(b.schedule?.recurrence?.frequency).toBe(2);
    expectDays(b.schedule?.recurrence?.courseLength, 3);
    expect(nextDueDosesDetailed(w, sevenDays).map(hit => hit.administration.amounts?.[0]?.quantity?.value))
      .toEqual([80, 40, 40, 40, 40, 40, 40]);
    expect(calculateTotalUnits({ ...sevenDays, dosage: w }).totalUnits).toBe(320);
  }
});

it.each([
  "Take 2 tablets, repeat 1 tablet twice daily for 3 days",
  "กิน 2 เม็ด, กินซ้ำ 1 เม็ด วันละ 2 ครั้ง เป็นเวลา 3 วัน"
])("does not backfill a course or cadence into an untimed initial measured tablet: %s", s => {
  for (const w of persisted(s)) {
    const [a, b] = importCanonicalCourse(w).stages[0].administrations;
    expect(a.amounts?.[0]?.quantity?.value).toBe(2);
    expect(a.schedule?.recurrence).toBeUndefined();
    expect(b.schedule?.recurrence?.frequency).toBe(2);
    expectDays(b.schedule?.recurrence?.courseLength, 3);
    const due = nextDueDosesDetailed(w, query);
    expect(due.map(x => x.administration.amounts?.[0]?.quantity?.value)).toEqual([1, 1, 1, 1, 1, 1]);
    expect(() => calculateTotalUnits({ ...query, dosage: w })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("keeps an independently prescribed daily tablet beyond the shorter measured Repeat", () => {
  for (const w of persisted("Take 2 tablets at 09:00 daily, repeat 1 tablet twice daily for 3 days")) {
    const sevenDays = { ...query, durationValue: 7 };
    const [a, b] = importCanonicalCourse(w).stages[0].administrations;
    expect(a.schedule?.recurrence).toMatchObject({ frequency: 1, clocks: ["09:00:00"] });
    expect(a.schedule?.recurrence?.courseLength).toBeUndefined();
    expectDays(b.schedule?.recurrence?.courseLength, 3);
    expect(calculateTotalUnits({ ...sevenDays, dosage: w }).totalUnits).toBe(20);
  }
});

it("preserves independently authored treatment lengths on both medicines", () => {
  for (const w of persisted("Take 2 tablets daily for 2 days, repeat 1 tablet twice daily for 4 days")) {
    const [a, b] = importCanonicalCourse(w).stages[0].administrations;
    expectDays(a.schedule?.recurrence?.courseLength, 2);
    expectDays(b.schedule?.recurrence?.courseLength, 4);
    expect(calculateTotalUnits({ ...query, durationValue: 7, dosage: w }).totalUnits).toBe(12);
  }
});

it("does not turn an explicitly shared duration into a Repeat-only duration", () => {
  for (const w of persisted("Give 80 mL over 1 hour, repeat 40 mL twice daily, both for 3 days")) {
    const [a, b] = importCanonicalCourse(w).stages[0].administrations;
    expectDays(a.schedule?.recurrence?.courseLength, 3);
    expectDays(b.schedule?.recurrence?.courseLength, 3);
  }
});

it("an unresolved signed alternative does not license extra visits from a positive suffix", () => {
  const s = "Do not give 80 mL over 1 hour or give 5 mL at 06:00, repeat 40 mL twice daily for 3 days";
  for (const w of persisted(s)) {
    // A future complete alternative is allowed to require selection. A partial
    // positive reading must not acquire seven days of new 5 mL visits.
    const due = (() => {
      try { return nextDueDosesDetailed(w, { ...query, durationValue: 7 }); }
      catch (e) {
        expect(e).toMatchObject({ code: "alternative-choice-required" });
        return [];
      }
    })();
    expect(due.some(d => d.administration.amounts?.[0]?.quantity?.value === 80)).toBe(false);
    expect(due.filter(d => d.administration.amounts?.[0]?.quantity?.value === 5).length).toBeLessThanOrEqual(3);
  }
});
