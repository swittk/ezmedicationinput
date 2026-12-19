import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

const terminology = { siteCodeMap: { tuesday: { text: "Tuesday",
  coding: { system: "urn:test:sites", code: "site-x", display: "Tuesday" }, treatmentLocus: true } } };
const wire = <T>(v: T): T => JSON.parse(JSON.stringify(v));

it("keeps a locally registered site and the independently governed weekday with the same spelling", () => {
  const p = parseSig("Apply 1 drop to Tuesday on Tuesday at 8 am", terminology);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const order of [p.meta.canonical.course!, wire(p.fhir), wire(p.fhirNext)]) {
    const row = importCanonicalCourse(order).stages[0].administrations[0];
    expect(row.target?.coding).toContainEqual(expect.objectContaining({ system: "urn:test:sites", code: "site-x" }));
    expect(row.schedule?.recurrence).toMatchObject({ dayOfWeek: ["tue"], clocks: ["08:00:00"] });
  }
});

it("keeps both genuinely alternative nominal complements of the same governor", () => {
  const p = parseSig("Take 1 tablet on Monday or Wednesday at 8 am", terminology);
  for (const order of [p.meta.canonical.course!, wire(p.fhir), wire(p.fhirNext)]) {
    const members = importCanonicalCourse(order).stages[0].administrations;
    expect(members.map(m => m.schedule?.recurrence?.dayOfWeek)).toEqual([["mon"], ["wed"]]);
    const [a, b] = members.map(m => m.choice!);
    expect(a.groupId).toBe(b.groupId);
    expect(a.branchId).not.toBe(b.branchId);
  }
});
