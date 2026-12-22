import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const week = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
  eventClock: { MORN: "07:15", EVE: "19:45" } };

it.each([
  {
    positions: "in the morning on Monday and at 08:00 on Friday",
    times: ["2027-01-04T07:15:00+00:00", "2027-01-08T08:00:00+00:00"]
  },
  {
    positions: "at 18:00 on Friday and in the evening on Saturday",
    times: ["2027-01-08T18:00:00+00:00", "2027-01-09T19:45:00+00:00"]
  },
  {
    positions: "on Monday in the morning and on Friday at 08:00",
    times: ["2027-01-04T07:15:00+00:00", "2027-01-08T08:00:00+00:00"]
  },
  {
    positions: "on Friday at 18:00 and on Saturday in the evening",
    times: ["2027-01-08T18:00:00+00:00", "2027-01-09T19:45:00+00:00"]
  }
])("keeps the transfer destination distinct from the site of both applications $positions", ({ positions, times }) => {
  const source = "Pour 2 mL into your palm and rub onto your scalp " + positions + ".";
  const r = parseSig(source, { locale: "en" });
  expect(r.meta.leftoverText).toBeFalsy();
  for (const view of [r.meta.canonical.course, r.fhir, r.fhirNext, toFhirR5Dosages(r.fhir, r.course)]) {
    const dosage = JSON.parse(JSON.stringify(view)), before = JSON.stringify(dosage);
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.choice).toBeUndefined();
      expect(row.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mL" });
      expect(row.syntax?.site?.text).toBe("scalp");
      const graph = row.syntax!.instructionGraph!;
      expect(graph.primaryOwnership).toMatchObject({ dose: { actionIndex: 0 }, administrationActionIndex: 1 });
      expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["pour", "rub"]);
      expect(graph.actions[0].args.find(a => a.role === "destination")?.text).toBe("your palm");
      expect(graph.actions[1].args.find(a => a.role === "site")?.text).toBe("your scalp");
    }
    expect(nextDueDoses(dosage, { ...week, limit: 2 })).toEqual(times);
    expect(calculateTotalUnits({ ...week, dosage })).toMatchObject({ totalUnits: 4, unit: "mL" });
    expect(JSON.stringify(dosage)).toBe(before);
  }
});

it("preserves three independently authored mixed positions on the same prepared application in fresh wires", () => {
  const source = "Pour 2 mL into your palm and rub onto your scalp at 18:00 on Friday and in the evening on Saturday and at 16:00 on Sunday.";
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const next = JSON.parse(JSON.stringify(parsed.fhirNext));
  for (const item of [parsed.meta.canonical.course!, parsed.fhir, next, toFhirR5Dosages(next)]) {
    const view = JSON.parse(JSON.stringify(item));
    const members = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
    expect(members.map(m => m.schedule?.recurrence?.dayOfWeek)).toEqual([["fri"], ["sat"], ["sun"]]);
    for (const member of members) {
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "mL" });
      expect(member.target?.text).toBe("scalp");
      expect(member.choice).toBeUndefined();
      const actions = member.syntax?.instructionGraph?.actions;
      expect(actions?.find(action => action.predicate.lemma === "pour")?.args
        .find(arg => arg.role === "destination")?.text).toBe("your palm");
    }
    expect(nextDueDoses(view, { ...week, limit: 3 })).toEqual([
      "2027-01-08T18:00:00+00:00", "2027-01-09T19:45:00+00:00", "2027-01-10T16:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...week, dosage: view })).toMatchObject({ totalUnits: 6, unit: "mL" });
  }
});
