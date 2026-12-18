import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Inhale 2 puffs then rinse mouth after 5 minutes; Inhale 2 puffs then rinse mouth after 5 minutes",
    [[2, "puff", undefined], [undefined, undefined, undefined], [2, "puff", undefined], [undefined, undefined, undefined]],
    ["Rinse mouth after 5 minutes.", "Rinse mouth after 5 minutes."]],
  ["Instill 1 drop in both eyes then close eyes for 2 minutes; Take 1 tablet by mouth daily",
    [[1, "drop", undefined], [undefined, undefined, undefined], [1, "tab", undefined]],
    ["Close the eyes for 2 minutes."]],
  ["Take 1 tablet in the morning; take 2 tablets in the evening",
    [[1, "tab", "MORN"], [2, "tab", "EVE"]], []]
] as const)("preserves independent local instructions and amounts across a registered boundary: %s",
  (source, amounts, notes) => {
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeUndefined();
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    for (const form of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(form)));
      const rows = course.stages.flatMap(stage => stage.administrations);
      expect(rows.map(row => [row.amounts?.[0]?.quantity?.value, row.amounts?.[0]?.quantity?.unit,
        row.schedule?.recurrence?.anchors?.[0]])).toEqual(amounts);
      expect(rows.filter(row => !row.amounts?.length).map(row => row.text)).toEqual(notes);
    }
  });
