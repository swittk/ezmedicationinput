import { expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages,
  type ParseOptions } from "../src";

const week = { timeZone:"UTC", orderedAt:"2027-01-04", from:"2027-01-04", durationValue:7, durationUnit:"d" as const, limit:4 };
function wires(source: string, options?: ParseOptions) {
  const p = parseSig(source, options);
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]
    .map(w => JSON.parse(JSON.stringify(w)) as typeof w);
}
it.each(["selected", "absent", "unused"] as const)("uses the caller's %s anatomical Site only on its owning measured spray", mode => {
  const name = mode === "selected" ? "left nasal port" : "absent port";
  const options: ParseOptions | undefined = mode === "absent" ? undefined : { siteCodeMap: {
    [name]: { coding: { system:"urn:locative-matrix", code:"port", display:name } },
  } };
  for (const w of wires("Spray 1 spray into left nasal port gently daily", options)) {
    const rows = importCanonicalCourse(w).stages.flatMap(s => s.administrations);
    const registered = rows.flatMap(r => r.target?.coding?.filter(c => c.system === "urn:locative-matrix") ?? []);
    if (mode === "selected") {
      expect(registered.map(c => c.code)).toEqual(["port"]);
      expect(rows.map(r => [r.amounts?.[0]?.quantity?.value, r.amounts?.[0]?.quantity?.unit])).toEqual([[1,"spray"]]);
      expect(calculateTotalUnits({...week,dosage:w}).totalUnits).toBe(7);
    } else {
      expect(registered).toEqual([]);
      expect(nextDueDosesDetailed(w,week)).toHaveLength(0);
    }
  }
});
it("keeps a signed spray nonexecutable while a separately authored noon capsule remains due", () => {
  for (const w of wires("Do not spray 1 spray into both nostrils gently at 08:00. Take 2 capsules at noon.")) {
    const events = nextDueDosesDetailed(w, week);
    expect(events.map(e=>[e.time.slice(11,16),e.administration.amounts?.[0]?.quantity?.value,
      e.administration.amounts?.[0]?.quantity?.unit])).toEqual(Array(4).fill(["12:00",2,"cap"]));
    expect(calculateTotalUnits({...week,dosage:w}).totalUnits).toBe(14);
  }
});
it("does not create a dose from the actual Site, Manner and Clock alone", () => {
  for (const w of wires("Spray into both nostrils gently at 08:00")) {
    expect(importCanonicalCourse(w).stages.flatMap(s=>s.administrations).every(a=>!a.amounts?.length)).toBe(true);
    expect(nextDueDosesDetailed(w,week)).toHaveLength(0);
  }
});
it("preserves the unsupplemented measured spray's two authored alternative clocks, without scheduling both", () => {
  for (const w of wires("Spray 1 spray into both nostrils at 08:00 or at 20:00")) {
    expect(()=>nextDueDosesDetailed(w,week)).toThrow(expect.objectContaining({code:"alternative-choice-required"}));
    expect(()=>calculateTotalUnits({...week,dosage:w})).toThrow(expect.objectContaining({code:"alternative-choice-required"}));
  }
});
