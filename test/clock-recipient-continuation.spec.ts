import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src/index";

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
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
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
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
      .toMatchObject({ totalUnits: expected.length, unit: "drop" });
  }
}, 30000);
