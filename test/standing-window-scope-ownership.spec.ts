import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, getMedicationInstructionAction, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { orderedAt: from, from, timeZone: "UTC", limit: 60,
  durationValue: 7, durationUnit: FhirPeriodUnit.Day };
const rows = [
  { amount: 1, weekday: "Monday", omitted: "2027-01-04" },
  { amount: 2, weekday: "Tuesday", omitted: "2027-01-05" },
  { amount: 3, weekday: "Wednesday", omitted: "2027-01-06" },
  { amount: 4, weekday: "Friday", omitted: "2027-01-08" }
];

function persistence(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext),
    structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course))];
}

it.each([false, true])("does not move a separately authored clock restriction to the following amount (reversed=%s)", reversed => {
  const programmes = reversed ? rows.slice().reverse() : rows;
  const source = programmes.map(({ amount, weekday }) =>
    "Take " + amount + (amount === 1 ? " tablet" : " tablets") +
    " at 08:00 and 21:00. Do not take 20:00 to 22:00 on " + weekday).join(". ") + (reversed ? "" : ".");
  const parsed = parseSig(source, { locale: "en" });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const view of persistence(parsed)) {
    const all = importCanonicalCourse(view).stages[0].administrations;
    expect(new Set(all.map(a => a.amounts?.[0].quantity?.value)))
      .toEqual(new Set(programmes.map(p => p.amount)));
    const due = nextDueDosesDetailed(view, query);
    for (const { amount, omitted, weekday } of programmes) {
      const events = due.filter(a => a.administration.amounts?.[0].quantity?.value === amount &&
        new Date(a.time).toISOString() < "2027-01-11");
      expect(events).toHaveLength(13);
      expect(events.map(a => new Date(a.time).toISOString())).toContain(omitted + "T08:00:00.000Z");
      expect(events.map(a => new Date(a.time).toISOString())).not.toContain(omitted + "T21:00:00.000Z");
      const warningOrigins = new Map<number, string>();
      for (const row of all) if (row.amounts?.[0].quantity?.value === amount)
        for (const action of row.syntax?.instructionGraph?.actions ?? [])
          if (action.polarity === "negate") warningOrigins.set(action.span.start, action.sourceText);
      expect([...warningOrigins.values()]).toEqual([expect.stringContaining(weekday)]);
    }
  }
});

it("does not consume a standing dose as the physical object of a clocked bottle instruction", () => {
  const parsed = parseSig("Take 1 tablet at 8 am and 9 pm. Hold the medication bottle between 20:00 and 22:00 on Friday.");
  for (const view of persistence(parsed)) {
    const rows = importCanonicalCourse(view).stages[0].administrations;
    const doses = rows.filter(a => a.amounts?.length);
    expect(doses.length).toBeGreaterThan(0);
    expect(doses.every(dose => dose.amounts?.[0].quantity?.value === 1 && !dose.conditionTarget)).toBe(true);
    expect(nextDueDosesDetailed(view, query).map(a => new Date(a.time).toISOString())).toContain("2027-01-08T21:00:00.000Z");
    expect(calculateTotalUnits({ ...query, dosage: view })).toMatchObject({ totalUnits: 14, unit: "tab" });
  }
});

it.each([true, false])("keeps each selected weekday and omission on its original standing amount (fronted=%s)", fronted => {
  const source = rows.map(({ amount, weekday }) =>
    "Take " + amount + " tablets at 08:00 and 20:00 every day. " +
    (fronted ? "On " + weekday + "s omit the 20:00 dose" : "Do not take the evening tablet on " + weekday + "s"))
    .join(". ") + (fronted ? "." : "");
  const parsed = parseSig(source, { locale: "en" });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const view of persistence(parsed)) {
    const all = importCanonicalCourse(view).stages[0].administrations;
    expect(all.length).toBe(rows.length * 2);
    const due = nextDueDosesDetailed(view, query);
    for (const { amount, omitted, weekday } of rows) {
      const local = all.filter(row => row.amounts?.[0]?.quantity?.value === amount);
      expect(local.map(row => row.schedule?.recurrence?.clocks)).toEqual([["08:00:00"], ["20:00:00"]]);
      const actions = local[1].syntax?.instructionGraph?.actions ?? [];
      expect(actions.map(action => action.sourceText)).toEqual([
        fronted ? "On " + weekday + "s omit the 20:00 dose" : "Do not take the evening tablet on " + weekday + "s"
      ]);
      expect(local[0].syntax?.instructionGraph?.actions ?? []).toEqual([]);
      const times = due.filter(dose => dose.administration.amounts?.[0].quantity?.value === amount)
        .map(dose => new Date(dose.time).toISOString()).filter(time => time < "2027-01-11");
      expect(times).toHaveLength(13);
      expect(times).toContain(omitted + "T08:00:00.000Z");
      expect(times).not.toContain(omitted + "T20:00:00.000Z");
    }
    expect(calculateTotalUnits({ ...query, dosage: view })).toMatchObject({ totalUnits: 130, unit: "tab" });
  }
});

