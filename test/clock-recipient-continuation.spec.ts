import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src/index";

const pair = "Instill 1 drop in the right eye at 08:00 and 1 drop in the left eye at 20:00";

it("keeps the individual clocks and weekday holds when a warning closes the course", () => {
  const parsed = parseSig(pair + " daily for 7 days. Skip the drops in the left eye on Mondays. " +
    "Skip the drops in the right eye on Fridays. May cause drowsiness.", { locale: "en" });
  const start = "2026-11-23T00:00:00Z";
  const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 20 };
  const fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
  for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
    const saved = JSON.stringify(input);
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members.map(m => [m.target?.text, m.amounts?.[0]?.quantity?.value,
      m.schedule?.recurrence?.clocks, m.excludedWeekdays])).toEqual([
      ["right eye", 1, ["08:00:00"], ["fri"]],
      ["left eye", 1, ["20:00:00"], ["mon"]]
    ]);
    const due = nextDueDoses(input, query);
    expect(due).toHaveLength(12);
    expect(due.filter(t => t.startsWith("2026-11-23"))).toEqual(["2026-11-23T08:00:00+00:00"]);
    expect(due.filter(t => t.startsWith("2026-11-27"))).toEqual(["2026-11-27T20:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 12, unit: "drop" });
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("May cause drowsiness");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("อาจทำให้ง่วงซึม");
    expect(JSON.stringify(input)).toBe(saved);
  }
});

it("keeps a further authored clock available to its own recipient", () => {
  const parsed = parseSig(pair + " and at 22:00 daily.", { locale: "en" });
  const members = parsed.meta.canonical.course!.stages.flatMap(stage => stage.administrations);
  expect(members.map(m => [m.target?.text, m.schedule?.recurrence?.clocks])).toEqual([
    ["right eye", ["08:00:00"]],
    ["left eye", ["20:00:00", "22:00:00"]]
  ]);
});

it("keeps an unresolved weekday choice with the first eye and applies the second eye’s definite hold", () => {
  const hold = "Skip the drops in the left eye on Mondays or Wednesdays, then skip the drops in the right eye on Fridays";
  const source = pair + " daily for 7 days. " + hold + ".";
  const parsed = parseSig(source, { locale: "en" });
  const start = "2026-11-23T00:00:00Z";
  const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 20 };
  const expected: string[] = [];
  for (let day = 23; day <= 29; day++) {
    if (day !== 27) expected.push(`2026-11-${day}T08:00:00+00:00`);
    expected.push(`2026-11-${day}T20:00:00+00:00`);
  }
  for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members.map(m => [m.target?.text, m.excludedWeekdays ?? []])).toEqual([
      ["right eye", ["fri"]], ["left eye", []]
    ]);
    const actions = members[1].syntax!.instructionGraph!.actions;
    expect(actions.map(action => source.slice(action.span.start, action.span.end))).toEqual([
      "Skip the drops in the left eye on Mondays or Wednesdays", "skip the drops in the right eye on Fridays"
    ]);
    expect(members[1].patientInstruction).toBe(hold);
    expect(nextDueDoses(input, query)).toEqual(expected);
  }
}, 30000);

it.each([
  { eye: "right", next: "Fridays", right: ["mon", "fri"], left: [] },
  { eye: "left", next: "Mondays", right: [], left: ["mon"] }
])("retains both holds on the $eye eye and counts each excluded dose once", ({ eye, next, right, left }) => {
  const first = `Skip the drops in the ${eye} eye on Mondays`;
  const second = `skip the drops in the ${eye} eye on ${next}`;
  const warning = "May cause drowsiness";
  const source = `${pair} daily for 7 days. ${first}, then ${second}. ${warning}.`;
  const parsed = parseSig(source, { locale: "en" });
  const start = "2026-11-23T00:00:00Z";
  const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 20 };
  const expected: string[] = [];
  for (let day = 23; day <= 29; day++) {
    if (!right.length || day !== 23 && day !== 27) expected.push(`2026-11-${day}T08:00:00+00:00`);
    if (!left.length || day !== 23) expected.push(`2026-11-${day}T20:00:00+00:00`);
  }
  for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members.map(m => [m.target?.text, m.excludedWeekdays ?? []])).toEqual([
      ["right eye", right], ["left eye", left]
    ]);
    const actions = members.flatMap(m => m.syntax?.instructionGraph?.actions ?? []);
    expect(actions.map(action => source.slice(action.span.start, action.span.end))).toEqual([first, second, warning]);
    expect(nextDueDoses(input, query)).toEqual(expected);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: expected.length, unit: "drop" });
  }
}, 30000);

