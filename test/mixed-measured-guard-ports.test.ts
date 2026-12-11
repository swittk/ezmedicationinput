import { describe, expect, it } from "vitest";
import { AdviceRelation, parseSig } from "../src/index";
describe("Independent procedure and measured guard ports", () => {
  for (const [connector, relation] of [["และ", "conjunction"], ["หรือ", "disjunction"]] as const) {
    it("does not donate a measured dose to the earlier guarded procedure", () => {
      const input = "ถ้าระคายเคือง ล้างหน้า หลังเขย่าขวดก่อนใช้ " + connector +
        "ถ้าปวด กิน 1 เม็ด ทุก 4 ชั่วโมง";
      const result = parseSig(input, { locale: "th" });
      const clause = result.meta.canonical!.clauses[0], graph = clause.instructionGraph!;
      expect(graph.actions.map(a => a.predicate.semanticClass)).toEqual(["cleanse", "administration"]);
      expect(graph.relations?.filter(r => r.kind === AdviceRelation.If).map(r => [r.text, r.toActionIndex]))
        .toEqual([["ถ้าระคายเคือง", 0]]);
      expect(graph.connectorSpans?.find(e => e.coordination)?.coordination).toBe(relation);
      expect(result.fhir[0].doseAndRate?.[0].doseQuantity?.value).toBe(1);
      expect(result.fhir[0].timing?.repeat?.period).toBe(4);
      expect(result.fhir[0].timing?.repeat?.periodUnit).toBe("h");
      expect(result.longText).toContain("เมื่อปวด");
    });
  }
});