import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Before 09:00 take 1 tablet or 2 tablets at bedtime", "before", true],
  ["After 09:00 take 1 tablet and 2 tablets at bedtime", "after", false],
  ["ก่อน 09:00 กินยา 1 เม็ด หรือ 2 เม็ดก่อนนอน", "before", true]
] as const)("only the second measured recipient has the bedtime in %s", (source, relation, choice) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const fresh = structuredClone(wire), rows = importCanonicalCourse(fresh).stages.flatMap(s => s.administrations);
    expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    const action = rows[0].syntax?.instructionGraph?.actions.find(a => a.predicate.lemma === "take");
    expect(action?.args.filter(a => a.role === "time").map(a => [a.relation, a.normalized]))
      .toEqual([[relation, "09:00:00"]]);
    expect(rows[0].schedule?.recurrence?.anchors ?? []).not.toContain("HS");
    expect(rows[1].schedule?.recurrence?.anchors).toEqual(["HS"]);
    if (choice) {
      expect(rows[0].choice?.groupId).toBeTruthy();
      expect(rows[1].choice?.groupId).toBe(rows[0].choice?.groupId);
      expect(rows[0].choice?.branchId).not.toBe(rows[1].choice?.branchId);
    } else expect(rows.some(r => r.choice)).toBe(false);
    const rendered = formatSig(fresh, "long", { locale: "en", realizationMode: "normalized" });
    expect(rendered.match(/bedtime/g)).toHaveLength(1);
  }
});
