import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const timing = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 3,
  frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"], "freq:1/d": ["12:00"] } } };
function views(source: string) {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)].map(x => JSON.parse(JSON.stringify(x)));
}
it.each([
  "Shake the bottle, before use. Shake the bottle, before use. Shake the bottle, after use.",
  "เขย่าขวด, ก่อนใช้. เขย่าขวด, ก่อนใช้. เขย่าขวด, หลังใช้."
])("retains each independently authored local activity without prescribing it: %s", source => {
  for (const v of views(source)) {
    const rows = importCanonicalCourse(v).stages[0].administrations;
    const frames = rows[0].syntax?.instructionGraph?.actions ?? [];
    expect(frames.map(f => f.args.map(arg => [arg.role, arg.relation]))).toEqual([
      [["container", undefined], ["activity", "before"]], [["container", undefined], ["activity", "before"]],
      [["container", undefined], ["activity", "after"]]
    ]);
    expect(rows.every(row => !row.amounts?.length)).toBe(true);
    expect(nextDueDosesDetailed(v, timing)).toHaveLength(0);
  }
});
it.each([false, true])("retains the real tablet and liquid schedules when one follows a delimited activity (reverse %s)", reverse => {
  const tablet = "Take 1 tablet daily; shake the bottle, before use", liquid = "Drink 5 mL twice daily; shake the bottle, after use";
  for (const v of views((reverse ? liquid + ". " + tablet : tablet + ". " + liquid) + ".")) {
    const rows = importCanonicalCourse(v).stages[0].administrations;
    expect(rows.map(r => [r.amounts?.[0]?.quantity?.value,
      r.syntax?.instructionGraph?.actions[0].args[1].relation])).toEqual(reverse ? [[5, "after"], [1, "before"]] : [[1, "before"], [5, "after"]]);
    expect(nextDueDosesDetailed(v, timing).map(d => [d.time.slice(11, 16), d.administration.amounts?.[0]?.quantity?.unit]))
      .toEqual([["08:00", "mL"], ["12:00", "tab"], ["20:00", "mL"]]);
  }
});
