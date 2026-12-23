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

it("keeps each measured host's time and each coordinated instruction's own Site and Activity", () => {
  for (const [host, unit, target, clock] of [
    ["Take 1 tablet at noon", "tab", undefined, "12:00"],
    ["Instill 1 drop in the left eye at bedtime", "drop", "1290031003", "22:00"],
    ["Apply 1 g to the cheek at noon", "g", "60819002", "12:00"]
  ] as const) {
    const first = parseSig(host + ". Avoid eyes and wash hands after use.");
    const readings = [first];
    for (const locale of ["en", "th"] as const) {
      const seen = new Set<string>();
      for (const w of wires(first)) {
        const text = formatSig(structuredClone(w), "long", { locale, realizationMode: "normalized" });
        if (!seen.has(text)) { seen.add(text); readings.push(parseSig(text, { locale })); }
      }
    }
    for (const reading of readings) for (const wire of wires(reading)) {
      const dosage = structuredClone(wire);
      const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      const doses = members.flatMap(row => (row.amounts ?? []).map(a => [a.quantity.value, a.quantity.unit, row.target?.coding?.[0].code]));
      expect(doses).toEqual([[1, unit, target]]);
      const actions = members.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
      const eye = actions.find(a => a.predicate.lemma === "avoid"), hand = actions.find(a => a.predicate.lemma === "wash");
      expect(eye?.args).toContainEqual(expect.objectContaining({ role: "site", coding: expect.objectContaining({code:"81745001"}) }));
      expect(hand?.args).toContainEqual(expect.objectContaining({ role: "activity", relation: "after", conceptId: "use" }));
      expect(nextDueDoses(dosage, query).map(t => t.slice(11,16))).toEqual([clock, clock]);
      expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(2);
    }
  }
});
