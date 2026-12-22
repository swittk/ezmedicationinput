import { expect, it } from "vitest";
import { calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", durationValue: 7,
  durationUnit: FhirPeriodUnit.Day, eventClock: { HS: "22:00" }, limit: 40 };
const instruction = "Take 1 tablet BID ";
const hold = " for 7 days; hold the bedtime dose on Monday and Wednesday";
const sameTimes = "; then take 2 tablets at the same times for 7 days";

function views(source: string) {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  [instruction + "at 08:00 and at bedtime" + hold, 0],
  [instruction + "at bedtime and at 08:00" + hold, 1],
  [instruction + "at 08:00 in the morning and at bedtime" + hold, 0],
  ["รับประทาน 1 เม็ด วันละ 2 ครั้ง เวลา 08:00 และ ก่อนนอน เป็นเวลา 7 วัน งดยามื้อก่อนนอนวันจันทร์และวันพุธ", 0]
] as const)("applies a selective omission only to the named position in %s", (source, morning) => {
  for (const input of views(source)) {
    const before = JSON.stringify(input), members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(2);
    expect(members[morning].schedule?.recurrence).toMatchObject({ clocks: ["08:00:00"], frequency: 1 });
    expect(members[morning].excludedWeekdays).toBeUndefined();
    const bedtime = members[1 - morning];
    expect(bedtime.schedule?.recurrence).toMatchObject({ anchors: ["HS"], frequency: 1 });
    expect(bedtime.excludedWeekdays).toEqual(["mon", "wed"]);
    const due = nextDueDoses(input, query);
    expect(due.filter(time => time.includes("T08:00:00"))).toHaveLength(7);
    expect(due.filter(time => time.includes("T22:00:00")).map(time => time.slice(0, 10)))
      .toEqual(["2027-01-05", "2027-01-07", "2027-01-08", "2027-01-09", "2027-01-10"]);
    expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(12);
    for (const locale of ["en", "th"])
      expect(formatSig(input, "long", { locale, realizationMode: "normalized" }))
        .not.toMatch(/Schedule sharing its limits|ตารางให้ยาที่ใช้ข้อจำกัดร่วมกัน/u);
    expect(JSON.stringify(input)).toBe(before);
  }
});

it("merges eligible coincident positions of one dose even at the detail limit", () => {
  for (const input of views(instruction + "at bedtime and at 22:00" + hold)) {
    const same = nextDueDosesDetailed(input, query);
    expect(same).toHaveLength(7);
    expect(same[0].origins).toEqual([{ kind: "clock", clock: "22:00:00" }]);
    const next = nextDueDosesDetailed(input, { ...query, from: "2027-01-05T00:00:00Z", limit: 1 });
    expect(next[0].origins).toEqual([{ kind: "anchor", code: "HS" }, { kind: "clock", clock: "22:00:00" }]);
    expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(7);
    const distinct = { ...query, eventClock: { HS: "21:30" } };
    expect(nextDueDoses(input, distinct)).toHaveLength(12);
    expect(calculateTotalUnits({ ...distinct, dosage: input }).totalUnits).toBe(12);
  }
});

it.each(["at 08:00 and at bedtime", "at bedtime and at 08:00"])(
  "carries both selected times, without the preceding exemption, into the explicit reference after %s", time => {
    for (const input of views(instruction + time + hold + sameTimes)) {
      const course = importCanonicalCourse(input), second = course.stages[1].administrations;
      expect(second).toHaveLength(1);
      expect(second[0].schedule?.recurrence).toMatchObject({ frequency: 2, anchors: ["HS"], clocks: ["08:00:00"] });
      expect(second[0].excludedWeekdays).toBeUndefined();
      const opts = { ...query, durationValue: 14 };
      const due = nextDueDoses(input, opts);
      expect(due).toHaveLength(26);
      expect(due.slice(12, 14)).toEqual(["2027-01-11T08:00:00+00:00", "2027-01-11T22:00:00+00:00"]);
      expect(calculateTotalUnits({ ...opts, dosage: input }).totalUnits).toBe(40);
    }
  });

it("applies the selected morning condition before merging positions", () => {
  const source = instruction + "at 08:00 and at bedtime for 7 days; hold the morning dose if dizzy";
  for (const input of views(source)) for (const allowed of [false, true]) {
    const opts = { ...query, evaluateCondition: () => allowed };
    const due = nextDueDoses(input, opts);
    expect(due.filter(t => t.includes("T08:00:00"))).toHaveLength(allowed ? 7 : 0);
    expect(due.filter(t => t.includes("T22:00:00"))).toHaveLength(7);
    expect(calculateTotalUnits({ ...opts, dosage: input }).totalUnits).toBe(allowed ? 14 : 7);
  }
});

