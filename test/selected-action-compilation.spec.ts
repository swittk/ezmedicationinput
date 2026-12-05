import { describe, expect, it } from "vitest";
import { parseSig, formatSig } from "../src/index";
import { parseClauseSign } from "../src/parser";
import { parseInstructionActionProgram } from "../src/instruction-action-parser";
import { buildInstructionGraph, realizeInstructionAction } from "../src/instruction-graph";
import { AdviceArgumentRole, AdvicePolarity, AdviceRelation, type CanonicalSigClause } from "../src/types";

function sourceClause(source: string, start = 0): CanonicalSigClause {
  return {
    kind: "administration", rawText: source,
    raw: { start: 0, end: source.length, text: source },
    leftovers: [], confidence: 1,
    evidence: [{ rule: "selected.workflow", lexicalCategory: "workflow",
      spans: [{ start, end: source.length, text: source.slice(start) }] }]
  };
}

describe("selected action compilation", () => {
  it("retains unselected source without interpreting familiar words as commands", () => {
    const source = "Do not crush or chew";
    const graph = buildInstructionGraph(source, sourceClause(source), undefined, undefined, { frames: [] })!;
    expect(graph.actions).toEqual([]);
    expect(graph.opaqueSpans?.map(span => span.text)).toEqual([source]);
    expect(graph.sourceText).toBe(source);
  });

  it("keeps a selected complete route nominal from donating an embedded action head", () => {
    const parsed = parseSig("for ophthalmic use");
    expect(parsed.meta.canonical.clauses[0].route?.code).toBe("54485002");
    expect(parsed.meta.canonical.clauses[0].instructionGraph?.actions ?? []).toEqual([]);
    expect(parsed.longText).not.toMatch(/\bUse\./u);
    expect(parsed.meta.canonical.clauses[0].evidence).toContainEqual(expect.objectContaining({
      lexicalCategory: "route",
      spans: [expect.objectContaining({ text: "for ophthalmic use" })]
    }));
  });

  it("retains the selected shared negation when downstream evidence starts inside its daughter", () => {
    const source = "Do not crush or chew";
    const program = parseInstructionActionProgram(source);
    const graph = buildInstructionGraph(source, sourceClause(source, source.indexOf("chew")),
      undefined, undefined, program)!;
    expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["crush", "chew"]);
    expect(graph.actions.every(action => action.polarity === AdvicePolarity.Negate)).toBe(true);
    expect(graph.actions[1].polaritySource).toBe("shared");
  });

  it.each([
    "Take 1 tablet daily; do not crush or chew",
    "Take 1 tablet daily; do not chew or crush"
  ])("keeps the administration and both prohibitions independent: %s", source => {
    const parsed = parseSig(source);
    expect(parsed.fhir).toHaveLength(1);
    expect(parsed.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    expect(parsed.fhir[0].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    const actions = parsed.meta.canonical.clauses.flatMap(clause => clause.instructionGraph?.actions ?? []);
    const warnings = actions.filter(action => action.predicate.lemma === "chew" || action.predicate.lemma === "crush");
    expect(warnings).toHaveLength(2);
    expect(warnings.every(action => action.polarity === AdvicePolarity.Negate)).toBe(true);
  });
});


describe("selected action argument attachment", () => {
  it("keeps an explicit locative target independent of a same-spelling clock governor", () => {
    for (const source of ["Apply cream on left forearm", "Apply cream on left forearm at 08:00"]) {
      const action = parseInstructionActionProgram(source).frames[0];
      const site = action.args.find(argument => argument.role === AdviceArgumentRole.Site);
      expect(site?.relation).toBe(AdviceRelation.On);
      expect(site?.text).toContain("left forearm");
      if (source.endsWith("08:00")) expect(action.args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Time, relation: AdviceRelation.On, normalized: "08:00:00"
      }));
    }
  });

  it("does not transfer a clock governor onto the direct target of washing", () => {
    const action = parseInstructionActionProgram("Wash hands at 08:00").frames[0];
    expect(action.args.find(argument => argument.role === AdviceArgumentRole.Site)?.relation).toBeUndefined();
    expect(action.args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Time, relation: AdviceRelation.On, normalized: "08:00:00"
    }));
    expect(realizeInstructionAction(action, "en")).toBe("Wash hands at 08:00:00");
  });

  it("keeps both participants of a preposed contact prohibition even with an unregistered target", () => {
    const action = parseInstructionActionProgram("ห้ามให้ปลายหลอดสัมผัสดวงตา").frames[0];
    expect(action.polarity).toBe(AdvicePolarity.Negate);
    expect(action.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Theme, conceptId: "tube-tip" }));
    expect(action.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Object, text: "ดวงตา", relation: AdviceRelation.To }));
    expect(realizeInstructionAction(action, "en")).toContain("ดวงตา");
  });
});


describe("selected administration and event daughters", () => {
  it("discharges a repeated head's provisional nominal through its selected exact schedule", () => {
    const source = "Take 1 tablet three times daily; take 1 hour before or 2 hours after meals";
    const sign = parseClauseSign(source)!;
    expect(sign.synsem.head.method?.sourceRanges).toEqual([{ start: 0, end: 4 }, { start: 33, end: 37 }]);
    expect(sign.synsem.cont.eventSelections).toContainEqual(expect.objectContaining({
      representation: "schedule", source: { start: 38, end: source.length }
    }));
    const repeated = sign.synsem.valence.instructionActions?.find(frame => frame.span.start === 33);
    expect(repeated).toMatchObject({ sourceText: source.slice(33), span: { start: 33, end: source.length }, args: [] });
    expect(sign.synsem.head.dose).toMatchObject({ value: 1, unit: "tab" });
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toContain("1 hour before meals");
      expect(text).toContain("2 hours after meals");
      expect(text).not.toMatch(/Take 1 hour before or|Take[.]/u);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});
