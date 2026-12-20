import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Apply 1 g to scalp or forehead twice daily", "disjunction", ["scalp", "forehead"], ["scalp or forehead"]],
  ["Apply 1 g to scalp and forehead twice daily", "conjunction", ["scalp", "forehead"], ["scalp", "forehead"]],
  ["Apply 1 g to scalp or forehead or neck twice daily", "disjunction", ["scalp", "forehead", "neck"], ["scalp or forehead or neck"]],
  ["Apply 1 g to scalp or forehead and neck twice daily", "mixed", ["scalp", "forehead", "neck"], ["scalp or forehead and neck"]],
  ["หยอด 1 หยด ตาขวาหรือตาซ้าย วันละ 2 ครั้ง", "disjunction", ["right eye", "left eye"], ["right eye or left eye"]]
] as const)("keeps typed anatomical alternatives on their one prescribed dose: %s", (text, coordination, sites, labels) => {
  const result = parseSig(text, { siteCodeMap: {
    scalp: { text: "scalp", coding: { system: "urn:example:clinic", code: "clinic-scalp" } }
  } });
  expect(result.meta.leftoverText).toBeFalsy();
  const group = result.meta.canonical.clauses[0].administrationTargetGroup!;
  expect(group.coordination).toBe(coordination);
  expect(group.targets.map(t => t.text)).toEqual(sites);
  if (sites[0] === "scalp") expect(group.targets[0].coding?.code).toBe("clinic-scalp");
  for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(s => s.administrations);
    expect(rows.map(a => a.target?.text)).toEqual(labels);
    for (const row of rows) {
      expect(row.amounts?.[0]?.quantity?.value).toBe(1);
      expect(row.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(row.choice).toBeUndefined();
    }
  }
});

it("retains each occurrence of a repeated provider-mapped operand without creating extra doses", () => {
  const sites = ["scalp", "forehead", "scalp", "neck", "scalp", "forehead", "scalp", "neck"];
  const text = "Apply 1 g to " + sites.join(" or ") + " twice daily";
  const result = parseSig(text, { siteCodeMap: { scalp: { text: "scalp", coding: { system: "urn:example:clinic", code: "41" } } } });
  const group = result.meta.canonical.clauses[0].administrationTargetGroup!;
  expect(group.coordination).toBe("disjunction");
  expect(group.targets.map(t => text.slice(t.range!.start, t.range!.end))).toEqual(sites);
  expect(group.targets.filter(t => t.text === "scalp").map(t => t.coding?.code)).toEqual(["41", "41", "41", "41"]);
  for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].target?.text).toBe(sites.join(" or "));
    expect(rows[0].amounts?.[0].quantity?.value).toBe(1);
    expect(rows[0].schedule?.recurrence?.frequency).toBe(2);
  }
});
