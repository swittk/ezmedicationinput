import { expect, it } from "vitest";
import { AdviceArgumentRole, importCanonicalCourse, parseSig } from "../src";

it.each([
  ["", []],
  ["Take 1 tablet daily. ", [1]],
  ["1 tab PO QAM x7d; 2 tabs PO HS x7d. ", [1, 2]]
] as const)("keeps the stated Amount inside its advice scope: %j", (prefix, expected) => {
  const source = prefix + "If you miss a dose, take one tablet" + (prefix ? "." : "");
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const members = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages.flatMap(s => s.administrations);
    expect(members.flatMap(member => (member.amounts ?? []).map(value => value.quantity?.value))).toEqual(expected);
    expect(members.every(member => !member.asNeeded)).toBe(true);
    const scopes = members.flatMap(member => {
      const graph = member.syntax?.instructionGraph;
      return graph?.relations?.filter(relation => relation.kind === "if").map(relation => ({
        condition: relation.condition, action: graph.actions[relation.toActionIndex]
      })) ?? [];
    });
    expect(scopes).toMatchObject([{
      condition: { conceptId: "missed-medication-dose" },
      action: { predicate: { lemma: "take" }, args: [{ role: "amount", quantity: { value: 1, unit: "tab" } }] }
    }]);
  }
});

it("uses the declared role of a provider's medication occurrence", () => {
  const source = "If the clinic records an omitted infusion, take one tablet";
  const parsed = parseSig(source, { instructionConceptMap: {
    "the clinic records an omitted infusion": {
      code: "clinic-omitted-infusion", role: AdviceArgumentRole.Condition, conditionDomain: "medication-occurrence",
      coding: { system: "urn:test:clinical-situations", code: "omitted-infusion" }
    }
  } });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const members = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages.flatMap(s => s.administrations);
    expect(members.some(member => member.amounts?.length || member.asNeeded)).toBe(false);
    const scoped = members.flatMap(member => {
      const graph = member.syntax?.instructionGraph;
      return graph?.relations?.filter(relation => relation.kind === "if").map(relation => ({
        condition: relation.condition, action: graph.actions[relation.toActionIndex]
      })) ?? [];
    });
    expect(scoped).toMatchObject([{
      condition: { conceptId: "clinic-omitted-infusion" },
      action: { predicate: { lemma: "take" }, args: [{ role: "amount", quantity: { value: 1, unit: "tab" } }] }
    }]);
  }
});
