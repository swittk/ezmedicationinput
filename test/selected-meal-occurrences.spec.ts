import { expect, it } from "vitest";
import {
  AdviceArgumentRole, calculateTotalUnits, EventTiming, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages
} from "../src";

const query = {
  orderedAt: "2026-12-05T00:00:00+07:00", from: "2026-12-05T00:00:00+07:00",
  timeZone: "Asia/Bangkok", limit: 12, config: { eventClock: { CM: "08:00", CV: "18:30" } }
};
function views(source: string) {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)];
}

it("distributes a daily count over offset and unshifted meal positions in both languages", () => {
  for (const source of [
    "Take 1 tablet BID 30 minutes before breakfast and with dinner on Monday and Wednesday",
    "Take 1 tablet BID on Monday and Wednesday 30 minutes before breakfast and with dinner",
    "รับประทาน 1 เม็ด วันละ 2 ครั้ง ก่อนอาหารเช้า 30 นาที และพร้อมอาหารเย็น ทุกวันจันทร์และวันพุธ"
  ]) for (const dosage of views(source)) {
    const members = importCanonicalCourse(dosage).stages[0].administrations;
    expect(members.map(m => m.schedule?.recurrence)).toMatchObject([
      { frequency: 1, period: 1, periodUnit: "d", anchors: ["ACM"], offset: 30, dayOfWeek: ["mon", "wed"] },
      { frequency: 1, period: 1, periodUnit: "d", anchors: ["CV"], dayOfWeek: ["mon", "wed"] }
    ]);
    expect(nextDueDoses(dosage, { ...query, limit: 4 })).toEqual([
      "2026-12-07T07:30:00+07:00", "2026-12-07T18:30:00+07:00",
      "2026-12-09T07:30:00+07:00", "2026-12-09T18:30:00+07:00"
    ]);
    expect(calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 4, unit: "tab" });
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }).match(/once daily/g)).toHaveLength(2);
    expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }).match(/วันละครั้ง/g)).toHaveLength(2);
  }
});

