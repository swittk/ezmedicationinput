import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["ล้างแผล, ก่อน 09:00 กินยา 1 เม็ด หรือ กินยา 2 เม็ดก่อนนอน", "before", "wound"],
  ["ล้างมือ, หลัง 09:00 กินยา 1 เม็ด หรือ กินยา 2 เม็ดก่อนนอน", "after", "hand"],
  ["ล้างแผล, เวลา 09:00 กินยา 1 เม็ด หรือ 2 เม็ดก่อนนอน", undefined, "wound"]
])("preserves the preparatory Site and both local dosage times in %s", (source, relation, site) => {
  const parsed = parseSig(source!);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const rows = importCanonicalCourse(structuredClone(input)).stages.flatMap(s => s.administrations);
    const measured = rows.filter(r => r.amounts?.length);
    expect(measured.map(r => r.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    expect(measured.map(r => r.route?.text)).toEqual(["by mouth", "by mouth"]);
    const acts = rows.flatMap(r => r.syntax?.instructionGraph?.actions ?? []);
    const sites = rows.filter(r => r.method?.text === "Wash").map(r => r.target?.text)
      .concat(acts.filter(a => a.predicate.lemma === "wash").flatMap(a => a.args.filter(g => g.role === "site").map(g => g.normalized)));
    expect(sites).toEqual([site]);
    if (relation) {
      const take = measured[0].syntax?.instructionGraph?.actions.find(a => a.predicate.lemma === "take");
      expect(take?.args.filter(g => g.role === "time").map(g => [g.relation, g.normalized]))
        .toEqual([[relation, "09:00:00"]]);
    } else expect(measured[0].schedule?.recurrence?.clocks).toEqual(["09:00:00"]);
    expect(measured[1].schedule?.recurrence?.anchors).toEqual(["HS"]);
    expect(measured[0].choice?.groupId).toBeTruthy();
    expect(measured[0].choice?.groupId).toBe(measured[1].choice?.groupId);
    expect(measured[0].choice?.branchId).not.toBe(measured[1].choice?.branchId);
  }
});
