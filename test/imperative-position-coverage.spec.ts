import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 3 };
function views(source: string) {
  const p = parseSig(source);
  return [p.meta.canonical.course!, structuredClone(p.fhir),
    structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  ["every morning every week", 1, "wk", "01-08", false],
  ["every morning weekly", 1, "wk", "01-08", false],
  ["every morning every 2 weeks", 2, "wk", "01-15", false],
  ["every morning every month", 1, "mo", "02-01", false],
  ["every morning every week PRN", 1, "wk", "01-08", true],
  ["every morning for 3 days every week", 1, "wk", "", false],
  ["every morning at 08:00 every week", 1, "wk", "01-08", false],
  ["every night every week", 1, "wk", "01-08", false],
  ["every morning weekly for pain", 1, "wk", "01-08", false],
  ["every morning every 2 days", 2, "d", "01-03", false]
] as const)("keeps the complete second imperative's calendar in %s", (tail, period, periodUnit, next, prn) => {
  for (const dosage of views("Take 1 tablet now, take 2 tablets " + tail)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[0].schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(rows[0].schedule?.recurrence?.courseLength).toBeUndefined();
    expect(rows[1].amounts?.[0].quantity?.value).toBe(2);
    expect(rows[1].schedule?.recurrence).toMatchObject({ period, periodUnit });
    if (tail.endsWith("for pain")) {
      const reasons = (row: typeof rows[number]) => row.syntax?.additionalInstructions?.flatMap(i => i.frames ?? [])
        .flatMap(f => f.args).filter(a => a.role === "condition" && a.relation === "for").map(a => a.coding?.code);
      expect(reasons(rows[1])).toEqual(["22253000"]);
      expect(reasons(rows[0]) ?? []).toEqual([]);
    }
    if (!next) expect(rows[1].schedule?.recurrence?.courseLength?.value).toBe(3);
    const time = tail.includes("night") ? "T21:00" : "T08:00";
    const due = nextDueDosesDetailed(dosage, query);
    expect(due.map(d => d.time.slice(5, 16))).toEqual(
      ["01-01T00:00", "01-01" + time, ...(next ? [next + time] : [])]);
    expect(due.map(d => d.asNeeded)).toEqual([false, prn, ...(next ? [prn] : [])]);
    expect(calculateTotalUnits({ ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day, dosage }).totalUnits)
      .toBe(periodUnit === "d" ? 5 : 3);
  }
});

it.each([
  "Take 1 tablet now, take 2 tablets every morning and evening weekly",
  "กิน 1 เม็ดทันที, กิน 2 เม็ด ทุกเช้าและเย็น ทุกสัปดาห์"
])("executes every coordinated weekly position in %s", source => {
  for (const dosage of views(source)) {
    for (const [eventClock, morning, evening] of [
      [undefined, "08:00", "19:00"],
      [{ MORN: "07:15" }, "07:15", "19:00"],
      [{ MORN: "08:00", EVE: "18:00" }, "08:00", "18:00"]
    ] as const) {
      const opts = { ...query, eventClock, limit: 5 };
      const rows = importCanonicalCourse(dosage).stages[0].administrations;
      expect(rows[1].schedule?.recurrence).toMatchObject({
        frequency: 2, period: 1, periodUnit: "wk", anchors: ["MORN", "EVE"]
      });
      expect(nextDueDosesDetailed(dosage, opts).map(d => d.time.slice(5, 16))).toEqual([
        "01-01T00:00", "01-01T" + morning, "01-01T" + evening,
        "01-08T" + morning, "01-08T" + evening
      ]);
      expect(nextDueDosesDetailed(dosage, { ...opts, from: "2027-01-01T12:20:00Z", limit: 1 })[0]
        .time.slice(5, 16)).toBe("01-01T" + evening);
      for (const [durationValue, total] of [[4, 5], [8, 9]])
        expect(calculateTotalUnits({ ...opts, durationValue, durationUnit: FhirPeriodUnit.Day, dosage }).totalUnits)
          .toBe(total);
    }
  }
});

