import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, projectCanonicalCourse, toFhirR5Dosages } from "../src";

it.each([" and ", "; ", ". ", ", "])("retains each procedure and its own nested Activity across %j", separator => {
  const item = "Clean clinic demonstration site before rinse with clean water before shake bottle";
  const source = [item, item, item].join(separator) + " then take 1 tablet daily.";
  const coding = { system: "urn:clinic", code: "site-1", display: "Clinic demonstration site" };
  const p = parseSig(source, { locale: "en", siteCodeMap: { "clinic demonstration site": { coding } } });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of [p.meta.canonical.course, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    const [row] = course.stages[0].administrations;
    const graph = row.syntax!.instructionGraph!;
    expect(graph.actions).toHaveLength(3);
    for (let i = 0; i < graph.actions.length; i++) {
      const action = graph.actions[i];
      expect(action.predicate.lemma).toBe("clean");
      expect(action.span.start).toBe(i * (item.length + separator.length));
      expect(action.args).toMatchObject([
        { role: "site", text: "clinic demonstration site", coding },
        { role: "activity", relation: "before", text: "rinse with clean water before shake bottle" }
      ]);
    }
    expect(graph.relations?.some(r => r.kind === "then" && r.administrationTarget)).toBe(true);
    const dosage = projectCanonicalCourse(course).fhir;
    expect(dosage).toHaveLength(1);
    expect(dosage[0].site).toBeUndefined();
    expect(dosage[0].doseAndRate?.[0].doseQuantity?.value).toBe(1);
    expect(dosage[0].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
  }
});

it.each([["or", "disjunction"], ["and", "conjunction"]])("keeps %s between independently guarded procedures with their own materials", (word, relation) => {
  const body = "Rinse with clean water before shake bottle";
  const parsed = parseSig("When redness develops " + body + " " + word + " " + body);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const rows = importCanonicalCourse(structuredClone(wire)).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const graph = rows[0].syntax!.instructionGraph!;
    expect(graph.actions).toHaveLength(2);
    for (const action of graph.actions) {
      expect(action.predicate.lemma).toBe("rinse");
      expect(action.args).toMatchObject([{ role: "substance", text: "clean water" },
        { role: "activity", text: "shake bottle" }]);
    }
    expect(graph.relations).toMatchObject([{ kind: "when", condition: { text: "redness develops" } },
      { kind: "when", condition: { text: "redness develops" } }]);
    expect(graph.connectorSpans).toMatchObject([{ coordination: relation,
      actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 } }]);
  }
});
