import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["crush the tablet and mix with frozzlebloop, swallow immediately, do not chew.", "frozzlebloop"],
  ["บด ยาเม็ด และ ผสมกับ โยเกิร์ต, กลืนทันที, ห้ามเคี้ยว", "โยเกิร์ต"]
])("retains the four individually owned instructions without creating an immediate dose: %s", (source, medium) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    const actions = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    expect(actions.map(a => [a.predicate.lemma, a.polarity]))
      .toEqual([["crush", undefined], ["mix", undefined], ["swallow", undefined], ["chew", "negate"]]);
    expect(actions[1].args).toMatchObject([{ role: "material", text: medium }]);
    if (medium === "frozzlebloop") expect(actions[1].args[0].coding).toBeUndefined();
    expect(actions[2].args).toMatchObject([{ role: "time", normalized: "immediately" }]);
    expect(rows.every(row => !row.amounts?.length && !row.schedule)).toBe(true);
    expect(nextDueDoses(input, {
      orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 4
    })).toEqual([]);
  }
});
