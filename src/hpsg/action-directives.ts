import { AdviceArgumentRole, AdviceForce, AdvicePolarity, type AdviceArgument, type AdviceFrame } from "../types";
import { relationHasGrammarFeature, relationHasSemanticClass } from "../relation-terminology";
import { preserveSelectedActionOrigin, selectedActionOrigin, selectedActionOwnsMethod } from "./action-binding";
import type { HpsgInstructionCoordination, HpsgInstructionDirective, HpsgSign, HpsgSynsem } from "./signature";

export function mergeInstructionDirectives(left: HpsgSynsem["valence"]["instructionDirectives"],
  right: HpsgSynsem["valence"]["instructionDirectives"]): HpsgSynsem["valence"]["instructionDirectives"] {
  if (!left?.length) return right;
  if (!right?.length) return left;
  const result = left.slice();
  for (const item of right) if (!result.some(value => selectedActionOrigin(value.frame) === selectedActionOrigin(item.frame))) result.push(item);
  return result;
}

export function mergeInstructionCoordinations(left: HpsgSynsem["valence"]["instructionCoordinations"],
  right: HpsgSynsem["valence"]["instructionCoordinations"]): HpsgSynsem["valence"]["instructionCoordinations"] {
  if (!left?.length) return right;
  if (!right?.length) return left;
  const result = left.slice();
  for (const item of right) if (!result.some(value => value.coordination === item.coordination &&
      selectedActionOrigin(value.left) === selectedActionOrigin(item.left) &&
      selectedActionOrigin(value.right) === selectedActionOrigin(item.right))) result.push(item);
  return result;
}

export function hasOpenInstructionDirective(synsem: HpsgSynsem): boolean {
  return Boolean(synsem.valence.instructionDirectives?.some(directive => directive.requiredPolarity &&
    synsem.valence.instructionActions?.some(action => selectedActionOrigin(action) === selectedActionOrigin(directive.frame) &&
      (action.polarity ?? AdvicePolarity.Affirm) !== directive.requiredPolarity)));
}

function temporalArgument(argument: AdviceArgument, frame: AdviceFrame): boolean {
  return argument.role === AdviceArgumentRole.Duration || argument.role === AdviceArgumentRole.Time ||
    (argument.role === AdviceArgumentRole.Activity || argument.role === AdviceArgumentRole.Result) &&
      relationHasSemanticClass(argument.relation ?? frame.relation, "temporal");
}

/** Only actual head/connective daughters establish a shared directive. Intrinsic
 * argument candidates cannot establish a relation to a neighboring command. */
