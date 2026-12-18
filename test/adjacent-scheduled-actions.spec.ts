import { expect, it } from "vitest";
import { calculateTotalUnits, EventTiming, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

function administrations(source: string) {
  const p = parseSig(source, { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)].map(view =>
    importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages.flatMap(s => s.administrations));
}

it("keeps an immediately preceding scalp cadence and PRN outside the measured oral calendar", () => {
  for (const [first, ...oral] of administrations("Rub into the scalp twice daily as needed Take 1 tablet at bedtime " +
      "and at noon and in the morning and in the evening on Tuesdays and Thursdays hold the bedtime dose on Tuesday.")) {
    expect(first.target?.text).toBe("scalp");
    expect(first.asNeeded).toBe(true);
    expect(first.amounts?.length ?? 0).toBe(0);
    expect(first.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(first.schedule?.recurrence?.dayOfWeek).toBeUndefined();
    expect(oral.flatMap(r => r.schedule?.recurrence?.anchors ?? []).sort()).toEqual(["EVE", "HS", "MORN", "NOON"]);
    for (const r of oral) {
      expect(r.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(r.asNeeded).toBeFalsy();
      const t = r.schedule?.recurrence;
      expect(t?.frequency).not.toBe(2);
      const held = t?.anchors?.includes(EventTiming["Before Sleep"]);
      expect(t?.dayOfWeek).toEqual(held ? ["thu"] : ["tue", "thu"]);
      expect(r.excludedWeekdays ?? []).toEqual(held ? ["tue"] : []);
    }
  }
});

it("retains the preparation and its own administration before a separately measured liquid", () => {
  for (const [first, ...oral] of administrations("Pour 1 mL into the palm; apply to the arm twice daily, " +
      "Take 5 mL at bedtime and at noon and in the morning on Tuesdays and Thursdays. Hold the morning dose on Tuesday.")) {
    expect(first.target?.text).toBe("arm");
    expect(first.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "mL" });
    expect(first.schedule?.recurrence?.frequency).toBe(2);
    expect(first.syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toEqual(["pour", "apply"]);
    expect(oral.flatMap(r => r.schedule?.recurrence?.anchors ?? []).sort()).toEqual(["HS", "MORN", "NOON"]);
    for (const r of oral) {
      expect(r.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
      expect(r.target).toBeUndefined();
      const t = r.schedule?.recurrence;
      expect(t?.dayOfWeek).toEqual(t?.anchors?.includes(EventTiming.Morning) ? ["thu"] : ["tue", "thu"]);
    }
  }
});

it.each(["and", "or"])("keeps each day paired with its own clock across %s on one stated dose", word => {
  const source = "Take 1 tablet every Monday at 08:00 " + word + " Thursday at 19:00 " + word + " Saturday at 20:00";
  for (const rows of administrations(source)) {
    expect(rows.map(m => [m.schedule?.recurrence?.dayOfWeek, m.schedule?.recurrence?.clocks])).toEqual([
      [["mon"], ["08:00:00"]], [["thu"], ["19:00:00"]], [["sat"], ["20:00:00"]]
    ]);
    for (const row of rows) expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    if (word === "or") {
      expect(rows[0].choice?.groupId).toBeTruthy();
      expect(new Set(rows.map(m => m.choice?.groupId)).size).toBe(1);
      expect(new Set(rows.map(m => m.choice?.branchId)).size).toBe(3);
    } else for (const row of rows) expect(row.choice).toBeUndefined();
  }
});

it("keeps unpunctuated applications on their own sites and sides of the event", () => {
  const source = "Apply to the arm after use apply to the scalp before use apply to the face after use";
  for (const rows of administrations(source)) {
    expect(rows.map(m => [m.target?.text, m.schedule?.recurrence?.activityTiming?.map(a => [a.relation, a.activity.text])]))
      .toEqual([["arm", [["after", "use"]]], ["scalp", [["before", "use"]]], ["face", [["after", "use"]]]]);
  }
});

it.each(["and", "or"] as const)("keeps both bare named times with their own weekday across %s", link => {
  for (const rows of administrations("Take 1 tablet Monday morning " + link + " Thursday evening")) {
    expect(rows.map(row => [row.schedule?.recurrence?.dayOfWeek, row.schedule?.recurrence?.anchors]))
      .toEqual([[["mon"], [EventTiming.Morning]], [["thu"], [EventTiming.Evening]]]);
    for (const row of rows) expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    if (link === "or") {
      expect(rows[0].choice?.groupId).toBeTruthy();
      expect(rows[1].choice?.groupId).toBe(rows[0].choice?.groupId);
      expect(rows[1].choice?.branchId).not.toBe(rows[0].choice?.branchId);
    } else for (const row of rows) expect(row.choice).toBeUndefined();
  }
});

it.each([
  ["at bedtime and at noon", ["NOON", "HS"], ["12:00", "22:00"]],
  ["at bedtime and at noon and in the morning", ["MORN", "NOON", "HS"], ["08:00", "12:00", "22:00"]],
  ["at bedtime and at noon and in the morning and in the evening", ["MORN", "NOON", "EVE", "HS"],
    ["08:00", "12:00", "18:00", "22:00"]]
] as const)("keeps the selected calendar on all times of the same measured dose: %s", (times, anchors, clocks) => {
  const p = parseSig("Take 1 tablet " + times + " on Tuesdays and Thursdays");
  expect(p.meta.leftoverText).toBeFalsy();
  const start = "2027-01-04T00:00:00Z";
  const query = { from: start, orderedAt: start, timeZone: "UTC", limit: clocks.length * 2,
    eventClock: { MORN: "08:00", NOON: "12:00", EVE: "18:00", HS: "22:00" },
    durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  const expected: string[] = [];
  for (const day of ["05", "07"]) for (const clock of clocks)
    expected.push("2027-01-" + day + "T" + clock + ":00+00:00");
  for (const wire of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    const input = JSON.parse(JSON.stringify(wire)) as typeof wire;
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].schedule?.recurrence).toMatchObject({ anchors, dayOfWeek: ["tue", "thu"] });
    expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(nextDueDoses(input, query)).toEqual(expected);
    expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({ totalUnits: expected.length });
  }
});

it.each([
  ["at night and in the morning", ["08:00", "23:00"]],
  ["at 08:00 and 20:00", ["08:00", "20:00"]]
] as const)("selects the monthly date once and both times on that date: %s", (times, clocks) => {
  const start = "2027-01-04T00:00:00Z";
  const p = parseSig("Take 1 tablet " + times + " on the first Monday of every month");
  expect(p.meta.leftoverText).toBeFalsy();
  const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 6,
    eventClock: { MORN: "08:00", NIGHT: "23:00" }, durationValue: 63, durationUnit: FhirPeriodUnit.Day };
  const expected: string[] = [];
  for (const date of ["2027-01-04", "2027-02-01", "2027-03-01"])
    for (const clock of clocks) expected.push(date + "T" + clock + ":00+00:00");
  for (const wire of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    const input = JSON.parse(JSON.stringify(wire)) as typeof wire;
    expect(nextDueDoses(input, query)).toEqual(expected);
    expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({ totalUnits: 6, unit: "tab" });
  }
});

it("holds only the named position on its selected weekday", () => {
  const p = parseSig("Take 1 tablet at bedtime and at noon on Tuesdays and Thursdays. Hold the bedtime dose on Tuesday");
  expect(p.meta.leftoverText).toBeFalsy();
  const start = "2027-01-04T00:00:00Z";
  const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 3,
    eventClock: { NOON: "12:00", HS: "22:00" }, durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  for (const wire of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    const input = JSON.parse(JSON.stringify(wire)) as typeof wire;
    const rows = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
    const held = rows.find(row => row.schedule?.recurrence?.anchors?.includes(EventTiming["Before Sleep"]));
    expect(held?.excludedWeekdays).toEqual(["tue"]);
    expect(held?.schedule?.recurrence?.dayOfWeek).toEqual(["thu"]);
    expect(nextDueDoses(input, query)).toEqual([
      "2027-01-05T12:00:00+00:00", "2027-01-07T12:00:00+00:00", "2027-01-07T22:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({ totalUnits: 3, unit: "tab" });
  }
});

it.each([
  ["at bedtime and at noon and in the morning", "morning", ["12:00", "22:00"], ["08:00", "12:00", "22:00"]],
  ["in the morning and in the evening and at bedtime", "evening", ["08:00", "22:00"], ["08:00", "18:00", "22:00"]],
  ["at bedtime and in the morning and at noon and in the evening", "bedtime", ["08:00", "12:00", "18:00"],
    ["08:00", "12:00", "18:00", "22:00"]]
])("keeps the weekday exclusion on its original selected Event: %s",
  (schedule, target, tuesday, thursday) => {
    const parsed = parseSig("Take 5 mL " + schedule +
      " on Tuesdays and Thursdays. Hold the " + target + " dose on Tuesday.");
    expect(parsed.meta.leftoverText).toBeFalsy();
    const from = "2027-01-04T00:00:00Z";
    const expected = [
      ...tuesday.map(time => "2027-01-05T" + time + ":00+00:00"),
      ...thursday.map(time => "2027-01-07T" + time + ":00+00:00")
    ];
    const query = { from, orderedAt: from, timeZone: "UTC", limit: expected.length,
      eventClock: { MORN: "08:00", NOON: "12:00", EVE: "18:00", HS: "22:00" },
      durationValue: 7, durationUnit: FhirPeriodUnit.Day };
    for (const wire of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
      const input = JSON.parse(JSON.stringify(wire)) as typeof wire;
      expect(nextDueDoses(input, query)).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({ totalUnits: expected.length * 5, unit: "mL" });
    }
  });

it.each([
  ["08:00, 13:00 and 21:00", "08:00", ["08:00", "13:00", "21:00"]],
  ["08:00, 13:00 and 21:00", "13:00", ["08:00", "13:00", "21:00"]],
  ["08:00, 13:00 and 21:00", "21:00", ["08:00", "13:00", "21:00"]],
  ["07:30, 11:45, 16:10 and 20:30", "16:10", ["07:30", "11:45", "16:10", "20:30"]]
])("excludes %s only at the selected clock and weekday", (authored, target, clocks) => {
  const parsed = parseSig("Take 5 mL at " + authored +
    " on Tuesdays and Thursdays. Hold the " + target + " dose on Tuesday.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  const from = "2027-01-04T00:00:00Z", tuesday = "2027-01-05T", thursday = "2027-01-07T";
  const expected = [
    ...clocks.filter(clock => clock !== target).map(clock => tuesday + clock + ":00+00:00"),
    ...clocks.map(clock => thursday + clock + ":00+00:00")
  ];
  const query = { from, orderedAt: from, timeZone: "UTC", limit: expected.length,
    durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  for (const view of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const wire = JSON.parse(JSON.stringify(view)) as typeof view;
    const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    const held = rows.find(row => row.excludedWeekdays?.length);
    expect(held?.schedule?.recurrence?.clocks).toEqual([target + ":00"]);
    expect(held?.excludedWeekdays).toEqual(["tue"]);
    expect(nextDueDoses(wire, query)).toEqual(expected);
    expect(calculateTotalUnits({ dosage: wire, ...query })).toMatchObject({ unit: "mL", totalUnits: expected.length * 5 });
  }
});
