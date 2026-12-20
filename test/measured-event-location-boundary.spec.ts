import { expect, it } from "vitest";
import { parseSig, importCanonicalCourse, nextDueDoses, toFhirR5Dosages } from "../src";

const options = { siteCodeMap: { "unit port": { coding: {
  system: "https://example.invalid/sites", code: "UP", display: "Unit port"
} } } };
const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
  timeZone: "UTC", limit: 1, eventClock: { CV: "18:30", CM: "08:00" } };

it.each([
  ["Instill 2 drops in the right eye 30 minutes after dinner", 2, "1290032005", "PCV", 30, "19:00"],
  ["Apply 1 g to skin 30 minutes before breakfast", 1, "181469002", "ACM", 30, "07:30"],
  ["Instill 2 drops in the unit port 15 minutes before breakfast", 2, "UP", "ACM", 15, "07:45"],
  ["หยอด 2 หยดในตาขวา 30 นาทีหลังอาหารเย็น", 2, "1290032005", "PCV", 30, "19:00"]
] as const)("keeps the exact location, amount and Event displacement in %s", (source, quantity, site, anchor, offset, due) => {
  const parsed = parseSig(source, options);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const copy = JSON.parse(JSON.stringify(wire));
    const members = importCanonicalCourse(copy).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].amounts?.[0].quantity.value).toBe(quantity);
    expect(members[0].target?.coding?.[0].code).toBe(site);
    expect(members[0].schedule?.recurrence).toMatchObject({ anchors: [anchor], offset });
    expect(nextDueDoses(copy, query)).toEqual(["2027-01-01T" + due + ":00+00:00"]);
  }
});
