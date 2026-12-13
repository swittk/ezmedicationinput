import { expect, it } from "vitest";
import { parseSig } from "../src";

it("keeps the rinse indication local when later measured phases reuse its proof", () => {
  const source = "If itching, rinse the mouth with water; then apply 2 mL to the wound twice daily; " +
    "then apply 3 mL to the wound twice daily; then apply 4 mL to the wound twice daily.";
  const { clauses } = parseSig(source).meta.canonical;
  expect(clauses.map(clause => clause.dose?.value)).toEqual([2, 3, 4]);
  for (const clause of clauses) {
    expect(clause.schedule).toMatchObject({ frequency: 2, periodUnit: "d" });
    expect(clause.leftovers ?? []).toEqual([]);
  }
  const [first, ...later] = clauses, graph = first.instructionGraph!;
  const condition = graph.relations?.find(relation => relation.kind === "if");
  expect(condition?.condition).toMatchObject({ normalized: "Itching" });
  expect(graph.actions[condition!.toActionIndex!]?.predicate.lemma).toBe("rinse");
  for (const clause of later)
    expect(clause.instructionGraph?.relations?.some(relation => relation.kind === "if")).not.toBe(true);
});
