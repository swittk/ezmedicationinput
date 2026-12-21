import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

function roundTrips(input: string) {
  const sig = parseSig(input);
  expect(sig.meta.leftoverText).toBeFalsy();
  return [sig.meta.canonical.course!, sig.fhir, sig.fhirNext, toFhirR5Dosages(sig.fhir, sig.course)]
    .map(value => JSON.parse(JSON.stringify(value)));
}

it.each([
  ["Dissolve 1 tablet in water, then drink on Monday, Wednesday, and Friday evenings.",
    ["mon", "wed", "fri"], ["04", "06", "08"]],
  ["ละลายยา 1 เม็ดในน้ำ แล้วดื่ม on Monday and Thursday evenings.",
    ["mon", "thu"], ["04", "07"]]
] as const)("keeps all selected weekdays on the same prepared consumer: %s", (input, weekdays, dates) => {
  for (const view of roundTrips(input)) {
    const rows = importCanonicalCourse(view).stages[0].administrations;
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(row.schedule?.recurrence).toMatchObject({ anchors: ["EVE"], dayOfWeek: weekdays });
    const graph = row.syntax?.instructionGraph;
    expect(graph?.primaryOwnership).toMatchObject({ dose: { actionIndex: 0 }, administrationActionIndex: 1 });
    expect(graph?.actions.map(a => a.predicate.lemma)).toEqual(["dissolve", "drink"]);
    const time = graph?.actions[1].args.filter(a => a.role === "time");
    expect(time).toHaveLength(1);
    expect(input.slice(time![0].span!.start, time![0].span!.end)).toBe(time![0].text);
    const from = "2027-01-04T00:00:00Z";
    expect(nextDueDoses(view, { from, orderedAt: from, timeZone: "UTC", eventClock: { EVE: "18:00" },
      limit: dates.length })).toEqual(dates.map(day => "2027-01-" + day + "T18:00:00+00:00"));
  }
});

it("does not turn a signed consumer into a selected scheduled dose", () => {
  for (const view of roundTrips("Dissolve 1 tablet in water, then do not drink on Monday and Thursday evenings.")) {
    const [row] = importCanonicalCourse(view).stages[0].administrations;
    const graph = row.syntax?.instructionGraph;
    expect(graph?.actions[1]).toMatchObject({ predicate: { lemma: "drink" }, polarity: "negate" });
    expect(graph?.primaryOwnership?.administrationActionIndex).toBeUndefined();
    expect(row.schedule?.recurrence).toBeUndefined();
  }
});

it.each([
  "on Tuesday and Thursday evenings",
  "in the evening on Tuesday and Thursday"
])("limits the original marked weekday exclusion to the selected prepared schedule %s", time => {
  const input = "Dissolve 1 tablet in water, then drink " + time + ", hold the evening dose on Thursday.";
  for (const view of roundTrips(input)) {
    const rows = importCanonicalCourse(view).stages[0].administrations;
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row.excludedWeekdays).toEqual(["thu"]);
    expect(row.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(row.syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toEqual(["dissolve", "drink", "hold"]);
    expect(row.syntax?.instructionGraph?.primaryOwnership).toMatchObject({ dose: { actionIndex: 0 }, administrationActionIndex: 1 });
    const from = "2027-01-04T00:00:00Z";
    expect(nextDueDoses(view, { from, orderedAt: from, timeZone: "UTC", eventClock: { EVE: "18:00" }, limit: 2 }))
      .toEqual(["2027-01-05T18:00:00+00:00", "2027-01-12T18:00:00+00:00"]);
  }
});

it.each(["morning dose on Thursday", "evening dose on Friday"])(
  "does not turn a nonmatching selector into an active exclusion: %s", hold => {
    const parsed = parseSig("Dissolve 1 tablet in water, then drink on Tuesday and Thursday evenings, hold the " + hold + ".");
    const rows = parsed.meta.canonical.course!.stages.flatMap(stage => stage.administrations);
    expect(rows.every(row => !row.excludedWeekdays?.length)).toBe(true);
  }
);
