import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";
import { parseClauseSign } from "../src/parser";

describe("action alternatives after a PRN indication", () => {
  const cases = [
    ["as needed for headache", "headache", "call your doctor", "call"],
    ["PRN nausea", "nausea", "call your doctor", "call"],
    ["PRN nausea", "nausea", "seek medical attention", "consult"]
  ] as const;
  for (const [lead, reason, advice, lemma] of cases) {
    it("keeps " + lead + " separate from or " + advice, () => {
      const source = "Take 1 tablet " + lead + " or " + advice + " if symptoms persist";
      const parsed = parseSig(source);
      const sign = parseClauseSign(source);
      expect(sign.synsem.valence.instructionActions?.map(frame => frame.predicate.lemma))
        .toEqual(["take", lemma]);
      const start = source.indexOf(" or ") + 1;
      expect(sign.synsem.valence.prn?.sourceRange).toEqual({ start: 14, end: start - 1 });
      for (const value of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
        const input = JSON.parse(JSON.stringify(value));
        const course = importCanonicalCourse(input);
        expect(course.stages.map(stage => stage.administrations.length)).toEqual([1]);
        const member = course.stages[0].administrations[0];
        expect(member.asNeeded).toBe(true);
        expect(member.syntax?.prn?.reason?.text).toBe(reason);
        expect(member.amounts).toHaveLength(1);
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        const graph = member.syntax?.instructionGraph;
        expect(graph?.connectorSpans).toEqual([{ start, end: start + 2, text: "or", coordination: "disjunction" }]);
        expect(graph?.actions.map(frame => frame.sourceText)).toEqual([advice]);
        expect(graph?.relations).toHaveLength(1);
        expect(graph?.relations?.[0]).toMatchObject({ kind: "if", toActionIndex: 0,
          condition: { text: "symptoms persist" } });
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(en).toContain(reason + " or ");
        expect(en).not.toContain("then");
        expect(th).toContain("หรือ");
        expect(th).not.toContain("จากนั้น");
        expect(nextDueDoses(input, { timeZone: "UTC", orderedAt: "2027-01-01T00:00:00Z",
          from: "2027-01-01T00:00:00Z", limit: 2 })).toEqual([]);
      }
    });
  }
});
