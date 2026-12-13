import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it("keeps the selected phase order and local condition through both FHIR exports", () => {
  const quantities = [2, 3, 4, 5, 6, 7, 8];
  const source = "If itching, rinse the mouth with water" +
    quantities.map(amount => "; then apply " + amount + " mL to the wound twice daily").join("") + ".";
  const parsed = parseSig(source, { locale: "en" });
  for (const record of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const stages = importCanonicalCourse(record).stages;
    expect(stages).toHaveLength(quantities.length);
    for (let i = 0; i < stages.length; i++) {
      const [dose] = stages[i].administrations;
      expect(stages[i].administrations).toHaveLength(1);
      expect(dose.amounts?.[0].quantity).toMatchObject({ value: quantities[i], unit: "mL" });
      expect(dose.schedule?.recurrence).toMatchObject({ frequency: 2, periodUnit: "d" });
      const condition = dose.syntax?.instructionGraph?.relations?.find(relation => relation.kind === "if");
      if (i === 0) {
        expect(condition?.condition).toMatchObject({ normalized: "Itching" });
        expect(dose.syntax?.instructionGraph?.actions[condition!.toActionIndex!]?.predicate.lemma).toBe("rinse");
      } else expect(condition).toBeUndefined();
    }
  }
});