export function actionDirectiveDaughters(left: HpsgSign, right: HpsgSign,
  leftSynsem: HpsgSynsem, rightSynsem: HpsgSynsem, coordinate: boolean
): { left: HpsgSynsem; right: HpsgSynsem } | undefined {
  const directives = mergeInstructionDirectives(leftSynsem.valence.instructionDirectives, rightSynsem.valence.instructionDirectives);
  let coordinations = mergeInstructionCoordinations(leftSynsem.valence.instructionCoordinations, rightSynsem.valence.instructionCoordinations);
  const adjacent = left.span.end === right.span.start &&
    left.consumedTokenIndices.length === left.span.end - left.span.start &&
    right.consumedTokenIndices.length === right.span.end - right.span.start;
  if (coordinate && adjacent && directives?.length) {
    const marker = leftSynsem.cont.coordinationMarker ?? rightSynsem.cont.coordinationMarker;
    const range = marker?.sourceRange;
    if (range && (marker?.coordination === "conjunction" || marker?.coordination === "disjunction")) {
      let before: HpsgInstructionDirective | undefined, after: HpsgInstructionDirective | undefined;
      for (const directive of directives) {
        const origin = selectedActionOrigin(directive.frame);
        if (directive.head.end <= range.start && leftSynsem.valence.instructionActions?.some(action => selectedActionOrigin(action) === origin) &&
            (!before || before.head.end < directive.head.end)) before = directive;
        if (range.end <= directive.head.start && rightSynsem.valence.instructionActions?.some(action => selectedActionOrigin(action) === origin) &&
            (!after || directive.head.start < after.head.start)) after = directive;
      }
      if (before && after) coordinations = mergeInstructionCoordinations(coordinations, [{
        left: before.frame, right: after.frame, coordination: marker.coordination, sourceRange: range
      }]);
    }
  }
  if (!coordinations?.length || !directives?.length) return undefined;
  const selected = new Map<AdviceFrame, AdviceFrame>();
  for (const action of [...(leftSynsem.valence.instructionActions ?? []), ...(rightSynsem.valence.instructionActions ?? [])])
    selected.set(selectedActionOrigin(action), action);
  const facts = new Map(directives.map(value => [selectedActionOrigin(value.frame), value] as const));
  const edges = coordinations.slice().sort((a, b) => (facts.get(selectedActionOrigin(a.left))?.head.start ?? a.left.span.start) - (facts.get(selectedActionOrigin(b.left))?.head.start ?? b.left.span.start));
  const inherited = new Set<HpsgInstructionCoordination>();
  for (const edge of edges) {
    const from = selected.get(selectedActionOrigin(edge.left)), to = selected.get(selectedActionOrigin(edge.right));
    const directive = facts.get(selectedActionOrigin(edge.right));
    if (!from || !to || from.polarity !== AdvicePolarity.Negate || !directive || directive.explicit) continue;
    inherited.add(edge);
    if (to.polarity !== AdvicePolarity.Negate || to.polaritySource !== "shared" || !to.modality && from.modality)
      selected.set(selectedActionOrigin(to), preserveSelectedActionOrigin(to, { ...to,
        polarity: AdvicePolarity.Negate, polaritySource: "shared", force: AdviceForce.Warning,
        modality: to.modality ?? from.modality }));
  }
  if (adjacent) {
    const start = left.tokens[0]?.sourceStart, end = right.tokens[right.tokens.length - 1]?.sourceEnd;
    const actual = (argument: AdviceArgument) => argument.span && start <= argument.span.start && argument.span.end <= end;
    // A final qualification can select the whole negative coordination. A
    // preposed modifier is to the left of its actual head and stays local.
    for (const edge of edges.slice().reverse()) {
      if (!inherited.has(edge)) continue;
      const to = selected.get(selectedActionOrigin(edge.right))!, directive = facts.get(selectedActionOrigin(edge.right))!;
      const qualification = to.args.filter(argument => actual(argument) && directive.head.end <= argument.span!.start && temporalArgument(argument, to))
        .map(argument => !argument.relation && argument.role !== AdviceArgumentRole.Duration &&
          (relationHasSemanticClass(to.relation, "temporal") || argument.role === AdviceArgumentRole.Time && relationHasGrammarFeature(to.relation, "timeComplement"))
          ? { ...argument, relation: to.relation } : argument);
      if (!qualification.length) continue;
      const from = selected.get(selectedActionOrigin(edge.left))!;
      if (!from.args.some(argument => actual(argument) && temporalArgument(argument, from)))
        selected.set(selectedActionOrigin(from), preserveSelectedActionOrigin(from, { ...from, args: [...from.args, ...qualification] }));
    }
  }
  const replace = (frame: AdviceFrame) => selected.get(selectedActionOrigin(frame)) ?? frame;
  const scope = (synsem: HpsgSynsem, keepCoordinations: boolean): HpsgSynsem => {
    const actions = synsem.valence.instructionActions?.map(replace);
    const negativeMethod = synsem.head.method && actions?.some(action => action.polarity === AdvicePolarity.Negate && selectedActionOwnsMethod(action, synsem.head.method!));
    const scopeDose = (dose: HpsgSynsem["head"]["dose"]) => dose?.actionBinding &&
      replace(dose.actionBinding.administration ?? dose.actionBinding.frame).polarity === AdvicePolarity.Negate
      ? { ...dose, attachmentClass: "procedure" as const } : dose;
    return { ...synsem, head: { ...synsem.head,
      method: negativeMethod ? { ...synsem.head.method!, headClass: "procedure" } : synsem.head.method,
      dose: scopeDose(synsem.head.dose),
      route: negativeMethod && synsem.head.route ? { ...synsem.head.route, attachmentClass: "procedure" } : synsem.head.route
    }, valence: { ...synsem.valence, instructionActions: actions,
      instructionCoordinations: keepCoordinations ? coordinations : undefined,
      instructionAmounts: synsem.valence.instructionAmounts?.map(value => ({ ...value, dose: scopeDose(value.dose)! })),
      instructions: synsem.valence.instructions?.map(row => row.frames?.some(frame => replace(frame) !== frame) ? {
        ...row, frames: row.frames.map(frame => {
          const selected = replace(frame);
          return selected === frame ? frame : preserveSelectedActionOrigin(frame, { ...frame,
            polarity: selected.polarity, polaritySource: selected.polaritySource,
            force: selected.force, modality: selected.modality });
        })
      } : row)
    } };
  };
  return { left: scope(leftSynsem, true), right: scope(rightSynsem, false) };
}
