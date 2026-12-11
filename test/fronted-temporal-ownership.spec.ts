import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdvicePolarity, AdviceRelation, importCanonicalCourse,
  formatSig, nextDueDoses, parseSig, projectCanonicalCourse, toFhirR5Dosages
} from "../src/index";
import { parseInstructionActionProgram } from "../src/instruction-action-parser";
import { parseClauseSign } from "../src/parser";
import { HPSG_TYPE_SYSTEM, validateFeatureStructure, type HpsgFeatureNode } from "../src/hpsg/type-system";

describe("fronted temporal procedure ownership", () => {
  it.each([
    { source: "ก่อนว่ายน้ำ ห้ามรับประทาน", lemma: "take", relation: AdviceRelation.Before,
      activity: "ว่ายน้ำ", negative: true,
      fronted: { phrase: "ก่อนว่ายน้ำ", command: "ห้ามรับประทาน",
        english: "Before swimming, do not take by mouth.", thai: "ก่อนว่ายน้ำห้ามรับประทาน." } },
    { source: "ห้ามรับประทาน ก่อนว่ายน้ำ", lemma: "take", relation: AdviceRelation.Before,
      activity: "ว่ายน้ำ", negative: true },
    { source: "before unlisted care do not take", lemma: "take", relation: AdviceRelation.Before,
      activity: "unlisted care", negative: true,
      fronted: { phrase: "before unlisted care", command: "do not take",
        english: "Before unlisted care, do not take." } },
    { source: "after use wash hands", lemma: "wash", relation: AdviceRelation.After,
      activity: "use", negative: false },
    { source: "after use, wash hands", lemma: "wash", relation: AdviceRelation.After,
      activity: "use", negative: false },
    { source: "wash hands after use", lemma: "wash", relation: AdviceRelation.After,
      activity: "use", negative: false }
  ])("keeps the complete temporal daughter local through native and fresh interchange: $source", fixture => {
    const parsed = parseSig(fixture.source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toBeUndefined();
      expect(members[0].schedule).toBeUndefined();
      expect(members[0].target).toBeUndefined();
      const graph = members[0].syntax?.instructionGraph;
      const frame = graph?.actions.find(action => action.predicate.lemma === fixture.lemma);
      expect(frame?.polarity === AdvicePolarity.Negate).toBe(fixture.negative);
      if (fixture.fronted) {
        const { phrase, command, english, thai } = fixture.fronted;
        // The preposed Activity is a condition on the whole directive.
        expect(graph?.actions).toHaveLength(1);
        expect(frame).toMatchObject({ sourceText: command, args: [],
          span: { start: phrase.length + 1, end: fixture.source.length } });
        expect(frame?.relation).toBeUndefined();
        expect(graph?.relations).toMatchObject([{ kind: fixture.relation, toActionIndex: 0,
          text: phrase, span: { start: 0, end: phrase.length },
          conditionTiming: { role: AdviceArgumentRole.Activity, relation: fixture.relation,
            text: fixture.activity, span: { start: phrase.indexOf(fixture.activity), end: phrase.length } } }]);
        const timing = graph!.relations![0].conditionTiming!;
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(english);
        const thaiLabel = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        if (thai) {
          expect(timing.coding).toMatchObject({ system: "http://snomed.info/sct", code: "20461001" });
          expect(thaiLabel).toBe(thai);
        } else {
          expect(timing.coding).toBeUndefined();
          expect(timing.codings ?? []).toEqual([]);
          expect(timing.conceptId).toBeUndefined();
          expect(thaiLabel).toContain("unlisted care ห้ามรับประทาน");
        }
      } else {
        expect(frame?.relation).toBe(fixture.relation);
        expect(frame?.args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Activity, text: fixture.activity
        }));
      }
      expect(graph?.opaqueSpans?.length ?? 0).toBe(0);
      const row = projectCanonicalCourse(course).fhir[0];
      expect(row.method).toBeUndefined();
      expect(row.site).toBeUndefined();
      expect(row.timing?.repeat).toBeUndefined();
      expect(nextDueDoses(input, {
        orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2
      })).toEqual([]);
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    { source: "before swimming; do not take", lemma: "take", command: "do not take" },
    { source: "after use; wash hands", lemma: "wash", command: "wash hands" }
  ])("keeps the next independent directive outside a completed temporal phrase: $source", fixture => {
    const program = parseInstructionActionProgram(fixture.source);
    const frame = program.frames.find(action => action.predicate.lemma === fixture.lemma);
    expect(frame?.relation).toBeUndefined();
    expect(frame?.sourceText).toBe(fixture.command);
    expect(frame?.args.some(argument => argument.role === AdviceArgumentRole.Activity)).toBe(false);
  });

  it("does not turn an unknown consequent into a selected action", () => {
    const source = "before swimming frobnicate";
    const program = parseInstructionActionProgram(source);
    expect(program.frames).toEqual([]);
    expect(program.opaqueSpans).toEqual([{ start: 0, end: source.length, text: source }]);
    expect(parseInstructionActionProgram(source, 12).opaqueSpans)
      .toEqual([{ start: 12, end: 12 + source.length, text: source }]);
    expect(parseInstructionActionProgram("1 tablet daily").opaqueSpans).toBeUndefined();
  });
});


