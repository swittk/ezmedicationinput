import { LexKind } from "../lexer/token-types";
import { AdviceForce, AdvicePolarity, AdviceRelation, type AdviceFrame, type TextRange } from "../types";
import { relationHasSemanticClass } from "../relation-terminology";
import { selectedActionOrigin } from "./action-binding";
import type {
  HpsgInstructionRelation, HpsgInstructionRelationEndpoint,
  HpsgInstructionRelationMarker, HpsgSign, HpsgSynsem
} from "./signature";

function contains(outer: TextRange, inner: TextRange): boolean {
  return outer.start <= inner.start && inner.end <= outer.end;
}

/** A measured clause endpoint owns its selected Amount occurrence, including
 * an omitted administration head. A procedure or prepared material does not
 * become a second administration merely by carrying a quantity. */
export function ownsAdministrationAmount(sign: HpsgSign, endpoint: HpsgInstructionRelationEndpoint): boolean {
  const dose = sign.synsem.head.dose;
  if (!dose || dose.attachmentClass === "procedure" || sign.synsem.head.method?.headClass === "procedure" ||
      dose.value === undefined && !dose.range && !dose.clinicalQuantity ||
      dose.actionBinding?.preparation && !dose.actionBinding.administration) return false;
  const ranges = sign.synsem.valence.temporal?.doseRanges;
  if (endpoint.administration) return Boolean(ranges?.some(range =>
    range.start === endpoint.sourceRange.start && range.end === endpoint.sourceRange.end));
  const action = endpoint.action, binding = dose.actionBinding, amount = binding?.argument.span;
  if (!action || action.polarity === AdvicePolarity.Negate || !binding || !amount ||
      selectedActionOrigin(binding.administration ?? binding.frame) !== selectedActionOrigin(action)) return false;
  return contains(endpoint.sourceRange, amount) && Boolean(ranges?.some(range =>
    range.start === amount.start && range.end === amount.end));
}

function endpoints(sign: HpsgSign): HpsgInstructionRelationEndpoint[] {
  const result: HpsgInstructionRelationEndpoint[] = [];
  for (const action of sign.synsem.valence.instructionActions ?? []) {
    const origin = selectedActionOrigin(action);
    if (!result.some(item => item.action && selectedActionOrigin(item.action) === origin))
      result.push({ action, sourceRange: origin.span });
  }
  const { method, dose } = sign.synsem.head;
  if (method?.headClass !== "procedure" && method?.sourceRange &&
      !result.some(item => contains(item.sourceRange, method.sourceRange!)))
    result.push({ sourceRange: method.sourceRange, administration: true });
  if (dose && dose.attachmentClass !== "procedure")
    for (const range of sign.synsem.valence.temporal?.doseRanges ?? [])
      if (!result.some(item => contains(item.sourceRange, range)))
        result.push({ sourceRange: range, administration: true });
  return result;
}

function sameEndpoint(left: HpsgInstructionRelationEndpoint, right: HpsgInstructionRelationEndpoint): boolean {
  return left.action && right.action
    ? selectedActionOrigin(left.action) === selectedActionOrigin(right.action)
    : !left.action && !right.action && left.sourceRange.start === right.sourceRange.start &&
      left.sourceRange.end === right.sourceRange.end;
}

function compareRelation(left: HpsgInstructionRelation, right: HpsgInstructionRelation): number {
  return left.sourceRange.start - right.sourceRange.start ||
    left.sourceRange.end - right.sourceRange.end ||
    left.from.sourceRange.start - right.from.sourceRange.start ||
    left.from.sourceRange.end - right.from.sourceRange.end ||
    left.to.sourceRange.start - right.to.sourceRange.start ||
    left.to.sourceRange.end - right.to.sourceRange.end ||
    (left.kind < right.kind ? -1 : left.kind > right.kind ? 1 : 0);
}

