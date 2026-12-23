import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const start = "2026-12-05T00:00:00+07:00";
const query = { orderedAt: start, from: start, timeZone: "Asia/Bangkok", limit: 12,
  config: { eventClock: { CM: "08:00", CV: "18:30" } } };

function check(source: string, due: string[], exclusions: string[][], thai = false) {
  const parsed = thai ? parseSig(source, { locale: "th" }) : parseSig(source);
  const saved = JSON.stringify(parsed);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const view of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const copy = JSON.stringify(view);
    const course = importCanonicalCourse(view);
    expect(course.stages).toHaveLength(1);
    expect(course.stages[0].administrations.map(m => [...(m.excludedDates ?? []), ...(m.excludedWeekdays ?? [])]))
      .toEqual(exclusions);
    expect(nextDueDoses(view, query)).toEqual(due.map(point => "2026-12-" + point + ":00+07:00"));
    expect(calculateTotalUnits({ dosage: view, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 2, unit: "tab" });
    expect(JSON.stringify(view)).toBe(copy);
  }
  expect(JSON.stringify(parsed)).toBe(saved);
}

it("allows a second clock to own a different excluded weekday", () => {
  check("Take 1 tablet at 08:00 except Saturday and at 20:00 except Sunday for 2 days",
    ["05T20:00", "06T08:00"], [["sat"], ["sun"]]);
});

it("keeps each Thai clock with its own weekday exception", () => {
  check("กินยา 1 เม็ด เวลา 08:00 ยกเว้นวันเสาร์ และเวลา 20:00 ยกเว้นวันอาทิตย์ เป็นเวลา 2 วัน",
    ["05T20:00", "06T08:00"], [["sat"], ["sun"]], true);
});

it("preserves both Thai meals even when their exclusions are equal", () => {
  check("กินยา 1 เม็ด ก่อนอาหารเช้ายกเว้นวันเสาร์ และพร้อมอาหารเย็นยกเว้นวันเสาร์ เป็นเวลา 2 วัน",
    ["06T08:00", "06T18:30"], [["sat"], ["sat"]], true);
});

it("retains different dates for two meals and the offset from breakfast", () => {
  check("Take 1 tablet 30 minutes before breakfast except 2026-12-05 and with dinner except 2026-12-06 for 2 days",
    ["05T18:30", "06T07:30"], [["2026-12-05"], ["2026-12-06"]]);
});

it("preserves a dated exclusion before a weekday exemption", () => {
  check("Take 1 tablet 30 minutes before breakfast except 2026-12-05 and with dinner except Sunday for 2 days",
    ["05T18:30", "06T07:30"], [["2026-12-05"], ["sun"]]);
});

it("keeps a named breakfast day with the opposite restriction at dinner", () => {
  check("Take 1 tablet before breakfast on Saturday and with dinner except Saturday for 2 days",
    ["05T08:00", "06T18:30"], [[], ["sat"]]);
});

it("accepts a list of dates as one calendar when there is only one clock", () => {
  check("Take 1 tablet at 08:00 except 2026-12-05 and 2026-12-06 for 7 days",
    ["07T08:00", "08T08:00", "09T08:00", "10T08:00", "11T08:00"], [["2026-12-05", "2026-12-06"]]);
});

it("keeps the last weekday on its own measured dose when an exception follows", () => {
  const parsed = parseSig("Take 1 tablet at 08:00 on Monday or at 09:00 on Tuesday and take 2 tablets at 18:30 on Thursday except Sunday.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  const dosage = JSON.parse(JSON.stringify(parsed.fhirNext));
  const rows = importCanonicalCourse(dosage).stages[0].administrations;
  for (const [i, first] of ["07T08:00", "08T09:00"].entries()) {
    const choice = rows[i].choice!;
    const options = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
    expect(nextDueDoses(dosage, options).slice(0, 2)).toEqual(
      [first, "10T18:30"].map(point => "2026-12-" + point + ":00+07:00"));
    expect(calculateTotalUnits({ dosage, ...options, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 3, unit: "tab" });
  }
});

it("reparses each member's normalized calendar, time, and dose without adding a phase", () => {
  const carriers = (source: string) => {
    const p = parseSig(source);
    const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
    return [p.meta.canonical.course!, clone(toFhirR5Dosages(p.fhir, p.course)),
      clone(p.fhirNext), clone(toFhirR5Dosages(clone(p.fhirNext)))];
  };
  const deadline = { ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  const cases: [string, string[]][] = [
    ["Take 1 tablet 30 minutes before breakfast except 2026-12-05 and with dinner except Sunday for 2 days",
      ["05T18:30", "06T07:30"]],
    ["Take 1 tablet at 08:00 except 2026-12-05 and 2026-12-06 for 7 days",
      ["07T08:00", "08T08:00", "09T08:00", "10T08:00", "11T08:00"]]
  ];
  for (const [source, times] of cases) {
    const labels = new Set<string>();
    for (const view of carriers(source)) for (const locale of ["en", "th"] as const)
      labels.add(formatSig(view, "long", { locale, realizationMode: "normalized" }));
    for (const label of labels) for (const fresh of carriers(label)) {
      expect(nextDueDosesDetailed(fresh, query).map(d => [d.time, d.administration.amounts?.[0]?.quantity?.value]))
        .toEqual(times.map(time => ["2026-12-" + time + ":00+07:00", 1]));
      expect(calculateTotalUnits({ ...deadline, dosage: fresh })).toMatchObject({ totalUnits: times.length, unit: "tab" });
    }
  }
});

it.each([
  ["morning", "Tuesday", "MORN", ["05T22:00", "07T08:00", "07T22:00"]],
  ["bedtime", "Thursday", "HS", ["05T08:00", "05T22:00", "07T08:00"]]
] as const)("keeps the original %s restriction on its one measured position across both normalized labels", (slot, day, anchor, due) => {
  const source = "Take 2 capsules in the morning and at bedtime on Tuesdays and Thursdays, hold the " + slot + " dose on " + day + ".";
  const p = parseSig(source), start = "2027-01-04T00:00:00Z";
  const q = { orderedAt: start, from: start, timeZone: "UTC", eventClock: { MORN: "08:00", HS: "22:00" }, limit: 3 };
  const carriers = (result: typeof p) => [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhirNext)];
  for (const sourceWire of carriers(p)) {
    const wire = JSON.parse(JSON.stringify(sourceWire));
    const rows = importCanonicalCourse(wire).stages.flatMap(s => s.administrations);
    for (const row of rows) {
      const holds = row.syntax?.instructionGraph?.actions.filter(action => action.predicate.lemma === "hold") ?? [];
      expect(holds.length).toBe(row.schedule?.recurrence?.anchors?.includes(anchor) ? 1 : 0);
    }
    for (const locale of ["en", "th"] as const) {
      const label = formatSig(wire, "long", { locale, realizationMode: "normalized" });
      const cold = parseSig(label, { locale });
      expect(cold.meta.leftoverText).toBeFalsy();
      for (const raw of carriers(cold)) {
        const v = JSON.parse(JSON.stringify(raw));
        expect(nextDueDoses(v, q)).toEqual(due.map(slot => "2027-01-" + slot + ":00+00:00"));
        expect(calculateTotalUnits({ ...q, dosage: v, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 6, unit: "cap" });
      }
    }
  }
});
