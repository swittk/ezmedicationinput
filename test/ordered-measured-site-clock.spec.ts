import { expect, test } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";
test.each([
  { text: "Apply 1 g to the left arm at 08:00 and 1 g to the right arm at 20:00 for 7 days.", amounts: [1, 1], sites: ["left arm", "right arm"], durations: [7, 7] },
  { text: "Instill 1 drop in left eye at 08:00 and 2 drops in right eye at 20:00 for 7 days", amounts: [1, 2], sites: ["left eye", "right eye"], durations: [7, 7] },
  { text: "Instill 1 drop in left eye at 08:00 for 3 days and 2 drops in right eye at 20:00 for 7 days", amounts: [1, 2], sites: ["left eye", "right eye"], durations: [3, 7] },
])("keeps each selected Amount, Site and Clock on its own administration: $text", ({text, amounts, sites, durations}) => {
  const parsed = parseSig(text);
  expect(parsed.meta.leftoverText ?? "").toBe("");
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(form))).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual(amounts);
    expect(rows.map(row => (row.target as { text?: string } | undefined)?.text)).toEqual(sites);
    expect(rows.map(row => row.schedule?.recurrence?.clocks)).toEqual([["08:00:00"], ["20:00:00"]]);
    expect(rows.map(row => row.schedule?.recurrence?.courseLength?.value)).toEqual(durations);
  }
});
