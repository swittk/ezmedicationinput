import { selectedActionOrigin } from "../src/action-origin";
import { selectedInstructionActions } from "../src/hpsg/instruction-relations";
import { selectedUtteranceClauseSigns } from "../src/hpsg/utterance-model";
import { HPSG_TYPE_SYSTEM, validateFeatureStructure, type HpsgFeatureNode } from "../src/hpsg/type-system";
import { describe, expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, parseSig, formatSig, importCanonicalCourse, nextDueDosesDetailed,
  parseInstructionActions, toFhirR5Dosages } from "../src/index";
import { parseClauseSign } from "../src/parser";
import { parseInstructionActionProgram } from "../src/parser";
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
    const graph = buildInstructionGraph(source, sourceClause(source), undefined, undefined, { frames: [] }, {})!;
    expect(graph.actions).toEqual([]);
    expect(graph.opaqueSpans?.map(span => span.text)).toEqual([source]);
    expect(graph.sourceText).toBe(source);
  });

  it("keeps dose selection in the grammar when lowering a complete action", () => {
    const source = "Gargle 15 mL";
    const selected = parseClauseSign(source)!;
    expect(selected.synsem.head.dose).toMatchObject({ value: 15, unit: "mL" });
    const parsed = parseSig(source);
    expect(parsed.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 15, unit: "mL" });

    // A graph input without the selected dose cannot manufacture one from
    // the action's measured complement or reselect the primary owner.
    const clause = sourceClause(source);
    const program = parseInstructionActionProgram(source);
    const before = JSON.stringify(program);
    const graph = buildInstructionGraph(source, clause, undefined, undefined, program, {})!;
    expect(clause.dose).toBeUndefined();
    expect(graph.primaryAdministrationSpan).toBeUndefined();
    expect(graph.actions[0].args).toContainEqual(expect.objectContaining({
      role: AdviceArgumentRole.Amount, quantity: { value: 15, unit: "mL" }
    }));
    expect(JSON.stringify(program)).toBe(before);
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
    const candidates = parseInstructionActionProgram(source);
    expect(candidates.frames.map(frame => frame.polarity)).toEqual([AdvicePolarity.Negate, AdvicePolarity.Negate]);
    const sign = parseClauseSign(source)!;
    const program = { frames: selectedInstructionActions(sign.synsem) };
    expect(selectedActionOrigin(program.frames[1]).polarity).toBeUndefined();
    const graph = buildInstructionGraph(source, sourceClause(source, source.indexOf("chew")),
      undefined, undefined, program, { relations: sign.synsem.cont.instructionRelations })!;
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


describe("selected action relation construction", () => {
  it("selects THEN with two actual action daughters before graph compilation", () => {
    const source = "Wash hands, then cover wound.";
    const selected = parseClauseSign(source)!;
    expect(selected.synsem.cont.instructionRelations).toContainEqual(expect.objectContaining({
      kind: AdviceRelation.Then,
      from: expect.objectContaining({ action: expect.objectContaining({ predicate: expect.objectContaining({ lemma: "wash" }) }) }),
      to: expect.objectContaining({ action: expect.objectContaining({ predicate: expect.objectContaining({ lemma: "cover" }) }) })
    }));
    expect(validateFeatureStructure(selected.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
    const content = ((selected.fs.features.SYNSEM as HpsgFeatureNode).features.CONT as HpsgFeatureNode).features;
    expect(content.INSTRUCTION_RELATIONS).toBeDefined();
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input)!;
      const graph = course.stages[0].administrations[0].syntax.instructionGraph!;
      expect(graph.relations).toContainEqual(expect.objectContaining({
        kind: AdviceRelation.Then, fromActionIndex: 0, toActionIndex: 1
      }));
      expect(formatSig(input, "long", { locale: "en" })).toMatch(/wash (?:the )?hands.*then cover/iu);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([AdviceRelation.Before, AdviceRelation.After])(
    "selects %s to a dose-led administration without inventing an action", relation => {
      const source = `Wash hands ${relation} 1 drop OD BID`;
      const selected = parseClauseSign(source)!;
      expect(selected.synsem.cont.instructionRelations).toContainEqual(expect.objectContaining({
        kind: relation,
        from: expect.objectContaining({ action: expect.objectContaining({ predicate: expect.objectContaining({ lemma: "wash" }) }) }),
        to: expect.objectContaining({ administration: true })
      }));
      expect(selected.synsem.head.dose).toMatchObject({ value: 1, unit: "drop" });
      const parsed = parseSig(source);
      expect(parsed.meta.canonical.clauses[0].instructionGraph?.relations).toContainEqual(expect.objectContaining({
        kind: relation, toActionIndex: 0
      }));
    }
  );

  it("does not interpret a source gap when no selected relation was supplied", () => {
    const source = "Wash hands, then cover wound.";
    const program = parseInstructionActionProgram(source);
    const graph = buildInstructionGraph(source, sourceClause(source), undefined, undefined, program, {})!;
    expect(graph.actions.map(frame => frame.predicate.lemma)).toEqual(["wash", "cover"]);
    expect(graph.relations).toBeUndefined();
  });
});


describe("selected complement mother ownership", () => {
  function selectedMother(source: string) {
    const root = parseClauseSign(source)!;
    const clauses = selectedUtteranceClauseSigns(root) ?? [root];
    expect(clauses).toHaveLength(1);
    expect(root.tokens[0].sourceStart).toBe(0);
    expect(root.tokens[root.tokens.length - 1].sourceEnd).toBe(source.length);
    expect(validateFeatureStructure(root.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
    return clauses[0];
  }
  function nodes(root: HpsgFeatureNode): HpsgFeatureNode[] {
    const result: HpsgFeatureNode[] = [], seen = new Set<HpsgFeatureNode>(), pending = [root];
    while (pending.length) {
      const node = pending.pop()!;
      if (seen.has(node)) continue;
      seen.add(node); result.push(node);
      for (const name of Object.keys(node.features)) {
        const value = node.features[name];
        if (value.kind === "node") pending.push(value);
      }
    }
    return result;
  }
  function atom(node: HpsgFeatureNode, name: string): unknown {
    const value = node.features[name]; return value?.kind === "atom" ? value.value : undefined;
  }
  function selectedActions(sign: ReturnType<typeof parseClauseSign>): HpsgFeatureNode[] {
    const synsem = sign!.fs.features.SYNSEM as HpsgFeatureNode;
    const valence = synsem.features.VALENCE as HpsgFeatureNode;
    return nodes(valence.features.ACTIONS as HpsgFeatureNode).filter(node => node.type === "selected-action-feature");
  }

  it("binds an actual support head and condition to the selected measured administration", () => {
    const source = "Take 2 tablets orally three times daily. ใช้เฉพาะวันที่มีประจำเดือนมามาก";
    const sign = selectedMother(source);
    const support = sign.synsem.valence.instructionSupports![0];
    expect(support.frame.predicate.lemma).toBe("use");
    expect(support.condition?.predicate).toMatchObject({ kind: "state", finding: { code: "386692008" } });
    expect(support.administration).toBe(selectedActionOrigin(sign.synsem.head.dose!.actionBinding!.frame));
    expect(sign.synsem.valence.instructionActions!.map(frame => frame.predicate.lemma)).toEqual(["take"]);
    expect(selectedInstructionActions(sign.synsem).map(frame => frame.predicate.lemma)).toEqual(["take"]);
    expect(support.frame.args.map(argument => argument.role)).toEqual([AdviceArgumentRole.Object, AdviceArgumentRole.Object]);
    expect(selectedActions(sign).map(frame => atom(frame, "PREDICATE"))).toEqual(["take"]);
    const complements = nodes(sign.fs).filter(node => node.type === "instruction-complement-feature" && atom(node, "KIND") === "support");
    expect(complements.some(node => !node.features.CONDITION && !node.features.ADMINISTRATION)).toBe(true);
    expect(complements.some(node => node.features.CONDITION && node.features.ADMINISTRATION)).toBe(true);
    expect(validateFeatureStructure(sign.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
  });

  it.each(["After 6 hours, take 1 tablet", "After 6 hours, take 1 tablet as needed for pain"])(
    "selects the relative interval in the mother feature graph without editing its authored action: %s", source => {
      const sign = selectedMother(source);
      const frame = sign.synsem.valence.instructionActions![0];
      expect(frame.args.map(argument => argument.role)).toEqual([AdviceArgumentRole.Amount]);
      const origin = selectedActionOrigin(frame);
      expect(origin.span).toEqual({ start: 15, end: 28 });
      expect(origin.args).toEqual([expect.objectContaining({
        role: AdviceArgumentRole.Amount, quantity: { value: 1, unit: "tab" },
        span: { start: 20, end: 28 }
      })]);
      expect(frame.args[0]).toBe(origin.args[0]);
      expect(sign.synsem.head.schedule).toMatchObject({ administrationOffsetMinutes: 360,
        relativeAdministrationInterval: { value: 6, unit: "h" } });
      expect(sign.synsem.valence.relativeInterval).toBeUndefined();
      const argumentsInMother = selectedActions(sign).map(frame => nodes(frame.features.ARGUMENTS as HpsgFeatureNode)
        .filter(node => node.type === "action-argument-feature").map(node => atom(node, "ROLE")));
      expect(argumentsInMother).toEqual([[AdviceArgumentRole.Amount]]);
      expect(nodes(sign.fs).some(node => node.type === "instruction-complement-feature" &&
        atom(node, "KIND") === "relative-interval" && atom(node, "RELATION") === AdviceRelation.After &&
        atom(node, "SOURCE_START") === 0 && atom(node, "SOURCE_END") === 13)).toBe(true);
      expect(validateFeatureStructure(sign.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
    }
  );

  it("records repeated-meal refinement in the selected mother before projection", () => {
    const source = "Take 1 tablet twice daily after breakfast and dinner. กินหลังอาหารทันที";
    const sign = selectedMother(source);
    const start = source.indexOf("กิน");
    const frame = sign.synsem.valence.instructionActions!.find(value => selectedActionOrigin(value).span.start === start)!;
    expect(frame.args).toEqual([]);
    expect(selectedActionOrigin(frame).args.map(argument => argument.role)).toEqual([AdviceArgumentRole.Time, AdviceArgumentRole.Time]);
    expect(sign.synsem.cont.eventSelections!.find(event => event.administration?.refines)?.owner).toBe(frame);
    expect(sign.synsem.valence.instructionDirectives!.find(directive =>
      selectedActionOrigin(directive.frame) === selectedActionOrigin(frame))?.frame).toBe(frame);
    expect(sign.synsem.head.schedule).toMatchObject({ when: ["PCM", "PCV"], offset: 0 });
    const selected = selectedActions(sign).find(node => atom(node, "SOURCE_START") === start)!;
    expect(nodes(selected.features.ARGUMENTS as HpsgFeatureNode).filter(node => node.type === "action-argument-feature")).toEqual([]);
    expect(nodes(sign.fs).some(node => node.type === "selected-action-feature" && atom(node, "SOURCE_START") === start &&
      nodes(node.features.ARGUMENTS as HpsgFeatureNode).some(argument => atom(argument, "ROLE") === AdviceArgumentRole.Time))).toBe(true);
    expect(validateFeatureStructure(sign.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
  });

  it("selects the complete independent head's manner while retaining the primary administration", () => {
    const source = "Take 1 tablet BID; swallow whole with a full glass of warm water";
    const parsed = parseSig(source), r6 = structuredClone(parsed.fhirNext);
    const query = {
      from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 4,
      frequencyDefaults: { byCode: { BID: ["08:00", "20:00"] }, byFrequency: { "freq:2/d": ["08:00", "20:00"] } }
    };
    for (const wire of [structuredClone(parsed.meta.canonical.course!), structuredClone(parsed.fhir),
      r6, structuredClone(toFhirR5Dosages(r6))]) {
      const course = importCanonicalCourse(wire);
      const members = course.stages.flatMap(stage => stage.administrations);
      const measured = members.filter(member => member.amounts?.length);
      expect(measured).toHaveLength(1);
      expect(measured[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(measured[0].schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      expect(actions).toMatchObject([{
        predicate: { lemma: "swallow" }, sourceText: "swallow whole with a full glass of warm water",
        args: [{ role: AdviceArgumentRole.Manner, text: "whole" },
          { role: AdviceArgumentRole.Object, text: "a full glass of warm water", relation: AdviceRelation.With }]
      }]);
      expect(actions[0].polarity).not.toBe(AdvicePolarity.Negate);
      expect(nextDueDosesDetailed(wire, query).map(dose => [dose.time.slice(11, 16), dose.administration.amounts?.[0].quantity?.value]))
        .toEqual([["08:00", 1], ["20:00", 1], ["08:00", 1], ["20:00", 1]]);
      expect(calculateTotalUnits({ dosage: wire, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 4, unit: "tab" });
      expect(formatSig(wire, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("Swallow whole with a full glass of warm water.");
      expect(course.instruction).toBe(source);
    }
    expect(parseInstructionActions("Rub gently")).toMatchObject([{
      predicate: { lemma: "rub" }, args: [{ role: AdviceArgumentRole.Manner, text: "gently" }]
    }]);
  });
});


describe("selected directive and nested action API", () => {
  it("shares only the selected directive and keeps a preposed modifier local", () => {
    const source = "Do not chew or immediately swallow the tablet";
    const candidates = parseInstructionActionProgram(source).frames;
    expect(candidates.map(frame => frame.polarity)).toEqual([AdvicePolarity.Negate, AdvicePolarity.Negate]);
    const sign = parseClauseSign(source)!;
    const actions = selectedInstructionActions(sign.synsem);
    expect(actions.map(frame => selectedActionOrigin(frame).polarity)).toEqual([AdvicePolarity.Negate, undefined]);
    expect(actions.map(frame => frame.polarity)).toEqual([AdvicePolarity.Negate, AdvicePolarity.Negate]);
    expect(actions[0].args.some(argument => argument.conceptId === "immediacy")).toBe(false);
    expect(actions[1].args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Time, conceptId: "immediacy" }));
    expect(sign.synsem.valence.instructionCoordinations).toHaveLength(1);
    expect(validateFeatureStructure(sign.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
    const publicActions = parseInstructionActions(source, 23);
    expect(publicActions.map(frame => frame.polarity)).toEqual(actions.map(frame => frame.polarity));
    expect(publicActions.map(frame => frame.span)).toEqual(actions.map(frame => ({ start: frame.span.start + 23, end: frame.span.end + 23 })));
  });

  it("retains an actual nested action without executing its head or amount in the outer clause", () => {
    const source = "Rinse mouth 15 mL twice daily for 30 seconds after inhaling 2 puffs";
    const sign = parseClauseSign(source)!;
    const event = sign.synsem.cont.eventSelections!.find(selection => selection.daughters.some(daughter => daughter.nominal.action));
    const nested = event!.daughters[0].nominal.action!;
    expect(nested.predicate.lemma).toBe("inhale");
    expect(nested.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: 2, unit: "puff" } }));
    expect(sign.synsem.valence.instructionActions!.map(frame => frame.predicate.lemma)).toEqual(["rinse_mouth"]);
    expect(sign.synsem.head.dose).toMatchObject({ value: 15, unit: "mL" });
    expect(parseInstructionActions(source).map(frame => frame.predicate.lemma)).toEqual(["rinse_mouth", "inhale"]);
    expect(sign.synsem.cont.instructionRelations).toContainEqual(expect.objectContaining({ kind: AdviceRelation.After }));
    expect(validateFeatureStructure(sign.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
  });
});