it.each([
  ["Take 3 tablets BID at bedtime and at 08:00 for 7 days; hold the bedtime dose on Tuesday and Friday", ["tue", "fri"]],
  ["รับประทาน 3 เม็ด วันละ 2 ครั้ง เวลา 08:00 และ ก่อนนอน เป็นเวลา 7 วัน งดยามื้อก่อนนอนวันจันทร์และวันพุธ", ["mon", "wed"]]
] as const)("keeps the original weekday warning only on its selected position: %s", (text, days) => {
  const parsed = parseSig(text);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const wire = structuredClone(input);
    const rows = importCanonicalCourse(wire).stages[0].administrations;
    expect(rows).toHaveLength(2);
    const bedtime = rows.find(row => row.schedule?.recurrence?.anchors?.[0] === "HS")!;
    const clock = rows.find(row => row.schedule?.recurrence?.clocks?.[0] === "08:00:00")!;
    expect(bedtime.amounts?.[0].quantity?.value).toBe(3);
    expect(clock.amounts?.[0].quantity?.value).toBe(3);
    expect(bedtime.excludedWeekdays).toEqual(days);
    expect(bedtime.syntax?.instructionGraph?.actions).toHaveLength(1);
    expect(clock.excludedWeekdays).toBeUndefined();
    expect(clock.conditionTarget).toBeUndefined();
    expect(clock.syntax?.instructionGraph?.actions ?? []).toHaveLength(0);
    expect(nextDueDoses(wire, query)).toHaveLength(12);
    expect(calculateTotalUnits({ ...query, dosage: wire }).totalUnits).toBe(36);
  }
});

it.each(["at 08:00 and at bedtime", "at bedtime and at 08:00"])(
  "a later measured Action inherits two Times but neither the earlier Hold nor its Course: %s", times => {
    const p = parseSig(instruction + times + hold + "; then take 3 tablets at the same times for 2 days");
    expect(p.meta.leftoverText).toBeFalsy();
    for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
      const wire = structuredClone(input), stages = importCanonicalCourse(wire).stages;
      expect(stages).toHaveLength(2);
      const [a, b] = stages.map(stage => stage.administrations);
      expect(a.map(x => x.syntax?.instructionGraph?.actions?.length ?? 0).sort()).toEqual([0, 1]);
      expect(b).toHaveLength(1);
      expect(b[0].amounts?.[0].quantity).toMatchObject({ value: 3, unit: "tab" });
      expect(b[0].conditionTarget).toBeUndefined();
      expect(b[0].excludedWeekdays).toBeUndefined();
      expect(b[0].syntax?.instructionGraph?.actions ?? []).toHaveLength(0);
      const opts = { ...query, durationValue: 14 };
      expect(nextDueDoses(wire, opts)).toHaveLength(16);
      expect(calculateTotalUnits({ ...opts, dosage: wire }).totalUnits).toBe(24);
    }
  });

it.each(["at 08:00 and at bedtime", "at bedtime and at 08:00"])(
  "evaluates the selected morning warning without borrowing the other position: %s", time => {
    const text = "Take 3 tablets BID " + time + " for 7 days; hold the morning dose if pulse < 60";
    const p = parseSig(text);
    expect(p.meta.leftoverText).toBeFalsy();
    for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
      const wire = structuredClone(input), rows = importCanonicalCourse(wire).stages[0].administrations;
      expect(rows).toHaveLength(2);
      const clock = rows.find(r => r.schedule?.recurrence?.clocks?.[0] === "08:00:00")!;
      const bedtime = rows.find(r => r.schedule?.recurrence?.anchors?.[0] === "HS")!;
      expect(clock.predicate?.kind).toBe("not");
      expect(clock.syntax?.instructionGraph?.actions).toHaveLength(1);
      expect(bedtime.predicate).toBeUndefined();
      expect(bedtime.syntax?.instructionGraph?.actions ?? []).toHaveLength(0);
      for (const pulse of [59, 60]) {
        const opts = { ...query, evaluateCondition: (predicate: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(predicate, { pulse }) };
        const due = nextDueDoses(wire, opts);
        expect(due.filter(t => t.includes("T22:00:00"))).toHaveLength(7);
        expect(due.filter(t => t.includes("T08:00:00"))).toHaveLength(pulse < 60 ? 0 : 7);
        expect(calculateTotalUnits({ ...opts, dosage: wire }).totalUnits).toBe(due.length * 3);
      }
    }
  });
