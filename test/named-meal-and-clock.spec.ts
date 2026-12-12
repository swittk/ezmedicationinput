import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, nextDueDoses, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages } from "../src";

const query = { orderedAt: "2027-01-02T00:00:00Z", from: "2027-01-02T00:00:00Z", timeZone: "UTC",
  limit: 2, durationValue: 1, durationUnit: FhirPeriodUnit.Day };

function views(source: string) {
  const p = parseSig(source);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  ["with dinner and at 22:00", "18:30", "18:15"],
  ["at 22:00 and with dinner", "18:30", "18:15"],
  ["30 minutes before dinner and at 22:00", "18:00", "17:45"],
  ["after breakfast and at 22:00", "08:30", "08:15"],
  ["with dinner and at 22:00 twice daily", "18:30", "18:15"]
])("keeps the named meal and exact clock independent in %s", (phrase, usual, configured) => {
  for (const v of views("Take 1 tablet " + phrase)) {
    const before = JSON.stringify(v);
    for (const clinic of [false, true]) {
      const opts = clinic ? { ...query, eventClock: { CV: "18:15", CM: "07:45" }, mealOffsets: { PC: 30 } } : query;
      const times = ["2027-01-02T" + (clinic ? configured : usual) + ":00+00:00", "2027-01-02T22:00:00+00:00"];
      expect(nextDueDoses(v, opts)).toEqual(times);
      expect(nextDueDosesDetailed(v, opts).map(d => d.time)).toEqual(times);
      expect(calculateTotalUnits({ ...opts, dosage: v })).toMatchObject({ totalUnits: 2, unit: "tab" });
    }
    expect(JSON.stringify(v)).toBe(before);
  }
});

it("keeps the exact clock as the only occurrence when the meal qualifies it", () => {
  for (const v of views("Take 1 tablet with dinner at 22:00")) {
    for (const eventClock of [undefined, { CV: "18:15" }]) {
      const opts = { ...query, eventClock };
      expect(nextDueDoses(v, opts)).toEqual(["2027-01-02T22:00:00+00:00", "2027-01-03T22:00:00+00:00"]);
      expect(calculateTotalUnits({ ...opts, dosage: v }).totalUnits).toBe(1);
    }
  }
});

it("merges coincident source positions only on the same administration", () => {
  for (const v of views("Take 1 tablet with dinner and at 18:30")) {
    const doses = nextDueDosesDetailed(v, query);
    expect(doses.map(d => d.time)).toEqual(["2027-01-02T18:30:00+00:00", "2027-01-03T18:30:00+00:00"]);
    expect(doses[0].origins).toEqual([{ kind: "anchor", code: "CV" }, { kind: "clock", clock: "18:30:00" }]);
    expect(calculateTotalUnits({ ...query, dosage: v }).totalUnits).toBe(1);
  }
  for (const v of views("Take 1 tablet at 22:00 and 2 tablets with dinner")) {
    const opts = { ...query, eventClock: { CV: "22:00" } };
    const doses = nextDueDosesDetailed(v, opts);
    expect(doses.map(d => d.time)).toEqual(["2027-01-02T22:00:00+00:00", "2027-01-02T22:00:00+00:00"]);
    expect(doses.map(d => d.administration.amounts?.[0].quantity?.value).sort()).toEqual([1, 2]);
    expect(calculateTotalUnits({ ...opts, dosage: v }).totalUnits).toBe(3);
  }
});

it("keeps the prior dinner inside the original three-dose limit", () => {
  for (const v of views("Take 1 tablet with dinner and at 22:00 for 3 doses")) {
    const opts = { ...query, limit: 5, from: "2027-01-02T19:00:00Z", priorDoseTimes: ["2027-01-02T18:30:00Z"] };
    expect(nextDueDoses(v, opts)).toEqual(["2027-01-02T22:00:00+00:00", "2027-01-03T18:30:00+00:00"]);
  }
});

