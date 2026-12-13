import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it.each([
  ["en", "Rinse with water before use and apply to the wound after use", "before", "after", "wound"],
  ["th", "ล้างด้วยน้ำก่อนใช้และทาที่แผลหลังใช้", "before", "after", "wound"],
  ["en", "Rinse with water after use and apply to the arm before use", "after", "before", "arm"]
])("retains the separate rinse and application times in %s %s", (locale, source, first, second, target) => {
  const parsed = parseSig(source, { locale: locale === "th" ? "th" : "en" });
  expect(parsed.warnings).toEqual([]);
  for (const value of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
    const { stages } = importCanonicalCourse(JSON.parse(JSON.stringify(value)));
    expect(stages).toHaveLength(1);
    const members = stages[0].administrations;
    expect(members).toHaveLength(1);
    const member = members[0];
    expect(member.method?.text).toBe("Apply");
    expect(member.target?.text).toBe(target);
    expect(member.amounts ?? []).toEqual([]);
    expect(member.schedule?.recurrence?.activityTiming).toMatchObject([{ relation: second }]);
    const graph = member.syntax?.instructionGraph;
    expect(graph?.actions).toMatchObject([{
      predicate: { lemma: "rinse" },
      args: [{ role: "substance", conceptId: "water" }, { role: "activity", relation: first, conceptId: "use" }]
    }]);
    expect(graph?.connectorSpans).toContainEqual(expect.objectContaining({ coordination: "conjunction" }));
    if (locale === "en" && target === "wound")
      expect(graph?.connectorSpans?.map(span => span.text)).toEqual(["and", "to"]);
    for (const { start, end, text } of graph?.connectorSpans ?? [])
      expect(source.slice(start, end)).toBe(text);
  }
});

it.each(["arm", "wound"])("keeps handwashing local to the application to the %s", target => {
  const parsed = parseSig("Wash hands before use and apply to the " + target + " after use");
  expect(parsed.warnings).toEqual([]);
  for (const value of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
    const { stages } = importCanonicalCourse(JSON.parse(JSON.stringify(value)));
    expect(stages).toHaveLength(1);
    expect(stages[0].administrations).toMatchObject([{
      target: { text: target },
      schedule: { recurrence: { activityTiming: [{ relation: "after" }] } },
      syntax: { instructionGraph: { actions: [{
        predicate: { lemma: "wash" },
        args: [{ role: "site", text: "hands" }, { role: "activity", relation: "before" }]
      }] } }
    }]);
  }
});

it("preserves two separately timed medication recipients", () => {
  const parsed = parseSig("Apply to left arm before use and apply to right arm after use");
  for (const value of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
    const { stages } = importCanonicalCourse(JSON.parse(JSON.stringify(value)));
    expect(stages).toHaveLength(1);
    expect(stages[0].administrations).toMatchObject([
      { target: { text: "left arm" }, schedule: { recurrence: { activityTiming: [{ relation: "before" }] } } },
      { target: { text: "right arm" }, schedule: { recurrence: { activityTiming: [{ relation: "after" }] } } }
    ]);
  }
});
