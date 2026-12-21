import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Shake well. Pour 2 mL into the palm. Rub hands together, then ทาที่แผล", "or",
    " as needed", ["shake", "pour", "rub", "apply"], 2, "mL", "wound"],
  ["Dissolve 2 tablets in water, then drink", "and",
    "", ["dissolve", "drink"], 2, "tab", undefined]
] as const)("keeps each paired Event and any authored Need with its own prepared Amount: %s", (
  lead, connector, need, actions, value, unit, site
) => {
  const parsed = parseSig(lead + " in the morning on Monday " + connector + " at bedtime on Friday" + need + ".");
  expect(parsed.meta.leftoverText).toBeFalsy();
  const variants = [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)];
  for (const wire of variants) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    expect(rows[0].schedule?.recurrence).toMatchObject({ anchors: ["MORN"], dayOfWeek: ["mon"] });
    expect(rows[1].schedule?.recurrence).toMatchObject({ anchors: ["HS"], dayOfWeek: ["fri"] });
    for (const row of rows) {
      expect(row.asNeeded === true).toBe(!!need);
      expect(row.target?.text).toBe(site);
      expect(row.amounts?.[0]?.quantity).toMatchObject({ value, unit });
      expect(row.syntax?.instructionGraph?.actions.map(action => action.predicate.lemma)).toEqual(actions);
      expect(!!row.choice).toBe(connector === "or");
    }
    if (connector === "or") {
      expect(rows[0].choice?.groupId).toBe(rows[1].choice?.groupId);
      expect(rows[0].choice?.branchId).not.toBe(rows[1].choice?.branchId);
    }
  }
});
