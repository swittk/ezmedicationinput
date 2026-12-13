import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

for (const [locale, source, relation] of [
  ["en", "Take Averin before breakfast; take Belora after dinner", "then"],
  ["th", "กิน Averin ก่อนอาหารเช้า; กิน Belora หลังอาหารเย็น", "then"],
  ["en", "Take Averin before breakfast or take Belora after dinner", "disjunction"],
  ["en", "Take Averin before breakfast and take Belora after dinner", "conjunction"],
  ["en", "Take Averin before breakfast then take Belora after dinner", "then"]
] as const) {
  it("keeps each object with its own selected event in " + source, () => {
    const parsed = parseSig(source, { locale });
    const course = parsed.meta.canonical.course;
    if (!course) throw new Error("Expected a course with both selected actions");
    for (const input of [course, parsed.fhir, parsed.fhirNext]) {
      const graph = importCanonicalCourse(input).stages[0].administrations[0].syntax?.instructionGraph;
      expect(graph?.actions).toMatchObject([
        { args: [{ role: "object", normalized: "averin" }, { role: "time", relation: "before", normalized: "CM" }] },
        { args: [{ role: "object", normalized: "belora" }, { role: "time", relation: "after", normalized: "CV" }] }
      ]);
      if (relation === "then") {
        expect(graph?.relations).toMatchObject([{ kind: "then", fromActionIndex: 0, toActionIndex: 1 }]);
      } else {
        expect(graph?.connectorSpans).toMatchObject([{
          coordination: relation, actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
        }]);
      }
    }
  });
}

it("keeps the route of a repeated administration without an object", () => {
  const parsed = parseSig("Take after meals; Take after meals", { locale: "en" });
  expect(parsed.fhir.map(row => row.route?.coding?.[0]?.code)).toEqual(["26643006", "26643006"]);
});
