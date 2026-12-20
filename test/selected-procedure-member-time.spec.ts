import { expect, it } from "vitest";
import { AdviceArgumentRole, EventTiming, getMedicationInstructionAction, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const provider = {
  instructionActionMap: { archive: { ...getMedicationInstructionAction("keep")!, code: "clinic-archive",
    display: "Archive", aliases: ["archive"], i18n: { en: "archive" } } },
  instructionConceptMap: { "clinic bell": { code: "clinic-chime", display: "Clinic bell",
    role: AdviceArgumentRole.Time, eventTiming: EventTiming.Evening } }
};
const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
  timeZone: "UTC", limit: 1, eventClock: { NOON: "12:00", HS: "21:45", EVE: "18:30" } };

it.each([
  ["Take 1 tablet at noon. Keep in original box at bedtime for 4 days.", 1, "keep", "HS", "bedtime", true],
  ["Take 2 tablets keep in original box at bedtime for 4 days", 2, "keep", "HS", "bedtime", false],
  ["Take 2 tablets at noon. Archive in original box at clinic bell for 4 days.", 2, "clinic-archive", "EVE", "clinic-chime", true],
  ["Take 2 tablets at noon. Archive in original box at 08:00 for 4 days.", 2, "clinic-archive", "08:00:00", undefined, true]
] as const)("keeps the medication and the selected procedure's own Time: %s",
  (text, amount, lemma, localTime, concept, scheduled) => {
    const p = parseSig(text, provider);
    expect(p.meta.leftoverText).toBeFalsy();
    for (const value of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
      const wire = JSON.parse(JSON.stringify(value));
      const rows = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      const row = rows[0], frames = row.syntax?.instructionGraph?.actions;
      expect(row.amounts?.[0].quantity).toMatchObject({ value: amount, unit: "tab" });
      expect(row.target).toBeUndefined();
      expect(row.schedule?.recurrence?.anchors).toEqual(scheduled ? ["NOON"] : undefined);
      expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(frames?.map(a => a.predicate.lemma)).toEqual([lemma]);
      const args = frames![0].args;
      expect(args).toContainEqual(expect.objectContaining({ role: "site", text: "original box" }));
      expect(args).toContainEqual(expect.objectContaining({ role: "duration", quantity: expect.objectContaining({ value: 4, unit: "d" }) }));
      expect(args).toContainEqual(expect.objectContaining({ role: "time", normalized: localTime,
        ...(concept ? { conceptId: concept } : {}) }));
      if (scheduled) expect(nextDueDoses(wire, query)).toEqual(["2027-01-04T12:00:00+00:00"]);
    }
  });

it("retains the distinct container and keeps its selected Event off the medication", () => {
  const p = parseSig("Take 1 tablet at noon. Shake the bottle at bedtime.");
  expect(p.meta.leftoverText).toBeFalsy();
  for (const v of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const wire = JSON.parse(JSON.stringify(v));
    const [row] = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(row.syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toEqual(["shake"]);
    const args = row.syntax!.instructionGraph!.actions[0].args;
    expect(args).toContainEqual(expect.objectContaining({ role: "container", conceptId: "bottle" }));
    expect(args).toContainEqual(expect.objectContaining({ role: "time", conceptId: "bedtime" }));
    expect(nextDueDoses(wire, query)).toEqual(["2027-01-04T12:00:00+00:00"]);
  }
});
