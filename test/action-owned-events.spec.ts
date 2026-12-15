import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

for (const [locale, source, relation] of [
  ["en", "Take Averin before breakfast; take Belora after dinner", "independent"],
  ["th", "กิน Averin ก่อนอาหารเช้า; กิน Belora หลังอาหารเย็น", "independent"],
  ["en", "Take Averin before breakfast or take Belora after dinner", "disjunction"],
  ["en", "Take Averin before breakfast and take Belora after dinner", "conjunction"],
  ["en", "Take Averin before breakfast then take Belora after dinner", "then"]
] as const) {
  it("keeps each object with its own selected event in " + source, () => {
    const parsed = parseSig(source, { locale });
    expect(parsed.meta.leftoverText ?? "").toBe("");
    const course = parsed.meta.canonical.course;
    if (!course) throw new Error("Expected a course with both selected actions");
    for (const wire of [course, parsed.fhir, parsed.fhirNext]) {
      const restored = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
      const administrations = restored.stages.flatMap(stage => stage.administrations);
      const actions = administrations.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
      expect(administrations.every(row => !row.amounts?.length)).toBe(true);
      expect(actions).toMatchObject([
        { args: [{ role: "object", normalized: "averin" }, { role: "time", relation: "before", normalized: "CM" }] },
        { args: [{ role: "object", normalized: "belora" }, { role: "time", relation: "after", normalized: "CV" }] }
      ]);
      if (relation === "disjunction") {
        const first = administrations[0].choice, second = administrations[1].choice;
        expect(first?.groupId).toBeTruthy();
        expect(second?.groupId).toBe(first?.groupId);
        expect(second?.branchId).not.toBe(first?.branchId);
        expect(first?.selectionBehavior ?? "exactly-one").toBe("exactly-one");
        expect(second?.selectionBehavior ?? "exactly-one").toBe("exactly-one");
      } else {
        expect(administrations.every(row => !row.choice)).toBe(true);
        expect(restored.stages).toHaveLength(relation === "then" ? 2 : 1);
      }
    }
  });
}

it("keeps the route of a repeated administration without an object", () => {
  const parsed = parseSig("Take after meals; Take after meals", { locale: "en" });
  expect(parsed.meta.leftoverText ?? "").toBe("");
  expect(parsed.fhir.map(row => row.route?.coding?.[0]?.code)).toEqual(["26643006", "26643006"]);
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.amounts?.length ?? 0).toBe(0);
      expect(row.schedule?.recurrence?.anchors).toEqual(["PC"]);
    }
  }
});

for (const link of [";", "and", "or", "then"] as const) {
  it("keeps multiple independently timed named instructions with " + link, () => {
    const parts = [
      "Take Averin before breakfast", "take Belora after dinner",
      "take Celoran before breakfast", "take Davoran after dinner"
    ];
    const text = parts.join(link === ";" ? "; " : " " + link + " ");
    const parsed = parseSig(text, { locale: "en" });
    expect(parsed.meta.leftoverText ?? "").toBe("");
    for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
      const rows = course.stages.flatMap(stage => stage.administrations);
      expect(rows.every(row => !row.amounts?.length)).toBe(true);
      const objects = rows.flatMap(row => row.syntax?.instructionGraph?.actions?.map(action =>
        action.args.map(arg => arg.normalized)) ?? []);
      expect(objects).toEqual([["averin", "CM"], ["belora", "CV"], ["celoran", "CM"], ["davoran", "CV"]]);
      expect(course.stages).toHaveLength(link === "then" ? parts.length : 1);
      if (link === "or") {
        expect(rows[0].choice?.groupId).toBeTruthy();
        expect(new Set(rows.map(row => row.choice?.groupId)).size).toBe(1);
        expect(new Set(rows.map(row => row.choice?.branchId)).size).toBe(parts.length);
        expect(rows.every(row => (row.choice?.selectionBehavior ?? "exactly-one") === "exactly-one")).toBe(true);
      } else expect(rows.every(row => !row.choice)).toBe(true);
    }
  });
}