const singleDay = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z",
  timeZone: "UTC", durationValue: 1, durationUnit: FhirPeriodUnit.Day } as const;

function recipientViews(source: string, locale: "en" | "th") {
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  const r5 = structuredClone(parsed.fhir), r6 = structuredClone(parsed.fhirNext);
  return [parsed.meta.canonical.course!, r5, r6, toFhirR5Dosages(r6)];
}

function expectTimedEyeRecipients(source: string, locale: "en" | "th", left: number) {
  for (const dosage of recipientViews(source, locale)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => [row.target?.text, row.amounts?.[0]?.quantity?.value, row.schedule?.recurrence?.clocks, row.choice])).toEqual([
      ["right eye", 1, ["08:00:00"], undefined],
      ["left eye", left, ["20:00:00", "22:00:00"], undefined]
    ]);
    expect(nextDueDosesDetailed(dosage, { ...singleDay, limit: 3 }).map(due =>
      [due.time, due.administration.target?.text, due.administration.amounts?.[0]?.quantity?.value])).toEqual([
      ["2027-01-04T08:00:00+00:00", "right eye", 1],
      ["2027-01-04T20:00:00+00:00", "left eye", left],
      ["2027-01-04T22:00:00+00:00", "left eye", left]
    ]);
    expect(calculateTotalUnits({ ...singleDay, dosage })).toMatchObject({ totalUnits: 1 + left * 2, unit: "drop" });
  }
}

it.each([
  ["en", pair.replace("and 1 drop", "and 2 drops") + " and at 22:00 daily.", 2],
  ["th", "หยอดตาขวา 1 หยด เวลา 08:00 และตาซ้าย 1 หยด เวลา 20:00 และเวลา 22:00 ทุกวัน", 1]
] as const)("keeps both independently measured eye doses through a final Clock in %s", (locale, source, left) => {
  expectTimedEyeRecipients(source, locale, left);
});

it("keeps authored Thai daily cadence before a further Clock on the second recipient", () => {
  expectTimedEyeRecipients("หยอดตาขวา 1 หยด เวลา 08:00 และตาซ้าย 1 หยด เวลา 20:00 ทุกวัน และเวลา 22:00", "th", 1);
});

it("extends only the second recipient of an authored Clock OR", () => {
  const source = pair.replace("and 1 drop", "or 1 drop") + " and at 22:00 daily.";
  for (const dosage of recipientViews(source, "en")) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => [row.target?.text, row.amounts?.[0]?.quantity?.value, row.schedule?.recurrence?.clocks])).toEqual([
      ["right eye", 1, ["08:00:00"]], ["left eye", 1, ["20:00:00", "22:00:00"]]
    ]);
    expect(rows[0].choice?.groupId).toBe(rows[1].choice?.groupId);
    expect(rows[0].choice?.branchId).not.toBe(rows[1].choice?.branchId);
    expect(() => calculateTotalUnits({ ...singleDay, dosage })).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    for (const [i, row] of rows.entries()) {
      const alternativeChoices = { [row.choice!.groupId]: row.choice!.branchId };
      expect(nextDueDoses(dosage, { ...singleDay, alternativeChoices, limit: i + 1 }))
        .toEqual((i ? ["20:00:00", "22:00:00"] : ["08:00:00"]).map(t => "2027-01-04T" + t + "+00:00"));
      expect(calculateTotalUnits({ ...singleDay, dosage, alternativeChoices }))
        .toMatchObject({ totalUnits: i + 1, unit: "drop" });
    }
  }
});