it("does not adopt an unmatched absolute-clock omission as a nearby evening clock", () => {
  const parsed = parseSig("Take 1 tablet at 08:00 and 20:00 every day. On Sundays omit the 21:00 dose.");
  for (const view of persistence(parsed)) {
    const due = nextDueDosesDetailed(view, query);
    expect(due.map(dose => new Date(dose.time).toISOString())).toContain("2027-01-10T20:00:00.000Z");
    expect(calculateTotalUnits({ ...query, dosage: view })).toMatchObject({ totalUnits: 14, unit: "tab" });
  }
});

it.each([true, false])("uses the registered medication target and not a physical action named the same way (%s)", withhold => {
  const hold = getMedicationInstructionAction("hold")!;
  const source = "Take 1 tablet at 08:00 and 20:00 every day. On Sundays suspendx the 20:00 dose.";
  const parsed = parseSig(source, { locale: "en", instructionActionMap: {
    suspendx: { ...hold, code: "clinic-suspend-x", display: "Suspendx",
      semanticClass: withhold ? "withhold-administration" : "retain",
      argumentParserConfig: { ...hold.argumentParserConfig, medicationConditionEffect: withhold ? "withhold" : undefined } }
  } });
  if (withhold) expect(parsed.meta.leftoverText).toBeFalsy();
  for (const view of persistence(parsed)) {
    const sunday = nextDueDosesDetailed(view, query).map(dose => new Date(dose.time).toISOString())
      .filter(time => time.startsWith("2027-01-10")).map(time => time.slice(11, 16));
    expect(sunday).toEqual(withhold ? ["08:00"] : ["08:00", "20:00"]);
    expect(calculateTotalUnits({ ...query, dosage: view })).toMatchObject({ totalUnits: withhold ? 13 : 14, unit: "tab" });
  }
});

it("keeps both selected clock positions and each independent warning on its own measured program", () => {
  const source = rows.map(({ amount, weekday }) =>
    "Take " + amount + " tablets at 08:00 and 20:00 daily for 7 days. Hold 08:00 and 20:00 on " + weekday)
    .join(". ") + ".";
  const parsed = parseSig(source, { locale: "en" });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const view of persistence(parsed)) {
    const all = importCanonicalCourse(view).stages[0].administrations;
    const due = nextDueDosesDetailed(view, query);
    for (const { amount, omitted, weekday } of rows) {
      const local = all.filter(row => row.amounts?.[0].quantity?.value === amount);
      const clocks: string[] = [], origins = new Map<number, string>();
      for (const row of local) {
        for (const clock of row.schedule?.recurrence?.clocks ?? []) clocks.push(clock);
        for (const action of row.syntax?.instructionGraph?.actions ?? []) origins.set(action.span.start, action.sourceText);
      }
      expect(clocks).toEqual(["08:00:00", "20:00:00"]);
      expect([...origins.values()]).toEqual(["Hold 08:00 and 20:00 on " + weekday]);
      const times = due.filter(dose => dose.administration.amounts?.[0].quantity?.value === amount)
        .map(dose => new Date(dose.time).toISOString());
      expect(times).toHaveLength(12);
      expect(times.filter(time => time.startsWith(omitted))).toEqual([]);
    }
    expect(calculateTotalUnits({ ...query, dosage: view })).toMatchObject({ totalUnits: 120, unit: "tab" });
  }
});

it.each(["Hold 08:00 or 20:00 on Monday", "Hold 08:00 and 21:00 on Monday"])(
  "does not replace an unchosen or unmatched clock with another position: %s", warning => {
    const parsed = parseSig("Take 1 tablet at 08:00 and 20:00 daily for 7 days. " + warning + ".");
    for (const view of persistence(parsed)) {
      const times = nextDueDosesDetailed(view, query).map(dose => new Date(dose.time).toISOString());
      expect(times).toContain("2027-01-04T20:00:00.000Z");
      expect(times).not.toContain("2027-01-04T21:00:00.000Z");
    }
  });