describe("administration activity retains its local temporal adjunct", () => {
  it.each(["Before exercising", "after exercise"])("keeps a bare Activity from manufacturing an administration: %s", source => {
    const parsed = parseSig(source);
    const members = parsed.meta.canonical.course!.stages.flatMap(stage => stage.administrations);
    expect(members.every(member => member.amounts === undefined && member.method === undefined && member.schedule === undefined)).toBe(true);
    expect(members.flatMap(member => member.syntax?.instructionGraph?.actions ?? [])).toEqual([]);
  });

  it.each(["Before exercising, 2 puffs", "before exercise, 2 puffs"])(
    "keeps the explicit dose and its fronted activity: %s", source => {
      const parsed = parseSig(source), original = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "puff" });
        expect(members[0].schedule?.recurrence?.activityTiming).toMatchObject([
          { relation: AdviceRelation.Before, activity: { text: "exercise" } }
        ]);
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("before exercise");
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ก่อนออกกำลังกาย");
        expect(course.instruction).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(JSON.stringify(parsed)).toBe(original);
    }
  );

  it.each(["", " หลีกเลี่ยงบริเวณรอบดวงตา"])(
    "keeps after-bathing on the administration before independent avoidance: %s", suffix => {
      const source = "ทาบางๆ บริเวณผื่น วันละ 2 ครั้ง หลังอาบน้ำ" + suffix;
      const parsed = parseSig(source), original = JSON.stringify(parsed);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        const member = members[0], graph = member.syntax?.instructionGraph;
        expect(member.schedule?.recurrence).toMatchObject({
          frequency: 2, period: 1, periodUnit: "d", activityTiming: [
            { relation: AdviceRelation.After, activity: { text: "showering" } }
          ]
        });
        const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(english.split("after showering")).toHaveLength(2);
        expect(thai.split("หลังการอาบน้ำ")).toHaveLength(2);
        expect(thai).not.toContain("หลังอาบน้ำให้หลังอาบน้ำ");
        if (suffix) {
          const avoid = graph?.actions.findIndex(action => action.predicate.lemma === "avoid") ?? -1;
          expect(avoid).toBeGreaterThanOrEqual(0);
          expect(graph?.relations?.some(relation => relation.kind === "after" && relation.toActionIndex === avoid)).toBeFalsy();
          expect(english.toLowerCase()).toContain("avoid บริเวณรอบดวงตา");
        }
        expect(course.instruction).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
      expect(JSON.stringify(parsed)).toBe(original);
    }
  );
});


