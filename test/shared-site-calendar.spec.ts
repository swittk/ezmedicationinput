import { expect, it } from "vitest";
import { FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-08T00:00:00Z"; // Friday.
it.each([
  ["Instill 1 drop in the right eye and left eye at 08:00 and 20:00; skip both eyes on Fridays",
    ["right eye", "left eye"], []],
  ["Instill 1 drop in the right ear and left ear at 08:00 and 20:00; skip the drops in the right ear on Fridays",
    ["right ear", "left ear"], ["08:00:left ear", "20:00:left ear"]],
  ["Instill 1 drop in the right ear canal and left ear canal at 08:00 and 20:00; skip the drops in the left ear canal on Fridays",
    ["right ear canal", "left ear canal"], ["08:00:right ear canal", "20:00:right ear canal"]],
  ["Use 1 spray in the right nostril and left nostril at 08:00 and 20:00; skip the sprays in the left nostril on Fridays",
    ["right nostril", "left nostril"], ["08:00:right nostril", "20:00:right nostril"]],
] as const)("keeps the authored sites and applies the corresponding calendar hold: %s", (text, sites, friday) => {
  const result = parseSig(text);
  expect(result.meta.leftoverText).toBeFalsy();
  for (const format of [result.meta.canonical.course!, toFhirR5Dosages(result.fhirNext), result.fhirNext]) {
    const wire = JSON.parse(JSON.stringify(format));
    const administrations = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(administrations.map(item => item.target?.text)).toEqual(sites);
    expect(administrations.map(item => item.amounts?.[0]?.quantity?.value)).toEqual([1, 1]);
    const due = nextDueDosesDetailed(wire, { from, orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC",
      durationValue: 2, durationUnit: FhirPeriodUnit.Day, limit: 12 });
    const events = (day: string) => due.filter(event => event.time.startsWith(day))
      .map(event => event.time.slice(11, 16) + ":" + event.administration.target?.text).sort();
    expect(events("2027-01-08")).toEqual(friday);
    expect(events("2027-01-09")).toEqual(sites.flatMap(site => ["08:00:" + site, "20:00:" + site]).sort());
  }
});


it("keeps the same word as a Method when it is the authored Action, not the Amount unit", () => {
  const result = parseSig("Spray 1 dose in the right nostril at 08:00");
  expect(result.meta.leftoverText).toBeFalsy();
  const item = result.meta.canonical.course!.stages[0].administrations[0];
  expect(item.method?.text).toBe("Spray");
  expect(item.target?.text).toBe("right nostril");
  expect(item.amounts?.[0]?.quantity?.value).toBe(1);
});
