import { expect, test } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

test.each([
  { text: "Take 5 mL in the morning, and 10 mL at noon", amounts: [5, 10], events: ["MORN", "NOON"] },
  { text: "Take 2 tablets every morning before breakfast and 1 tablet every evening after dinner", amounts: [2, 1], events: ["ACM", "PCV"] },
])("keeps both local amounts and events: $text", ({text, amounts, events}) => {
  const parsed = parseSig(text);
  expect(parsed.meta.leftoverText ?? "").toBe("");
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(form))).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual(amounts);
    expect(rows.map(row => row.schedule?.recurrence?.anchors)).toEqual(events.map(event => [event]));
  }
});

test.each([
  "Instill 1 drop OS at 08:00 and 2 drops in right eye at 20:00 for 7 days",
  "Take 1 drop OS at 08:00 and 2 drops in right eye at 20:00 for 7 days",
])("keeps each abbreviated or spelled Site and Clock on its selected Amount: %s", text => {
  const parsed = parseSig(text);
  expect(parsed.meta.leftoverText ?? "").toBe("");
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(form))).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    expect(rows.map(row => (row.target as { text?: string } | undefined)?.text)).toEqual(["left eye", "right eye"]);
    expect(rows.map(row => row.schedule?.recurrence?.clocks)).toEqual([["08:00:00"], ["20:00:00"]]);
    expect(rows.map(row => row.schedule?.recurrence?.courseLength?.value)).toEqual([7, 7]);
  }
});
