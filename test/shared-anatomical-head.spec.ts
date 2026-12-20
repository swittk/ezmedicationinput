import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Instill one drop into right or left eye four times daily", ["right eye", "left eye"], 4, "drop"],
  ["Instill 1 drop into right or left ear twice daily", ["right ear", "left ear"], 2, "drop"],
  ["Apply 1 g to left or right elbow twice daily", ["left elbow", "right elbow"], 2, "g"]
] as const)("binds both actual sides of one recipient, without inventing a second dose: %s", (source, sites, frequency, unit) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const group = parsed.meta.canonical.clauses[0].administrationTargetGroup!;
  expect(group.coordination).toBe("disjunction");
  expect(group.targets.map(t => t.text)).toEqual(sites);
  expect(group.targets.map(t => source.slice(t.range!.start, t.range!.end))).toEqual([sites[0].split(" ")[0], sites[1]]);
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhirNext), toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const rows = importCanonicalCourse(structuredClone(wire)).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].target?.text).toBe(sites.join(" or "));
    expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit });
    expect(rows[0].schedule?.recurrence).toMatchObject({ frequency, period: 1, periodUnit: "d" });
  }
});

it("retains the local donor coding and does not invent anatomy for an opaque donor", () => {
  const text = "Instill 1 drop into right or left eye four times daily";
  const local = parseSig(text, { siteCodeMap: { "left eye": {
    text: "left eye", coding: { system: "urn:clinic", code: "L" } } } });
  expect(local.meta.canonical.clauses[0].administrationTargetGroup?.targets.map(t => t.coding?.code))
    .toEqual(["1290032005", "L"]);
  const both = parseSig(text, { siteCodeMap: {
    "left eye": { text: "left eye", coding: { system: "urn:clinic", code: "L" } },
    "right eye": { text: "right eye", coding: { system: "urn:clinic", code: "R" } } } });
  expect(both.meta.canonical.clauses[0].administrationTargetGroup?.targets.map(t => [t.coding?.system, t.coding?.code]))
    .toEqual([["urn:clinic", "R"], ["urn:clinic", "L"]]);
  const opaque = parseSig(text, { siteCodeMap: { "left eye": {
    text: "local apparatus", coding: { system: "urn:clinic", code: "X" } } } });
  expect(opaque.meta.canonical.clauses.some(c => c.administrationTargetGroup?.targets.some(t => t.coding?.code === "1290032005"))).toBe(false);
});