function appendRelation(result: HpsgInstructionRelation[], relation: HpsgInstructionRelation): void {
  let index = result.findIndex(item => item.kind === relation.kind &&
    sameEndpoint(item.from, relation.from) && sameEndpoint(item.to, relation.to));
  if (index < 0) {
    index = result.length;
    result.push(relation);
  } else if (result[index].implicit && !relation.implicit) result[index] = relation;
  else return;
  // Existing edges are already in source order. Move only the inserted or
  // replaced edge; equal keys retain the same stable order as a full sort.
  while (index > 0 && compareRelation(result[index - 1], relation) > 0) {
    result[index] = result[index - 1];
    index--;
  }
  while (index + 1 < result.length && compareRelation(relation, result[index + 1]) > 0) {
    result[index] = result[index + 1];
    index++;
  }
  result[index] = relation;
}

function permitted(relation: HpsgInstructionRelation, synsem: HpsgSynsem): boolean {
  if (relation.implicit && (relation.from.action?.force === AdviceForce.Warning ||
      relation.from.action?.force === AdviceForce.Caution || relation.to.action?.force === AdviceForce.Warning ||
      relation.to.action?.force === AdviceForce.Caution)) return false;
  for (const scoped of synsem.cont.scopedAdministrations ?? []) {
    const condition = scoped.condition;
    const targets = condition.targetRanges ?? [{ start: condition.targetStart, end: condition.targetEnd }];
    const from = targets.some(target => contains(target, relation.from.sourceRange));
    const to = targets.some(target => contains(target, relation.to.sourceRange));
    // A condition scopes a coordinated program; punctuation does not add order.
    if (relation.implicit && from && to) return false;
    // A separate conditional consequent is not sequenced by punctuation or
    // by its own THEN marker. Its selected antecedent lies between the events.
    if (!from && to && relation.from.sourceRange.end <= condition.sourceStart &&
        condition.sourceEnd <= relation.to.sourceRange.start) return false;
  }
  return true;
}

/** An intrinsic temporal linker is complete only after its actual event
 * endpoints discharge it. Sequence punctuation can also delimit a phase. */
export function hasOpenInstructionRelation(synsem: HpsgSynsem): boolean {
  return Boolean(synsem.cont.instructionRelationMarkers?.some(marker =>
    !marker.implicit && relationHasSemanticClass(marker.kind, "temporal")));
}

const EMPTY_RELATION_CONTENT: Pick<
  HpsgSynsem["cont"], "instructionRelations" | "instructionRelationMarkers"
> = {};

/** Merge only already selected constituents. No source lookup or lexical recognition. */
export function mergeInstructionRelationContent(left: HpsgSynsem, right: HpsgSynsem):
  Pick<HpsgSynsem["cont"], "instructionRelations" | "instructionRelationMarkers"> {
  if (!left.cont.instructionRelations?.length && !right.cont.instructionRelations?.length &&
      !left.cont.instructionRelationMarkers?.length && !right.cont.instructionRelationMarkers?.length)
    return EMPTY_RELATION_CONTENT;
  const relations: HpsgInstructionRelation[] = [];
  for (const relation of left.cont.instructionRelations ?? []) appendRelation(relations, relation);
  for (const relation of right.cont.instructionRelations ?? []) appendRelation(relations, relation);
  const markers: HpsgInstructionRelationMarker[] = [];
  for (const marker of left.cont.instructionRelationMarkers ?? [])
    if (!markers.some(item => item.kind === marker.kind &&
        item.sourceRange.start === marker.sourceRange.start && item.sourceRange.end === marker.sourceRange.end)) markers.push(marker);
  for (const marker of right.cont.instructionRelationMarkers ?? [])
    if (!markers.some(item => item.kind === marker.kind &&
        item.sourceRange.start === marker.sourceRange.start && item.sourceRange.end === marker.sourceRange.end)) markers.push(marker);
  return {
    instructionRelations: relations.length ? relations : undefined,
    instructionRelationMarkers: markers.length ? markers : undefined
  };
}

