import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

for (const [position, anchor] of [["at bedtime", "HS"], ["after dinner", "PCV"]] as const) {
  it("keeps the original amount, named event and stated PRN reason " + position, () => {
    const parsed = parseSig("Take 1 tablet " + position + " as needed for pain", { locale: "en" });
    expect(parsed.meta.leftoverText ?? "").toBe("");
    expect(parsed.fhir).toHaveLength(1);
    expect(parsed.fhir[0].asNeededFor?.[0]?.text).toBe("pain");
    for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
      const rows = course.stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].method?.text).toBe("Take");
      expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[0].asNeeded).toBe(true);
      expect(rows[0].schedule?.recurrence?.anchors).toEqual([anchor]);
    }
  });
}
