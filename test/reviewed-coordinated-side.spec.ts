import { describe, expect, it } from "vitest";
import { fromFhirDosage, parseSig } from "../src/index";
import { conditionToR6 } from "../src/dosage-course";
import { AdviceArgumentRole } from "../src/types";

const administrations = (source: string) => parseSig(source).items.map(item =>
  [item.fhir.doseAndRate?.[0]?.doseQuantity?.value, item.fhir.site?.text]);

describe("a coordinated amount keeps its own side", () => {
  it.each([
    "Instill 1 drop in the left eye and 2 drops in the right daily",
    "Instill 1 drop in the left eye and in the right 2 drops daily",
    "1 drop left eye and 2 drops right daily",
    "1 drop in left eye and 2 drops in the right at bedtime"
  ])("targets the right eye in %s", source => {
    expect(administrations(source)).toEqual([[1, "left eye"], [2, "right eye"]]);
  });

  it("targets the left eye after a right eye", () => {
    expect(administrations("Instill 2 drops in the right eye and 1 drop in the left daily"))
      .toEqual([[2, "right eye"], [1, "left eye"]]);
  });

  it("targets the other nostril", () => {
    expect(administrations("1 spray in the left nostril and 2 sprays in the right daily"))
      .toEqual([[1, "left nostril"], [2, "right nostril"]]);
  });

  it("does not read a timing intensifier as the other side", () => {
    expect(administrations("1 drop left eye and 2 drops right after shower"))
      .toEqual([[1, "left eye"], [2, "left eye"]]);
  });
});

describe("unresolved timing with a named exception", () => {
  it("keeps the provisional daily cadence", () => {
    const clause = parseSig("Take 1 tablet every day 30 minutes before breakfast with milk except the morning dose", {
      instructionConceptMap: { "breakfast with milk": {
        code: "qualified-meal", display: "breakfast with milk", role: AdviceArgumentRole.MealState
      } }
    }).meta.canonical.clauses[0];
    expect(clause.schedule).toBeUndefined();
    expect(clause.provisionalSchedule).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
  });
});

describe("a negative finding with authored absence wording", () => {
  it.each(["absence of fever", "lack of fever", "without fever", "in the absence of fever"])(
    "negates %s only once", text => {
      const condition = conditionToR6({ kind: "state", name: "fever", expected: false, text,
        finding: { system: "http://snomed.info/sct", code: "386661006", display: "Fever" } });
      const result = fromFhirDosage({ doseAndRate: [{ doseQuantity: { value: 1, unit: "tablet" } }],
        condition: [condition] } as Parameters<typeof fromFhirDosage>[0]);
      expect(result.longText).toBe("Use 1 tablet only if not fever.");
    });
});