it("shares one finite allowance across eligible Mondays regardless of count order", () => {
  for (const source of [
    "Take 1 tablet BID 30 minutes before breakfast and with dinner on Monday for 3 doses",
    "Take 1 tablet BID 30 minutes before breakfast and with dinner for 3 doses on Monday",
    "Take 1 tablet 30 minutes before breakfast and with dinner on Monday for 3 doses",
    "รับประทาน 1 เม็ด วันละ 2 ครั้ง ก่อนอาหารเช้า 30 นาที และพร้อมอาหารเย็น ทุกวันจันทร์ รวม 3 ครั้ง"
  ]) for (const dosage of views(source)) {
    const members = importCanonicalCourse(dosage).stages[0].administrations;
    const limits = members.map(m => m.schedule?.recurrence?.sharedCount);
    expect(limits[0]).toMatchObject({ count: 3, sameAdministration: true });
    expect(limits[1]).toEqual(limits[0]);
    expect(nextDueDoses(dosage, query)).toEqual([
      "2026-12-07T07:30:00+07:00", "2026-12-07T18:30:00+07:00", "2026-12-14T07:30:00+07:00"
    ]);
    expect(calculateTotalUnits({ dosage, ...query, durationValue: 28, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 3, unit: "tab" });
  }
});

it("assigns two of three positions to a coordinated pair of meals", () => {
  const source = "Take 1 tablet three times daily 30 minutes before breakfast and with lunch and after dinner for 2 days";
  for (const dosage of views(source)) {
    const members = importCanonicalCourse(dosage).stages[0].administrations;
    expect(members.map(m => m.schedule?.recurrence)).toMatchObject([
      { frequency: 1, anchors: ["ACM"], offset: 30 }, { frequency: 2, anchors: ["CD", "PCV"] }
    ]);
    expect(calculateTotalUnits({ dosage, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(6);
  }
});

it("retains independent exclusions on the positions of a shared daily dose", () => {
  const source = "Take 1 tablet BID 30 minutes before breakfast except Saturday and with dinner except Sunday for 2 days";
  for (const dosage of views(source)) {
    expect(nextDueDoses(dosage, query)).toEqual(["2026-12-05T18:30:00+07:00", "2026-12-06T07:30:00+07:00"]);
    expect(calculateTotalUnits({ dosage, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(2);
  }
});

it("leaves the second position unresolved when only breakfast is specified", () => {
  for (const dosage of views("Take 1 tablet twice daily with breakfast")) {
    expect(() => calculateTotalUnits({ dosage, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
      .toThrow(expect.objectContaining({ code: "timing-required" }));
  }
});

it("distinguishes exact occurrence totals from preserved Thai quantity and range wording", () => {
  for (const dosage of views("รับประทาน 1 เม็ด ก่อนอาหารเช้า รวม 3 ครั้ง")) {
    expect(nextDueDoses(dosage, query)).toHaveLength(3);
    expect(calculateTotalUnits({ dosage, ...query, durationValue: 14, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(3);
  }
  for (const tail of ["รวม 3 เม็ด", "รวม 3-5 ครั้ง"]) {
    for (const dosage of views("รับประทาน 1 เม็ด ก่อนอาหารเช้า " + tail)) {
      const member = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(member.schedule?.recurrence?.count).toBeUndefined();
      expect(member.additionalInstructions).toContainEqual(expect.objectContaining({ text: tail }));
    }
  }
});

it.each(["on Monday for 3 doses", "for 3 doses on Monday"])(
  "finishes pending selected Time and shares the authored total without inventing a frequency: %s", tail => {
    const parsed = parseSig("Take 1 tablet 30 minutes before breakfast and with dinner " + tail);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const dosage = JSON.parse(JSON.stringify(wire));
      const rows = importCanonicalCourse(dosage).stages[0].administrations;
      expect(rows.map(member => member.schedule?.recurrence)).toMatchObject([
        { anchors: ["ACM"], offset: 30, dayOfWeek: ["mon"], sharedCount: { count: 3, sameAdministration: true } },
        { anchors: ["CV"], dayOfWeek: ["mon"], sharedCount: { count: 3, sameAdministration: true } }
      ]);
      expect(rows[0].schedule?.recurrence?.sharedCount).toEqual(rows[1].schedule?.recurrence?.sharedCount);
      expect(rows.map(row => row.schedule?.recurrence?.frequency)).toEqual([undefined, undefined]);
      expect(nextDueDoses(dosage, query)).toEqual([
        "2026-12-07T07:30:00+07:00", "2026-12-07T18:30:00+07:00", "2026-12-14T07:30:00+07:00"
      ]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 28, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 3, unit: "tab" });
    }
  }
);

it("does not move a Calendar or Count without a shared owner and allowance", () => {
  for (const [input, count] of [
    ["Take 1 tablet 30 minutes before breakfast and with dinner on Monday.", undefined],
    ["Take 1 tablet 30 minutes before breakfast. Take 2 capsules with dinner on Monday for 3 doses.", 3]
  ] as const) for (const wire of views(input)) {
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0].quantity.value)).toEqual([1, count ? 2 : 1]);
    expect(rows.map(row => row.schedule?.recurrence?.dayOfWeek)).toEqual([undefined, ["mon"]]);
    expect(rows.map(row => row.schedule?.recurrence?.count)).toEqual([undefined, count]);
    expect(rows.map(row => row.schedule?.recurrence?.sharedCount)).toEqual([undefined, undefined]);
  }
});

it.each(["on Thursday for 2 doses", "for 2 doses on Thursday"])(
  "composes independent measured positions without stealing the neighboring day's allowance: %s", tail => {
    const parsed = parseSig(
      "Take 1 tablet 30 minutes before breakfast and with dinner on Monday for 3 doses. " +
      "Take 2 tablets 45 minutes before breakfast and with dinner " + tail + "."
    );
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const dosage = JSON.parse(JSON.stringify(wire));
      const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(rows.map(row => row.amounts?.[0].quantity.value)).toEqual([1, 1, 2, 2]);
      expect(rows.map(row => row.schedule?.recurrence)).toMatchObject([
        { anchors: ["ACM"], offset: 30, dayOfWeek: ["mon"], sharedCount: { count: 3, sameAdministration: true } },
        { anchors: ["CV"], dayOfWeek: ["mon"], sharedCount: { count: 3, sameAdministration: true } },
        { anchors: ["ACM"], offset: 45, dayOfWeek: ["thu"], sharedCount: { count: 2, sameAdministration: true } },
        { anchors: ["CV"], dayOfWeek: ["thu"], sharedCount: { count: 2, sameAdministration: true } }
      ]);
      const allowances = rows.map(row => row.schedule?.recurrence?.sharedCount?.groupId);
      expect(allowances[0]).toBe(allowances[1]);
      expect(allowances[2]).toBe(allowances[3]);
      expect(allowances[0]).not.toBe(allowances[2]);
      expect(nextDueDoses(dosage, query)).toEqual([
        "2026-12-07T07:30:00+07:00", "2026-12-07T18:30:00+07:00",
        "2026-12-10T07:15:00+07:00", "2026-12-10T18:30:00+07:00", "2026-12-14T07:30:00+07:00"
      ]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 28, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 7, unit: "tab" });
    }
  });

it.each([
  ["before breakfast and with lunch and with dinner", ["ACM", "CD", "CV"], [
    "2026-12-07T08:00:00+07:00", "2026-12-07T12:30:00+07:00", "2026-12-07T18:30:00+07:00"
  ]],
  ["at wardbell and at restbell", ["NOON", "HS"], [
    "2026-12-07T12:00:00+07:00", "2026-12-07T22:00:00+07:00"
  ]]
] as const)("retains a complete registered Time list beside a separate measured schedule: %s", (times, anchors, initialDue) => {
  const parsed = parseSig(
    "Take 1 tablet " + times + " on Monday for 3 doses. " +
    "Take 2 tablets 45 minutes before breakfast and with dinner on Thursday for 2 doses.",
    { instructionConceptMap: {
      wardbell: { role: AdviceArgumentRole.Time, display: "Ward bell", code: "ward-noon", eventTiming: EventTiming.Noon },
      restbell: { role: AdviceArgumentRole.Time, display: "Rest bell", code: "ward-rest", eventTiming: EventTiming["Before Sleep"] }
    } }
  );
  const interval = { ...query, config: { eventClock: { ...query.config.eventClock, CD: "12:30", NOON: "12:00", HS: "22:00" } } };
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const dosage = JSON.parse(JSON.stringify(wire));
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0].quantity.value)).toEqual([1, 2, 2]);
    expect(rows.map(row => row.schedule?.recurrence)).toMatchObject([
      { anchors, count: 3, dayOfWeek: ["mon"] },
      { anchors: ["ACM"], offset: 45, dayOfWeek: ["thu"], sharedCount: { count: 2 } },
      { anchors: ["CV"], dayOfWeek: ["thu"], sharedCount: { count: 2 } }
    ]);
    const expected = [...initialDue, "2026-12-10T07:15:00+07:00", "2026-12-10T18:30:00+07:00"];
    if (anchors.length === 2) expected.push("2026-12-14T12:00:00+07:00");
    expect(nextDueDoses(dosage, interval)).toEqual(expected);
    expect(calculateTotalUnits({ dosage, ...interval, durationValue: 28, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 7, unit: "tab" });
  }
});

it("keeps the true local Time alternatives alongside an independently counted Schedule", () => {
  const parsed = parseSig(
    "Take 1 tablet 30 minutes before breakfast and with dinner on Monday for 3 doses. " +
    "Take 2 tablets 45 minutes before breakfast or with dinner on Thursday for 2 doses."
  );
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const dosage = JSON.parse(JSON.stringify(wire));
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0].quantity.value)).toEqual([1, 1, 2, 2]);
    expect(rows.map(row => row.schedule?.recurrence)).toMatchObject([
      { anchors: ["ACM"], offset: 30, dayOfWeek: ["mon"], sharedCount: { count: 3 } },
      { anchors: ["CV"], dayOfWeek: ["mon"], sharedCount: { count: 3 } },
      { anchors: ["ACM"], offset: 45, dayOfWeek: ["thu"], count: 2 },
      { anchors: ["CV"], dayOfWeek: ["thu"], count: 2 }
    ]);
    expect(rows[0].choice).toBeUndefined();
    expect(rows[1].choice).toBeUndefined();
    expect(rows[2].choice?.groupId).toBe(rows[3].choice?.groupId);
    expect(rows[2].choice!.branchId).not.toBe(rows[3].choice!.branchId);
    expect(() => nextDueDoses(dosage, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    for (const [row, hour] of [[rows[2], "07:15"], [rows[3], "18:30"]] as const) {
      const chosen = { ...query, alternativeChoices: { [row.choice!.groupId]: row.choice!.branchId } };
      expect(nextDueDoses(dosage, chosen)).toEqual([
        "2026-12-07T07:30:00+07:00", "2026-12-07T18:30:00+07:00",
        "2026-12-10T" + hour + ":00+07:00", "2026-12-14T07:30:00+07:00", "2026-12-17T" + hour + ":00+07:00"
      ]);
      expect(calculateTotalUnits({ dosage, ...chosen, durationValue: 28, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 7, unit: "tab" });
    }
  }
});