it("holds the whole original medication noun rather than only one nearby clock", () => {
  const sources = rows.map(({ amount, weekday }, index) =>
    `Take ${amount} ${amount === 1 ? "tablet" : "tablets"} at 08:0${index} and 20:0${index} daily for 7 days. Hold dose on ${weekday}.`);
  const parsed = parseSig(sources.join(" "), { locale: "en" });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const view of persistence(parsed)) {
    const actual = importCanonicalCourse(view).stages[0].administrations;
    expect(actual).toHaveLength(rows.length);
    const due = nextDueDosesDetailed(view, query);
    for (let i = 0; i < rows.length; i++) {
      const { amount, omitted, weekday } = rows[i], member = actual[i];
      expect(member.amounts?.[0].quantity?.value).toBe(amount);
      expect(member.schedule?.recurrence?.clocks).toEqual([`08:0${i}:00`, `20:0${i}:00`]);
      expect(member.syntax?.instructionGraph?.actions?.map(a => a.sourceText)).toEqual([`Hold dose on ${weekday}`]);
      const times = due.filter(d => d.administration.amounts?.[0]?.quantity?.value === amount).map(d => d.time);
      expect(times).toHaveLength(12);
      expect(times.some(time => time.startsWith(omitted))).toBe(false);
    }
    expect(calculateTotalUnits({ ...query, dosage: view })).toMatchObject({ totalUnits: 120, unit: "tab" });
  }
});

it("does not exclude the weekday of an independently authored physical bottle instruction", () => {
  const parsed = parseSig("Take 1 tablet at 08:00 and 20:00 daily for 7 days. Hold the medication bottle on Monday.");
  for (const view of persistence(parsed)) {
    expect(nextDueDosesDetailed(view, query).filter(d => d.time.startsWith("2027-01-04")).map(d => d.time.slice(11, 16)))
      .toEqual(["08:00", "20:00"]);
    expect(calculateTotalUnits({ ...query, dosage: view })).toMatchObject({ totalUnits: 14, unit: "tab" });
  }
});

it.each([
  ["08:00 and 20:00", "the morning and evening doses", [], 12],
  ["08:00, 14:00 and 20:00", "the 08:00 and 20:00 doses", ["14:00"], 19]
] as const)("keeps the complete %s program while omitting only the authored Monday positions", (standing, target, monday, total) => {
  const text = `Take 1 tablet at ${standing} daily for 7 days; omit ${target} on Mondays`;
  const parsed = parseSig(text, { locale: "en" });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const view of persistence(parsed)) {
    const members = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
    const due = nextDueDosesDetailed(view, query);
    expect(due.filter(event => event.time.startsWith("2027-01-04")).map(event => event.time.slice(11, 16))).toEqual(monday);
    expect(due.filter(event => event.time.startsWith("2027-01-05")).map(event => event.time.slice(11, 16)))
      .toEqual(monday.length ? ["08:00", "14:00", "20:00"] : ["08:00", "20:00"]);
    expect(calculateTotalUnits({ ...query, dosage: view })).toMatchObject({ totalUnits: total, unit: "tab" });
    const warning = text.slice(text.indexOf("omit"));
    expect(members.flatMap(member => member.syntax?.instructionGraph?.actions ?? [])
      .some(action => action.sourceText === warning)).toBe(true);
    if (monday.length) {
      const unaffected = members.find(member => (member.schedule?.recurrence?.clocks?.indexOf("14:00:00") ?? -1) >= 0);
      expect(unaffected?.excludedWeekdays ?? []).toEqual([]);
      expect(unaffected?.syntax?.instructionGraph?.actions?.some(action => action.sourceText === warning) ?? false).toBe(false);
    }
  }
});

it("keeps the Monday scope on two positions and the following Friday scope on a different position", () => {
  const source = "Take 1 tablet at 08:00, 14:00 and 20:00 daily for 7 days; " +
    "omit the 08:00 and 20:00 doses on Mondays; omit the 14:00 dose on Fridays";
  const parsed = parseSig(source, { locale: "en" });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const view of persistence(parsed)) {
    const members = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
    const due = nextDueDosesDetailed(view, query);
    expect(due.filter(event => event.time.startsWith("2027-01-04")).map(event => event.time.slice(11, 16))).toEqual(["14:00"]);
    expect(due.filter(event => event.time.startsWith("2027-01-08")).map(event => event.time.slice(11, 16))).toEqual(["08:00", "20:00"]);
    expect(calculateTotalUnits({ ...query, dosage: view })).toMatchObject({ totalUnits: 18, unit: "tab" });
    for (const member of members) {
      const friday = (member.schedule?.recurrence?.clocks?.indexOf("14:00:00") ?? -1) >= 0;
      expect(member.excludedWeekdays).toEqual([friday ? "fri" : "mon"]);
      const warnings = member.syntax?.instructionGraph?.actions?.filter(action =>
        action.predicate.semanticClass === "withhold-administration");
      expect(warnings?.map(action => action.sourceText)).toEqual([
        friday ? "omit the 14:00 dose on Fridays" : "omit the 08:00 and 20:00 doses on Mondays"
      ]);
    }
  }
});