describe("FULL6201939459 fronted activity ownership", () => {
  it("keeps the comma-fronted exercise adjunct with Call rather than the standing dose", () => {
    const source = "Take 1 tablet daily, after exercising call your doctor";
    const selected = parseClauseSign(source)!;
    expect(validateFeatureStructure(selected.fs, HPSG_TYPE_SYSTEM)).toEqual([]);
    const pending = [selected.fs];
    let constituent: HpsgFeatureNode | undefined;
    while (pending.length) {
      const node = pending.pop()!;
      const left = node.features.LEFT_DTR, right = node.features.RIGHT_DTR;
      if (left?.kind === "node" && right?.kind === "node") {
        if (node.type === "head-adjunct-phrase" && left.type === "event-complement-phrase" && right.type === "instruction-sign") {
          constituent = node;
          break;
        }
        pending.push(left, right);
      }
    }
    expect(constituent).toBeDefined();
    expect(constituent!.features.HEAD_DTR).toBe(constituent!.features.RIGHT_DTR);
    const path = (node: HpsgFeatureNode, ...features: string[]) => {
      for (const feature of features) node = node.features[feature] as HpsgFeatureNode;
      return node;
    };
    const event = constituent!.features.LEFT_DTR as HpsgFeatureNode;
    expect(event.features.LEFT_DTR).toMatchObject({ type: "event-head-sign" });
    expect(event.features.RIGHT_DTR).toMatchObject({ type: "event-nominal-sign" });
    expect(path(event, "RIGHT_DTR", "SYNSEM", "CONT", "EVENT_SYNTAX", "NOMINAL").features.CONCEPT).toMatchObject({ value: "exercise" });
    expect(path(constituent!.features.RIGHT_DTR as HpsgFeatureNode,
      "SYNSEM", "VALENCE", "ACTIONS", "MEMBERS", "FIRST").features.PREDICATE).toMatchObject({ value: "call" });
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input), [member] = course.stages[0].administrations;
      expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.activityTiming).toBeUndefined();
      const graph = member.syntax?.instructionGraph, callIndex = graph?.actions.findIndex(action => action.predicate.lemma === "call") ?? -1;
      expect(callIndex).toBeGreaterThanOrEqual(0);
      const call = graph!.actions[callIndex];
      expect(call.relation === AdviceRelation.After && call.args.some(arg => arg.role === AdviceArgumentRole.Activity) ||
        graph?.relations?.some(relation => relation.kind === "after" && relation.toActionIndex === callIndex)).toBe(true);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.toLowerCase()).toMatch(/call your doctor after exercis|after exercis.*call your doctor/u);
      expect(th).toContain("ออกกำลังกาย");
      expect(nextDueDoses(input, { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 3 })).toHaveLength(3);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("binds an initial Activity to a complete advice head without an administration", () => {
    const source = "After exercising call your doctor";
    const result = parseSig(source);
    const member = result.meta.canonical.course!.stages[0].administrations[0];
    expect(member.amounts).toBeUndefined();
    expect(member.schedule?.recurrence).toBeUndefined();
    const action = member.syntax!.instructionGraph!.actions[0];
    expect(action.predicate.lemma).toBe("call");
    const argument = action.args.find(arg => arg.role === AdviceArgumentRole.Activity)!;
    expect(argument.relation).toBe(AdviceRelation.After);
    expect(source.slice(argument.span!.start, argument.span!.end)).toBe("exercising");
  });

  it("retains the postfix exercise daughter when no following procedure owns it", () => {
    const parsed = parseSig("Take 1 tablet after exercising");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const [member] = importCanonicalCourse(input).stages[0].administrations;
      expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(member.schedule?.recurrence?.activityTiming).toMatchObject([
        { relation: AdviceRelation.After, activity: { coding: { code: "256235009" } } }
      ]);
    }
  });
});
