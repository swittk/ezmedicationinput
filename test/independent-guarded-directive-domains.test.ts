import { describe, expect, it } from "vitest";
import { AdviceRelation, parseSig } from "../src/index";

describe("Independent guarded directive domains", () => {
  for (const [text, expected] of [[" ", undefined], [" และ", "conjunction"], [" หรือ", "disjunction"]] as const) {
    it("keeps each predicate on its own directive for connector " + (expected ?? "(none)"), () => {
      const result = parseSig("ถ้าระคายเคือง ล้างหน้า หลังเขย่าขวดก่อนใช้" + text +
        "ถ้าผิวแดง ล้างมือ หลังเขย่าขวดก่อนใช้", { locale: "th" });
      const graph = result.meta.canonical!.clauses[0].instructionGraph!;
      expect(graph.actions).toHaveLength(2);
      expect(graph.relations?.filter(r => r.kind === AdviceRelation.If).map(r => [r.text, r.toActionIndex]))
        .toEqual([["ถ้าระคายเคือง", 0], ["ถ้าผิวแดง", 1]]);
      expect(graph.connectorSpans?.find(r => r.coordination)?.coordination).toBe(expected);
      for (const action of graph.actions) {
        const after = action.args.filter(a => a.relation === AdviceRelation.After);
        const before = action.args.filter(a => a.relation === AdviceRelation.Before);
        // The explicit relation can live inside the local Event or as
        // the local Action's second qualifier; neither may move owners.
        expect(after).toHaveLength(1);
        expect(after[0].text + before.map(a => "ก่อน" + a.text).join("")).toBe("เขย่าขวดก่อนใช้");
        for (const arg of after.concat(before))
          expect(arg.span && action.span.start <= arg.span.start && arg.span.end <= action.span.end).toBe(true);
      }
    });
  }
});
