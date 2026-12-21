import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const lead = "Shake well. Pour 2 mL into the palm. Rub hands together, then ";

it.each([
  ["apply to the wrist", "wrist"],
  ["ทาที่แขน", "arm"]
] as const)("retains the prepared amount on the timed selected Site: %s", (receiver, site) => {
  const parsed = parseSig(lead + receiver + " on Tuesday and Friday evenings.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const raw of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const view = JSON.parse(JSON.stringify(raw));
    const rows = importCanonicalCourse(view).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row.target?.text).toBe(site);
    expect(row.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "mL" });
    expect(row.schedule?.recurrence).toMatchObject({ anchors: ["EVE"], dayOfWeek: ["tue", "fri"] });
    const graph = row.syntax?.instructionGraph;
    expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["shake", "pour", "rub", "apply"]);
    expect(graph?.primaryOwnership).toMatchObject({ dose: { actionIndex: 1 }, administrationActionIndex: 3 });
    const from = "2027-01-04T00:00:00Z";
    expect(nextDueDoses(view, { from, orderedAt: from, timeZone: "UTC", eventClock: { EVE: "18:00" }, limit: 2 }))
      .toEqual(["2027-01-05T18:00:00+00:00", "2027-01-08T18:00:00+00:00"]);
  }
});

it("does not move the preparation amount onto an independently measured or signed recipient", () => {
  const local = " to the arm on Monday and Wednesday mornings.";
  const explicit = parseSig(lead + "apply 1 g" + local);
  const positive = explicit.meta.canonical.course!.stages.flatMap(stage => stage.administrations);
  expect(positive[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "g" });
  expect(positive[0].amounts?.[0]?.quantity?.unit).not.toBe("mL");
  const warned = parseSig(lead + "do not apply" + local);
  for (const raw of [warned.meta.canonical.course!, warned.fhir, warned.fhirNext,
    toFhirR5Dosages(warned.fhir, warned.course)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(raw))).stages.flatMap(stage => stage.administrations);
    expect(rows.every(row => !row.amounts?.length && !row.schedule?.recurrence)).toBe(true);
  }
});
