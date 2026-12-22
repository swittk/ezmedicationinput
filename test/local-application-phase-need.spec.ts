import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Apply 1 fingertip unit to both hands twice daily for 7 days then apply when itchy.", "FTU"],
  ["Take 1 tablet twice daily for 7 days then apply when itchy.", "tab"]
] as const)("keeps the authored topical Need in its own phase: %s", (source, unit) => {
  const parsed = parseSig(source, { locale: "en" });
  const from = "2027-01-01T00:00:00Z";
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const original of [parsed.meta.canonical.course!, parsed.fhir, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const wire = structuredClone(original);
    const { stages } = importCanonicalCourse(wire);
    expect(stages).toHaveLength(2);
    const [standing, local] = stages.map(stage => stage.administrations[0]);
    expect(standing.amounts?.[0].quantity).toMatchObject({ value: 1, unit });
    expect(standing.asNeeded).toBeUndefined();
    expect(standing.schedule?.recurrence?.courseLength?.value).toBe(7);
    expect(local.asNeeded).toBe(true);
    expect(local.schedule?.recurrence).toBeUndefined();
    if (unit === "FTU") {
      expect(local.amounts?.[0].quantity).toMatchObject({ value: 1, unit });
      expect(local.target?.text).toBe("both hands");
      expect(local.doseAllocation).toBe("per-target");
    } else {
      expect(local.amounts?.length ?? 0).toBe(0);
      expect(local.target).toBeUndefined();
    }
    const due = nextDueDosesDetailed(wire, { from, orderedAt: from, timeZone: "UTC", limit: 20 });
    expect(due).toHaveLength(14);
    expect(due.every(hit => hit.administration.amounts?.[0]?.quantity?.unit === unit)).toBe(true);
  }
});
