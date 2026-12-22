import { expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";
const first = "Take 1 tablet in the morning and at bedtime on Sundays and Thursdays";
const from = "2027-01-04T00:00:00Z";
const query = { orderedAt: from, from, timeZone: "UTC", eventClock: { MORN: "08:00", HS: "22:00" }, limit: 8 };

function views(source: string) {
  const p = parseSig(source);
  const r6 = JSON.parse(JSON.stringify(p.fhirNext));
  return [p.meta.canonical!.course!, JSON.parse(JSON.stringify(p.fhir)), r6, toFhirR5Dosages(r6)];
}
it("keeps the first course's matching exception off the second drug's dose, clock and supply", () => {
  const text = first + " hold the morning dose on Sunday then take 3 mg at 15:00 daily.";
  for (const dose of views(text)) {
    const stages = importCanonicalCourse(dose).stages;
    expect(stages).toHaveLength(2);
    const firstRows = stages[0].administrations, next = stages[1].administrations[0];
    expect(firstRows.map(r => [r.schedule?.recurrence?.anchors, r.excludedWeekdays]))
      .toEqual([[["MORN"], ["sun"]], [["HS"], undefined]]);
    expect(next.amounts?.map(a => [a.quantity?.value,a.quantity?.unit])).toEqual([[3, "mg"]]);
    expect(next.schedule?.recurrence?.clocks).toEqual(["15:00:00"]);
    expect(next.excludedWeekdays).toBeUndefined();
    expect(calculateTotalUnits({ ...query, dosage: next, durationValue: 7, durationUnit: "d" }).totalUnits).toBe(21);
    expect(nextDueDoses(dose, query).filter(x => x < "2027-01-11").map(x => x.slice(8,16)))
      .toEqual(["07T08:00", "07T22:00", "10T22:00"]);
  }
});
it.each(["hold the morning dose on Tuesday", "hold the noon dose on Sunday"])(
  "does not suppress a standing occurrence for the unoccupied target: %s", restriction => {
    for (const dose of views(first + " " + restriction + " then take 2 tablets daily.")) {
      expect(nextDueDoses(dose, query).filter(x => x < "2027-01-11").map(x => x.slice(8,16)))
        .toEqual(["07T08:00", "07T22:00", "10T08:00", "10T22:00"]);
    }
  });

it.each([
  ["Wash your face.", "your face"],
  ["ล้างมือ.", "มือ"]
])("keeps the preparation Site and earlier signed weekday separate from the next medication: %s", (intro, site) => {
  const source = intro + " " + first + ", hold the morning dose on Sunday, then take 3 mg daily.";
  for (const dosage of views(source)) {
    const stages = importCanonicalCourse(dosage).stages;
    const initial = stages[0].administrations;
    expect(stages).toHaveLength(2);
    expect(initial.map(row => [row.schedule?.recurrence?.anchors, row.excludedWeekdays]))
      .toEqual([[["MORN"], ["sun"]], [["HS"], undefined]]);
    const procedure = initial[0].syntax?.instructionGraph?.actions[0];
    expect(procedure).toMatchObject({ predicate: { lemma: "wash" }, args: [{ role: "site", text: site }] });
    const next = stages[1].administrations[0];
    expect(next.syntax?.instructionGraph?.actions?.length ?? 0).toBe(0);
    expect(next.excludedWeekdays).toBeUndefined();
    expect(calculateTotalUnits({ ...query, dosage: next, durationValue: 7, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 21, unit: "mg" });
    expect(nextDueDoses(dosage, query).filter(x => x < "2027-01-11").map(x => x.slice(8, 16)))
      .toEqual(["07T08:00", "07T22:00", "10T22:00"]);
  }
});
