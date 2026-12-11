import { expect, it } from "vitest";
import { AdviceArgumentRole, fromFhir, parseSig } from "../src";
import { parseInstructionGraphExtension } from "../src/instruction-graph-fhir";

const skin = { site: "the skin", relation: "before", activity: "rinsing with water" };
const wound = { site: "the wound", relation: "after", activity: "rinsing with warm water" };

it.each([
  { text: "Clean the skin before rinsing with water and clean the wound after rinsing with warm water.", first: skin, second: wound },
  { text: "Clean the wound after rinsing with warm water and clean the skin before rinsing with water.", first: wound, second: skin }
])("keeps the Site and its own local Activity on each action in $text", ({ text, first, second }) => {
  const parsed = parseSig(text, { locale: "en" });
  const roundTrip = fromFhir(JSON.parse(JSON.stringify(parsed.fhirNext)), { locale: "en" });
  for (const graph of [parsed.meta.canonical.clauses[0].instructionGraph!,
    parseInstructionGraphExtension(parsed.fhir[0].extension)!, roundTrip.meta.canonical.clauses[0].instructionGraph!]) {
    expect(graph.actions).toHaveLength(2);
    for (let i = 0; i < graph.actions.length; i++) {
      const expected = i ? second : first;
      const action = graph.actions[i];
      expect(action.predicate.lemma).toBe("clean");
      expect(action.args.find(arg => arg.role === "site")?.text).toBe(expected.site);
      expect(action.args.find(arg => arg.role === "activity")).toMatchObject({
        relation: expected.relation, text: expected.activity
      });
    }
  }
}, 30000);

it.each([false, true])("keeps the local rinse and its material off the oral dose with competing Site codes (registered Activity %s)", registered => {
  const site = "external intimate area", activity = "rinse with clean water";
  const text = "Clean external intimate area before rinse with clean water then take 1 tablet daily";
  const parsed = parseSig(text, {
    locale: "en",
    siteCodeMap: { [site]: { coding: { system: "urn:clinic", code: "clinic-site", display: site } } },
    instructionConceptMap: {
      [site]: { role: AdviceArgumentRole.Site, code: "preferred", display: site },
      ...registered ? { [activity]: { role: AdviceArgumentRole.Activity, code: "clinic-event", display: activity } } : {}
    }
  });
  const dose = parsed.fhir[0];
  expect(dose.site).toBeUndefined();
  expect(dose.doseAndRate?.[0].doseQuantity?.value).toBe(1);
  expect(dose.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
  const roundTrip = fromFhir(JSON.parse(JSON.stringify(parsed.fhirNext)), { locale: "en" });
  for (const graph of [parsed.meta.canonical.clauses[0].instructionGraph!,
    parseInstructionGraphExtension(dose.extension)!, roundTrip.meta.canonical.clauses[0].instructionGraph!]) {
    expect(graph.actions).toHaveLength(1);
    const action = graph.actions[0];
    expect(action.predicate.lemma).toBe("clean");
    expect(action.args.find(arg => arg.role === "site")).toMatchObject({ text: site, conceptId: "preferred" });
    const rinse = action.args.find(arg => arg.role === "activity");
    expect(rinse).toMatchObject({ text: activity, relation: "before" });
    if (registered) expect(rinse?.conceptId).toBe("clinic-event");
  }
}, 30000);
