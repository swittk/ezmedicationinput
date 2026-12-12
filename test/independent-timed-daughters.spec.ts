import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig } from "../src";

function projections(source: string) {
  const p = parseSig(source, { locale: "en" });
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, p.fhir, p.fhirNext].map(value =>
    importCanonicalCourse(JSON.parse(JSON.stringify(value))));
}

it("keeps each independently measured time and the separate driving prohibition", () => {
  for (const c of projections("Take 1 tablet at 08:00 and take 2 tablets at noon and take 1 tablet at 18:00, Do not drive")) {
    const rows = c.stages.flatMap(stage => stage.administrations);
    expect(rows.map(r => [r.amounts?.[0].quantity?.value, r.schedule?.recurrence?.clocks?.[0] ??
      r.schedule?.recurrence?.anchors?.[0], !!r.choice])).toEqual([
      [1, "08:00:00", false], [2, "NOON", false], [1, "18:00:00", false]
    ]);
    expect(formatSig(c, "long", { locale: "en", realizationMode: "normalized" })).toContain("Do not drive");
  }
});

it("preserves each authored site, dose and event across alternative administrations", () => {
  for (const c of projections("Instill 1 drop in the right eye every morning or 2 drops in the left eye at bedtime " +
      "or 1 drop in the right eye at noon. Hold the morning dose if dizzy")) {
    const rows = c.stages.flatMap(stage => stage.administrations);
    expect(rows.map(r => [r.target?.text, r.amounts?.[0].quantity?.value, r.schedule?.recurrence?.anchors])).toEqual([
      ["right eye", 1, ["MORN"]], ["left eye", 2, ["HS"]], ["right eye", 1, ["NOON"]]
    ]);
    expect(rows.every(r => r.choice && r.choice.groupId === rows[0].choice?.groupId)).toBe(true);
    expect(new Set(rows.map(r => r.choice?.branchId)).size).toBe(3);
    expect(formatSig(c, "long", { locale: "en", realizationMode: "normalized" })).toContain("Hold the morning dose if dizzy");
  }
});
