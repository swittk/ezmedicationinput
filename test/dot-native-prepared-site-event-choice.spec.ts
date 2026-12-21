import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

const lead = "Shake well. Pour 2 mL into the palm. Rub hands together, then ";
const positive = ["shake", "pour", "rub", "apply"];
const allButTuesday = ["mon", "wed", "thu", "fri", "sat", "sun"];

function variants(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)];
}

it.each([
  ["apply to the wound", "wound", "bedtime", "HS"],
  ["ทาที่แขน", "arm", "morning", "MORN"]
] as const)("keeps a prepared Site and limits the authored Hold to its selected Event: %s", (method, site, which, target) => {
  const source = lead + method + " in the morning or at bedtime, hold the " + which + " dose on Tuesday.";
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of variants(parsed)) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["HS"]]);
    expect(rows[0].choice?.groupId).toBe(rows[1].choice?.groupId);
    expect(rows[0].choice?.branchId).not.toBe(rows[1].choice?.branchId);
    for (const row of rows) {
      const selected = row.schedule?.recurrence?.anchors?.[0] === target;
      expect(row.target?.text).toBe(site);
      expect(row.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "mL" });
      expect(row.schedule?.recurrence?.dayOfWeek).toEqual(selected ? allButTuesday : undefined);
      const graph = row.syntax?.instructionGraph;
      expect(graph?.primaryOwnership).toMatchObject({ dose: { actionIndex: 1 }, administrationActionIndex: 3 });
      expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(selected ? [...positive, "hold"] : positive);
    }
  }
});

it("does not infer any selected Tuesday exclusion for a different daypart", () => {
  const parsed = parseSig(lead + "apply to the wound in the morning or at bedtime, hold the evening dose on Tuesday.");
  for (const wire of variants(parsed)) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["HS"]]);
    expect(rows.every(row => !row.schedule?.recurrence?.dayOfWeek?.length)).toBe(true);
  }
});
