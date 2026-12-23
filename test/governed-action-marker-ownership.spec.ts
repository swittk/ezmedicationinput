import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const query = { from: "2026-01-05T00:00:00Z", orderedAt: "2026-01-05T00:00:00Z", timeZone: "UTC",
  durationValue: 2, durationUnit: "d" as const, limit: 2 };
const wires = (p: ReturnType<typeof parseSig>) => [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)];

it("retains the negative Activity without transferring its force or dose to the separately measured peer", () => {
  const initial = parseSig("Do not take without eating and take 2 tablets at 20:00");
  const labels = new Set<string>();
  for (const w of wires(initial)) for (const locale of ["en", "th"] as const)
    labels.add(formatSig(structuredClone(w), "long", { locale, realizationMode: "normalized" }));
  for (const p of [initial, ...Array.from(labels, text => parseSig(text))]) for (const w of wires(p)) {
    const rows = importCanonicalCourse(w).stages.flatMap(stage => stage.administrations);
    const warning = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []).find(a => a.polarity === "negate");
    expect(warning?.args).toContainEqual(expect.objectContaining({ role: "activity", relation: "without" }));
    expect(rows.flatMap(row => row.amounts ?? []).map(a => [a.quantity.value, a.quantity.unit])).toEqual([[2,"tab"]]);
    expect(nextDueDoses(w, query).map(t => t.slice(11,16))).toEqual(["20:00","20:00"]);
    expect(calculateTotalUnits({ ...query, dosage: w }).totalUnits).toBe(4);
  }
});
