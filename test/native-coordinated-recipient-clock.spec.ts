import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4 };

it.each([
  ["Instill 1 drop in the right eye and left eye at 08:00 and 20:00", ["1290032005", "1290031003"]],
  ["Apply 1 mL to the left knee and right ankle at 08:00 and 20:00", ["82169009", "6685009"]]
] as const)("carries the selected shared clocks through both actual recipients: %s", (source, sites) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const wire of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    const view = JSON.parse(JSON.stringify(wire)) as typeof wire;
    const course = importCanonicalCourse(view);
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => [
      row.target?.coding?.[0]?.code, row.amounts?.[0].quantity?.value, row.schedule?.recurrence?.clocks, row.choice
    ])).toEqual(sites.map(site => [site, 1, ["08:00:00", "20:00:00"], undefined]));
    expect(nextDueDosesDetailed(view, query).map(dose => dose.time.slice(11, 16))).toEqual(["08:00", "08:00", "20:00", "20:00"]);
  }
});
