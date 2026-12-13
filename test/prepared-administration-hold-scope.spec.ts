import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

for (const [word, lemma] of [["hold", "hold"], ["withhold", "withhold-administration"]]) {
  it("keeps the prepared dose on the positive application before a scoped " + word, () => {
    const text = "Pour 2 mL into the palm; mix with water; then apply to the wound once daily; " + word + " if itchy.";
    const p = parseSig(text, { locale: "en" });
    expect(p.meta.canonical.clauses).toHaveLength(1);
    const clause = p.meta.canonical.clauses[0];
    expect(clause.dose).toMatchObject({ value: 2 });
    expect(clause.site?.text).toBe("wound");
    expect(clause.schedule).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(clause.instructionGraph?.actions.map(a => a.predicate.lemma)).toEqual(["pour", "mix", "apply", lemma]);
    expect(clause.instructionGraph?.relations?.some(r => r.kind === "if")).toBe(true);
    for (const row of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const doses = importCanonicalCourse(row).stages.flatMap(stage => stage.administrations);
      expect(doses).toHaveLength(1);
      expect(doses[0].amounts?.[0]?.quantity?.value).toBe(2);
    }
  });
}