it("does not resolve an unselected alternative by using default meal times", () => {
  for (const v of views("Take 1 tablet with dinner or at 22:00")) {
    expect(() => calculateTotalUnits({ ...query, dosage: v }))
      .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
  }
});

it.each([
  ["รับประทาน 1 เม็ด หลังตื่นนอนและอาหารกลางวัน, 2 เม็ด พร้อมอาหารเย็นและเวลา 22:00",
    ["06:00", "12:30", "18:30", "22:00"], [1, 1, 2, 2], 6],
  ["รับประทาน 1 เม็ด หลังตื่นนอนและอาหารกลางวัน, 2 เม็ด พร้อมอาหารกลางวันและเวลา 22:00",
    ["06:00", "12:30", "12:30", "22:00"], [1, 1, 2, 2], 6],
  ["กิน 1 เม็ด เช้า, 2 เม็ด พร้อมอาหารกลางวันและเวลา 22:00",
    ["08:00", "12:30", "22:00"], [1, 2, 2], 5]
] as const)("preserves the coordinated positions of each amount in %s", (source, clocks, amounts, totalUnits) => {
  const p = parseSig(source, { locale: "th", context: { dosageForm: "tablet" } });
  const opts = { ...query, limit: clocks.length };
  for (const v of [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)]) {
    const details = nextDueDosesDetailed(v, opts);
    expect(details.map(row => row.time)).toEqual(clocks.map(t => "2027-01-02T" + t + ":00+00:00"));
    expect(details.map(row => row.administration.amounts?.[0].quantity?.value)).toEqual(amounts);
    expect(calculateTotalUnits({ ...opts, dosage: v })).toMatchObject({ totalUnits, unit: "tab" });
  }
});

it("does not infer another clock against a stated single daily count", () => {
  for (const v of views("Take 1 tablet with dinner and at 22:00 once daily")) {
    expect(nextDueDoses(v, query)).toEqual(["2027-01-02T22:00:00+00:00", "2027-01-03T22:00:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage: v }).totalUnits).toBe(1);
  }
});

it("uses the numeral in a daily interval without limiting its two stated clocks", () => {
  for (const source of ["Take 1 tablet every 1 day at 08:00 and 20:00",
    "Instill 1 drop right eye every 1 day at 08:00 and 20:00",
    "Take 1 tablet at 08:00 and 20:00 every 1 day", "รับประทาน 1 เม็ด ทุก 1 วัน เวลา 08:00 และ 20:00 น."]) {
    for (const dosage of views(source)) {
      const before = structuredClone(dosage);
      expect(nextDueDoses(dosage, query)).toEqual(["2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"]);
      expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(2);
      expect(dosage).toStrictEqual(before);
    }
  }
});

it("flags the merged subtotal only for an independently required daily count", () => {
  for (const [source, required] of [
    ["Take 1 tablet twice daily with dinner and at 22:00", true],
    ["Take 1 tablet with dinner and at 22:00 twice daily", true],
    ["รับประทาน 1 เม็ด วันละ 2 ครั้ง พร้อมอาหารเย็นและเวลา 22:00", true],
    ["Take 1 tablet with dinner and at 22:00", false],
    ["Take 1 tablet twice daily with dinner and at 22:00 for one dose", false]
  ] as const) {
    for (const dosage of views(source)) {
      const before = structuredClone(dosage);
      const opts = { ...query, eventClock: { CV: "22:00" } };
      const first = nextDueDosesDetailed(dosage, opts)[0];
      expect(first.time).toBe("2027-01-02T22:00:00+00:00");
      expect(first.origins).toEqual([{ kind: "anchor", code: "CV" }, { kind: "clock", clock: "22:00:00" }]);
      const total = calculateTotalUnits({ ...opts, dosage });
      expect(total.totalUnits).toBe(1);
      expect((total.explanation ?? "").includes("Review the clocks")).toBe(required);
      const moved = calculateTotalUnits({ ...query, dosage, eventClock: { CV: "18:15" } });
      expect(moved.explanation ?? "").not.toContain("Review the clocks");
      expect(dosage).toStrictEqual(before);
    }
  }
});