/** The binary construction closes a connective only with an event from each daughter. */
export function composeInstructionRelations(
  left: HpsgSign, right: HpsgSign, synsem: HpsgSynsem,
  inheritedContent?: Pick<HpsgSynsem["cont"], "instructionRelations" | "instructionRelationMarkers">
): HpsgSynsem | undefined {
  const selections = synsem.cont.eventSelections;
  let nestedEvents: NonNullable<typeof selections>[number][] | undefined;
  if (selections) for (let index = 0; index < selections.length; index++) {
    const event = selections[index];
    if (event.owner && event.daughters.some(daughter => daughter.nominal.action))
      (nestedEvents ??= []).push(event);
  }
  if (!left.synsem.cont.instructionRelationMarkers?.length && !right.synsem.cont.instructionRelationMarkers?.length &&
      !left.synsem.cont.instructionRelations?.length && !right.synsem.cont.instructionRelations?.length && !nestedEvents)
    return synsem;
  const inherited = inheritedContent ?? mergeInstructionRelationContent(left.synsem, right.synsem);
  const currentActions = synsem.valence.instructionActions;
  const selectedEndpoint = (endpoint: HpsgInstructionRelationEndpoint) => {
    if (!endpoint.action || !currentActions) return endpoint;
    const origin = selectedActionOrigin(endpoint.action);
    const action = currentActions.find(frame => frame === endpoint.action || selectedActionOrigin(frame) === origin);
    return action && action !== endpoint.action ? { ...endpoint, action } : endpoint;
  };
  const relations = inherited.instructionRelations?.map(relation => {
    const from = selectedEndpoint(relation.from), to = selectedEndpoint(relation.to);
    return from === relation.from && to === relation.to ? relation : { ...relation, from, to };
  }) ?? [];
  const remaining: HpsgInstructionRelationMarker[] = [];
  let leftEvents: HpsgInstructionRelationEndpoint[] | undefined;
  let rightEvents: HpsgInstructionRelationEndpoint[] | undefined;
  for (const marker of inherited.instructionRelationMarkers ?? []) {
    // A cover across an unresolved gap cannot manufacture the missing daughter.
    if (left.span.end < right.span.start) continue;
    if (left.span.end !== right.span.start) { remaining.push(marker); continue; }
    leftEvents ??= endpoints(left);
    rightEvents ??= endpoints(right);
    let from: HpsgInstructionRelationEndpoint | undefined;
    let to: HpsgInstructionRelationEndpoint | undefined;
    for (const event of leftEvents)
      if (event.sourceRange.end <= marker.sourceRange.start &&
          (!from || from.sourceRange.end < event.sourceRange.end)) from = event;
    for (const event of rightEvents)
      if (marker.sourceRange.end <= event.sourceRange.start &&
          (!to || event.sourceRange.start < to.sourceRange.start)) to = event;
    if (!from || !to || sameEndpoint(from, to)) { remaining.push(marker); continue; }
    // A complete predicate at this comma and the following overt positive
    // directive form a conditional consequent. Do not instead close a sequence
    // that leaves the same predicate attached to the preceding action.
    if (marker.implicit && from.action && to.action &&
        to.action.force === AdviceForce.Instruction && to.action.polarity !== AdvicePolarity.Negate &&
        right.synsem.valence.instructionDirectives?.some(directive => directive.explicit && !directive.dependent &&
          selectedActionOrigin(directive.frame) === selectedActionOrigin(to!.action!))) {
      for (const { condition } of left.synsem.cont.scopedAdministrations ?? []) {
        if (condition.predicateDaughter?.predicate && condition.targetEnd <= condition.sourceStart &&
            condition.sourceEnd === marker.sourceRange.start && condition.frames.some(frame =>
              selectedActionOrigin(frame) === selectedActionOrigin(from!.action!))) {
          // Implicit sequence markers also cover independent sentence boundaries.
          // Only the actual selected comma can introduce this consequent.
          const delimiter = left.tokens.find(token => token.sourceStart === marker.sourceRange.start &&
            token.sourceEnd === marker.sourceRange.end) ??
            right.tokens.find(token => token.sourceStart === marker.sourceRange.start &&
              token.sourceEnd === marker.sourceRange.end);
          if (delimiter?.kind === LexKind.Separator && delimiter.original === ",") return undefined;
        }
      }
    }
    // Two actual administration Amounts close their sequence in the utterance
    // construction. Equal numeric values cannot unify them into one clause head.
    if (!marker.implicit && marker.kind === AdviceRelation.Then &&
        ownsAdministrationAmount(left, from) && ownsAdministrationAmount(right, to)) return undefined;
    let sourceRange = marker.sourceRange;
    const prn = synsem.valence.prn?.sourceRange, binding = synsem.head.dose?.actionBinding;
    if (!marker.implicit && marker.kind === AdviceRelation.Then && from.action && prn && binding &&
        selectedActionOrigin(from.action) === selectedActionOrigin(binding.administration ?? binding.frame) &&
        from.sourceRange.end <= prn.start && prn.end <= marker.sourceRange.start) {
      // The selected indication completes the left event. Its consequent
      // connector owns the source gap, including selected punctuation.
      const selectedGap = (daughter: HpsgSign) => daughter.tokens.every(token =>
        token.sourceEnd <= prn.end || token.sourceStart >= to!.sourceRange.start ||
        daughter.consumedTokenIndices.indexOf(token.index) >= 0 &&
          (marker.sourceRange.start <= token.sourceStart && token.sourceEnd <= marker.sourceRange.end ||
            token.kind === LexKind.Punctuation || token.kind === LexKind.Separator));
      if (selectedGap(left) && selectedGap(right))
        sourceRange = { start: prn.end, end: to.sourceRange.start };
    }
    appendRelation(relations, { kind: marker.kind, from, to,
      sourceRange, ...(marker.implicit ? { implicit: true } : {}) });
  }
  for (const event of nestedEvents ?? []) for (const daughter of event.daughters) {
    const action = daughter.nominal.action;
    if (!action || !daughter.relation || !relationHasSemanticClass(daughter.relation as AdviceRelation, "temporal")) continue;
    const owner = synsem.valence.instructionActions?.find(frame =>
      selectedActionOrigin(frame) === selectedActionOrigin(event.owner!));
    if (!owner) continue;
    appendRelation(relations, { kind: daughter.relation as AdviceRelation,
      from: { action: owner, sourceRange: selectedActionOrigin(owner).span },
      to: { action, sourceRange: selectedActionOrigin(action).span },
      sourceRange: { start: event.source.start, end: action.span.start } });
  }
  const selected = relations.filter(relation => permitted(relation, synsem));
  return Object.assign({}, synsem, { cont: Object.assign({}, synsem.cont, {
    instructionRelations: selected.length ? selected : undefined,
    instructionRelationMarkers: remaining.length ? remaining : undefined
  }) });
}

/** Lower only actions selected by the chart, including event daughters. */
export function selectedInstructionActions(synsem: HpsgSynsem): AdviceFrame[] {
  const actions = [...(synsem.valence.instructionActions ?? [])];
  const utterance = synsem.cont.utterance;
  if (utterance && !utterance.pending) for (const member of utterance.members) {
    for (const action of selectedInstructionActions(member.synsem)) {
      const origin = selectedActionOrigin(action);
      if (!actions.some(selected => selectedActionOrigin(selected) === origin)) actions.push(action);
    }
  }
  for (const relation of synsem.cont.instructionRelations ?? [])
    for (const endpoint of [relation.from, relation.to]) {
      const action = endpoint.action;
      // A bound support remains an actual complement of its administration.
      // An earlier relation endpoint cannot publish it again as an action.
      if (action && !synsem.valence.instructionSupports?.some(support => support.administration &&
          selectedActionOrigin(support.frame) === selectedActionOrigin(action)) &&
          !actions.some(selected => selectedActionOrigin(selected) === selectedActionOrigin(action)))
        actions.push(action);
    }
  return actions.sort((left, right) => selectedActionOrigin(left).span.start - selectedActionOrigin(right).span.start);
}