it.each([
  ["Take 2 tablets every morning and evening once weekly", 1, "01-08"],
  ["กิน 2 เม็ด เช้าและเย็น สัปดาห์ละครั้ง", 1, "01-08"],
  ["กิน 2 เม็ด เช้าและเย็น เดือนละครั้ง", 1, "02-01"],
  ["Take 2 tablets every morning and evening every two weeks", 2, "01-15"],
  ["กิน 2 เม็ด ทุกเช้าและเย็น ทุกเดือน", 2, "02-01"],
  ["Take 2 tablets every morning, noon and evening weekly", 3, "01-08"]
] as const)("uses only the positions licensed by %s", (source, count, next) => {
  for (const dosage of views(source)) {
    for (const eventClock of [undefined, { MORN: "08:00", NOON: "12:00", EVE: "18:00" }] as const) {
      const options = { ...query, eventClock, limit: count + 1 };
      const times = nextDueDosesDetailed(dosage, options).map(d => d.time.slice(5, 16));
      expect(times).toEqual(["01-01T08:00", ...(count === 3 ? ["01-01T12:00"] : []),
        ...(count > 1 ? ["01-01T" + (eventClock?.EVE ?? "19:00")] : []), next + "T08:00"]);
      expect(calculateTotalUnits({ ...options, durationUnit: FhirPeriodUnit.Day, durationValue: 4, dosage }).totalUnits)
        .toBe(2 * count);
    }
  }
});

it("keeps the Thai meal offset with the second measured dose", () => {
  for (const dosage of views("กิน 1 เม็ดทันที, กิน 2 เม็ด ก่อนอาหาร 30 นาที")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows[0].schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(rows[1].schedule?.recurrence).toMatchObject({ anchors: ["AC"], offset: 30 });
    expect(nextDueDosesDetailed(dosage, query).map(d => d.time.slice(11, 16))).toEqual(["00:00", "07:30", "12:00"]);
  }
});

it.each([
  ["Take 1 tablet weekly at 9 am and 6 pm", "09:00", "18:00", "01-08"],
  ["กิน 1 เม็ด ทุกสัปดาห์ เวลา 08:00 และ 18:00", "08:00", "18:00", "01-08"],
  ["Take 1 tablet every month at 09:00 and at 18:00", "09:00", "18:00", "02-01"],
  ["Take 1 tablet weekly at 8 am and at bedtime", "08:00", "22:00", "01-08"],
  ["Take 1 tablet weekly at 9 am, 6 pm", "09:00", "", "01-08"],
  ["Take 1 tablet once weekly at 9 am and 6 pm", "09:00", "", "01-08"],
  ["กิน 1 เม็ด สัปดาห์ละครั้ง เวลา 08:00 และ 18:00", "08:00", "", "01-08"],
  ["Take 1 tablet weekly in the morning at 9 am", "09:00", "", "01-08"]
])("distinguishes coordinated clocks from calendar opportunities in %s", (source, first, second, next) => {
  for (const dosage of views(source)) {
    for (const eventClock of [undefined, { HS: "22:00" }] as const) {
      const opts = { ...query, eventClock, limit: second ? 3 : 2 };
      expect(nextDueDosesDetailed(dosage, opts).map(d => d.time.slice(5, 16))).toEqual([
        "01-01T" + first, ...(second ? ["01-01T" + second] : []), next + "T" + first
      ]);
      expect(calculateTotalUnits({ ...opts, dosage, durationValue: 4, durationUnit: FhirPeriodUnit.Day }).totalUnits)
        .toBe(second ? 2 : 1);
    }
  }
});

it.each([
  ["Take 1 tablet every morning and evening every year", 1, 2],
  ["กิน 1 เม็ด ทุกเช้าและเย็น ทุกปี", 1, 2],
  ["Take 1 tablet morning and evening once yearly", 1, 1],
  ["กิน 1 เม็ด เช้าและเย็น ปีละครั้ง", 1, 1],
  ["Take 1 tablet every morning every 2 years", 2, 1],
  ["กิน 1 เม็ด ทุกเช้า ทุก 2 ปี", 2, 1],
  ["Take 1 tablet every morning annually", 1, 1]
] as const)("keeps the full year interval in %s", (source, period, count) => {
  for (const dosage of views(source)) {
    for (const eventClock of [undefined, { MORN: "08:00", EVE: "18:00" }] as const) {
      const opts = { ...query, eventClock, limit: count + 1 };
      expect(importCanonicalCourse(dosage).stages[0].administrations[0].schedule?.recurrence)
        .toMatchObject({ periodUnit: FhirPeriodUnit.Year, period });
      expect(nextDueDosesDetailed(dosage, opts).map(d => d.time.slice(0, 16))).toEqual([
        "2027-01-01T08:00", ...(count === 2 ? ["2027-01-01T" + (eventClock?.EVE ?? "19:00")] : []), (2027 + period) + "-01-01T08:00"
      ]);
      expect(calculateTotalUnits({ ...opts, dosage, durationValue: 1, durationUnit: FhirPeriodUnit.Year }).totalUnits)
        .toBe(count);
    }
  }
});
