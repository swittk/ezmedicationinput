import type { HpsgInstructionRelationView } from "./native-relation-projection";
import { isCadenceArgument, isRepeatTime } from "./cadence-argument";
import { isDirectElapsedRepeat, isElapsedRepeatReference, selectsRepeatDose, isMeasuredFollowUpAdministration } from "../instruction-concept-terminology";
import { LexKind } from "../lexer/token-types";
import { AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, EventTiming, type AdviceFrame, type TextRange } from "../types";
import { getUniqueAdviceRelationByGrammarFeature, relationHasGrammarFeature, relationHasSemanticClass } from "../relation-terminology";
import { selectedActionOrigin, orderedActionOrigins, originPosition } from "./action-binding";
import type {
  HpsgDaughterRelation, HpsgInstructionRelation, HpsgInstructionRelationEndpoint,
  HpsgInstructionRelationMarker, HpsgScopedAdministrationFeature, HpsgSign, HpsgSynsem
} from "./signature";

/** An explicit sequence joining two selected administration Amounts
 * belongs to utterance composition. Establish the two endpoint roles
 * before ordinary unification can collapse equal values. Only a bare,
 * fixed administration endpoint can satisfy this equation. */
export function measuredSequenceRelation(): HpsgDaughterRelation {
  const enum Role { Amount, MarkedAmount }
  function project(sign: HpsgSign, before: boolean) {
    const { head, valence, cont } = sign.synsem;
    const ranges = valence.temporal?.doseRanges, dose = head.dose;
    if (!dose || !ranges?.length || dose.actionBinding || head.method?.doseReference ||
        head.method?.requiresPreparation || head.method?.procedureHead || valence.instructionActions?.length ||
        valence.instructionCondition || valence.instructionWithholding?.length || valence.prn ||
        valence.instructionDirectives?.length || valence.opaqueInstruction || cont.clinicalAdjunct ||
        cont.scopedAdministrations?.length || cont.eventSyntax || cont.condition ||
        cont.eventSelections?.some(event => event.owner)) return;
    const markers = cont.instructionRelationMarkers;
    const marker = markers?.[0];
    if (marker && (markers!.length !== 1 || marker.implicit || marker.kind !== AdviceRelation.Then)) return;
    const start = sign.tokens[0]?.sourceStart, end = sign.tokens[sign.tokens.length - 1]?.sourceEnd;
    if (start === undefined || end === undefined ||
        marker && (marker.sourceRange.start < start || marker.sourceRange.end > end)) return;
    for (const range of ranges) if (range.start < start || range.end > end) return;
    const verb = head.method?.sourceRange;
    if (verb && (verb.start < start || verb.end > end)) return;
    // Without a local marker, the adjacent sister must carry it.
    // No endpoint outside these token edges may replace the Amount.
    const edge = before ? end : start;
    const at = marker ? before ? marker.sourceRange.start : marker.sourceRange.end : edge;
    const endpoint = nativeBoundaryEndpoint(sign, at, before);
    if (endpoint && ownsAdministrationAmount(sign, materializeNativeEndpoint(endpoint)))
      return marker ? Role.MarkedAmount : Role.Amount;
  }
  return {
    left: sign => project(sign, true),
    right: sign => project(sign, false),
    keys(role, _, emit) { if (role === Role.Amount) emit(role); },
    admits: (a, b) => a === Role.Amount && b === Role.Amount
  };
}

function contains(outer: TextRange, inner: TextRange): boolean {
  return outer.start <= inner.start && inner.end <= outer.end;
}

/** The merged PRN retains its first range. The last conditional
 * daughter still owns its own edge immediately before a consequent. */
export function endsInImmediateDoseGuard(synsem: HpsgSynsem, end: number): boolean {
  if (!synsem.valence.prn || !synsem.head.dose ||
      synsem.head.schedule?.when?.[0] !== EventTiming.Immediate) return false;
  for (const guard of synsem.valence.instructionConditionAntecedents ?? []) {
    const source = guard.prnReading?.sourceRange;
    if (source && guard.targetEnd <= guard.sourceStart && guard.sourceStart === source.start &&
        guard.sourceEnd === source.end && source.end === end) return true;
  }
  return false;
}

/** A measured clause endpoint owns its selected Amount occurrence, including
 * an omitted administration head. A procedure or prepared material does not
 * become a second administration merely by carrying a quantity. */
export function ownsAdministrationAmount(sign: HpsgSign, endpoint: HpsgInstructionRelationEndpoint): boolean {
  return ownsSelectedAmount(sign.synsem, endpoint);
}

export function ownsSelectedAmount(synsem: HpsgSynsem, endpoint: HpsgInstructionRelationEndpoint): boolean {
  const dose = synsem.head.dose;
  if (!dose || dose.attachmentClass === "procedure" || synsem.head.method?.headClass === "procedure" ||
      dose.value === undefined && !dose.range && !dose.clinicalQuantity ||
      dose.actionBinding?.preparation && !dose.actionBinding.administration) return false;
  const ranges = synsem.valence.temporal?.doseRanges;
  if (endpoint.administration) return Boolean(ranges?.some(range =>
    range.start === endpoint.sourceRange.start && range.end === endpoint.sourceRange.end));
  const action = endpoint.action, binding = dose.actionBinding, amount = binding?.argument.span;
  if (!action || action.polarity === AdvicePolarity.Negate || !binding || !amount ||
      selectedActionOrigin(binding.administration ?? binding.frame) !== selectedActionOrigin(action)) return false;
  return contains(endpoint.sourceRange, amount) && Boolean(ranges?.some(range =>
    range.start === amount.start && range.end === amount.end));
}

/** Find the last end at or before a marker or the first start at or
 * after it. The two coordinates increase strictly on a native factor. */
function orderedBoundary(origins: readonly AdviceFrame[], at: number, before: boolean): number {
  let lo = 0, hi = origins.length;
  while (lo < hi) {
    const middle = lo + Math.floor((hi - lo) / 2), range = origins[middle].span;
    if (before ? range.end <= at : range.start < at) lo = middle + 1;
    else hi = middle;
  }
  return before ? lo - 1 : lo;
}

function currentEndpointAction(
  actions: readonly AdviceFrame[], origins: readonly AdviceFrame[] | undefined, target: AdviceFrame
): AdviceFrame | undefined {
  const origin = selectedActionOrigin(target);
  if (origins) {
    const at = originPosition(origins, origin);
    return at < 0 ? undefined : actions[at];
  }
  return actions.find(frame => frame === target || selectedActionOrigin(frame) === origin);
}

function endpoints(sign: HpsgSign): HpsgInstructionRelationEndpoint[] {
  const result: HpsgInstructionRelationEndpoint[] = [];
  const actions = sign.synsem.valence.instructionActions;
  const ordered = actions && orderedActionOrigins(actions);
  if (actions) for (let i = 0; i < actions.length; i++) {
    const action = actions[i], origin = ordered ? ordered[i] : selectedActionOrigin(action);
    // Positive disjoint lexical spans imply distinct origins even where
    // two registered readings of a source would otherwise be possible.
    if (ordered || !result.some(item => item.action && selectedActionOrigin(item.action) === origin))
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
    ? left.action === right.action || selectedActionOrigin(left.action) === selectedActionOrigin(right.action)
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
  let index = -1;
  for (let i = 0; i < result.length; i++) {
    const item = result[i];
    if (item.kind === relation.kind && sameEndpoint(item.from, relation.from) && sameEndpoint(item.to, relation.to)) {
      index = i;
      break;
    }
  }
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

/** An affirmative Repeat can own a local Time even when
 * its Object is a procedure with no medication reference. */
function guardedRepeat(scope: HpsgScopedAdministrationFeature): AdviceFrame | undefined {
  if (scope.condition.frames.length !== 1) return;
  const action = scope.condition.frames[0];
  if (action.predicate.semanticClass === "repeat" && action.force === AdviceForce.Sequence &&
      action.polarity !== AdvicePolarity.Negate) return action;
}

export function guardedRepeatTime(scope: HpsgScopedAdministrationFeature): AdviceFrame | undefined {
  const action = guardedRepeat(scope);
  if (action && (action.args.some(arg => isCadenceArgument(arg) || isElapsedRepeatReference(arg)) ||
      scope.head.schedule?.period)) return action;
}

/** A single timed Repeat can refer across the boundary to a prior
 * administration. A separate procedure object blocks this dependency. */
function timedRepeat(scope: HpsgScopedAdministrationFeature): AdviceFrame | undefined {
  const action = guardedRepeat(scope);
  if (!action || !selectsRepeatDose(action, !!scope.head.dose)) return;
  const time = action.args[action.args.length - 1];
  if (time && (isElapsedRepeatReference(time) || isRepeatTime(time))) return action;
}

/** Punctuation alone does not order independently qualified advice.
 * Overt temporal relations keep their own authority in both views. */
function independentAdvice(action: AdviceFrame | undefined): boolean {
  return action?.force === AdviceForce.Warning || action?.force === AdviceForce.Caution ||
    action?.force === AdviceForce.Instruction && !!action.modality;
}

function permitted(relation: HpsgInstructionRelation, synsem: HpsgSynsem): boolean {
  if (relation.implicit && (independentAdvice(relation.from.action) || independentAdvice(relation.to.action))) return false;
  for (const scoped of synsem.cont.scopedAdministrations ?? []) {
    const condition = scoped.condition;
    const targets = condition.targetRanges ?? [{ start: condition.targetStart, end: condition.targetEnd }];
    const from = targets.some(target => contains(target, relation.from.sourceRange));
    const to = targets.some(target => contains(target, relation.to.sourceRange));
    // A condition scopes a coordinated program; punctuation does not add order.
    if (relation.implicit && from && to) return false;
    // A timed Repeat with no independent object references its actual
    // measured antecedent. A delimiter before the whole condition can
    // close that dependency, but cannot sequence two unrelated actions.
    if (!from && to && relation.implicit && relation.kind === AdviceRelation.Then &&
        relation.sourceRange.end <= condition.sourceStart && relation.to.action &&
        timedRepeat(scoped) && selectedActionOrigin(condition.frames[0]) === selectedActionOrigin(relation.to.action) &&
        ownsSelectedAmount(synsem, relation.from)) continue;
    // A separate conditional consequent is not sequenced by punctuation or
    // by its own THEN marker. An explicit sequence preceding the entire
    // conditional still connects the two selected actions.
    if (!from && to && relation.from.sourceRange.end <= condition.sourceStart &&
        condition.sourceEnd <= relation.to.sourceRange.start &&
        (relation.implicit || relation.kind !== AdviceRelation.Then ||
          relation.sourceRange.end > condition.sourceStart)) return false;
  }
  return true;
}

/** An unowned Immediate event can compose with the following phrase
 * first. In either grouping only its exact extent may intervene between
 * the selected Amount and the start of the Repeat program. */
function immediateRepeatBoundary(
  left: HpsgSign, right: HpsgSign, repeat: AdviceFrame, guarded: boolean
): TextRange | undefined {
  const end = right.tokens[0].sourceStart;
  if (left.synsem.head.schedule?.when?.[0] === EventTiming.Immediate)
    return { start: left.tokens[left.tokens.length - 1].sourceEnd, end };
  if (guarded || left.synsem.head.schedule?.when || end >= repeat.span.start) return;
  const anchor = right.synsem.valence.temporal?.eventAnchors?.[0];
  if (!anchor || anchor.owner || anchor.event !== EventTiming.Immediate || anchor.sourceRange.start !== end) return;
  const next = right.tokens.findIndex(t => t.sourceEnd === anchor.sourceRange.end) + 1;
  if (next && right.tokens[next]?.sourceStart === repeat.span.start)
    return { start: anchor.sourceRange.end, end: repeat.span.start };
}

/** Adjacent completed procedural daughters close the grammar's implicit
 * sequence. The actual boundary Actions, rather than source text or a later
 * graph traversal, own the relation. */
export function completeImplicitProcedureSequence(
  left: HpsgSign, right: HpsgSign, synsem: HpsgSynsem,
  inheritedContent?: Pick<HpsgSynsem["cont"], "instructionRelations" | "instructionRelationMarkers">
): HpsgSynsem {
  if (left.span.end !== right.span.start ||
      left.consumedTokenIndices.length !== left.span.end - left.span.start ||
      right.consumedTokenIndices.length !== right.span.end - right.span.start ||
      synsem.valence.instructionCondition || synsem.cont.clinicalAdjunct?.condition)
    return synsem;
  // An immediate amount can precede a whole guarded Repeat without
  // punctuation. The first daughter of the guarded program supplies
  // the boundary. With a postposed predicate the Repeat itself begins
  // that program. Its actual antecedent can be a headless Amount.
  const scope = right.synsem.cont.scopedAdministrations;
  const initial = left.synsem.head.dose;
  if (initial && (!synsem.valence.prn || left.synsem.valence.prn && !right.synsem.valence.prn) &&
      synsem.head.schedule?.when?.[0] === EventTiming.Immediate) {
    const anonymous = !left.synsem.head.method && !initial.actionBinding &&
      left.synsem.valence.temporal?.doseRanges?.length === 1;
    const guarded = scope?.length === 1 ? scope[0] : undefined;
    const guard = guarded?.condition, actions = synsem.valence.instructionActions;
    const repeat = guarded ? timedRepeat(guarded) : !scope?.length && actions &&
      (anonymous && actions.length === 1 || initial.actionBinding && actions.length === 2)
      ? actions[actions.length - 1] : undefined;
    const boundary = repeat && !repeat.modality && immediateRepeatBoundary(left, right, repeat, !!guard);
    if (repeat && boundary && (guard
        ? (guard.relation === AdviceRelation.If || guard.relation === AdviceRelation.When) &&
          (guard.sourceStart === boundary.end && guard.sourceEnd <= repeat.span.start ||
           // A local Time can follow the postposed predicate.
           anonymous && repeat.span.start === boundary.end && repeat.span.start < guard.sourceStart)
        : repeat.span.start === boundary.end && repeat.predicate.semanticClass === "repeat" &&
          (anonymous && isMeasuredFollowUpAdministration(repeat) || repeat.force === AdviceForce.Sequence &&
           repeat.polarity !== AdvicePolarity.Negate && repeat.args.length === 1 && isElapsedRepeatReference(repeat.args[0])))) {
      const from = endpoints(left).find(e => ownsAdministrationAmount(left, e));
      if (from && boundary.start <= boundary.end) {
        const relation: HpsgInstructionRelation = { kind: AdviceRelation.Then, from,
          to: { action: repeat, sourceRange: selectedActionOrigin(repeat).span }, implicit: true,
          sourceRange: boundary };
        const inherited = inheritedContent ?? mergeInstructionRelationContent(left.synsem, right.synsem);
        if (!inherited.instructionRelationMarkers?.length && permitted(relation, synsem)) {
          const relations = inherited.instructionRelations?.slice() ?? [];
          appendRelation(relations, relation);
          return { ...synsem, cont: { ...synsem.cont, ...inherited, instructionRelations: relations } };
        }
      }
    }
  }
  // A local PRN on the immediate dose does not cancel the selected
  // timed reference above. It still blocks ordinary procedure ordering.
  if (synsem.valence.prn) return synsem;
  const members = synsem.valence.instructionActions;
  const origins = members && orderedActionOrigins(members);
  const boundaryAction = (sign: HpsgSign, preceding: boolean): AdviceFrame | undefined => {
    const boundary = preceding ? sign.tokens[sign.tokens.length - 1]?.sourceEnd : sign.tokens[0]?.sourceStart;
    let selected: AdviceFrame | undefined;
    for (const action of sign.synsem.valence.instructionActions ?? []) {
      if ((preceding ? action.span.end : action.span.start) !== boundary) continue;
      const current = members && currentEndpointAction(members, origins, action);
      if (!current || current.span.start !== action.span.start || current.span.end !== action.span.end)
        continue;
      if (selected && selectedActionOrigin(selected) !== selectedActionOrigin(current)) return undefined;
      selected = current;
    }
    return selected;
  };
  const from = boundaryAction(left, true), to = boundaryAction(right, false);
  if (!from || !to || selectedActionOrigin(from) === selectedActionOrigin(to) ||
      from.force !== AdviceForce.Sequence || to.force !== AdviceForce.Sequence ||
      from.polarity === AdvicePolarity.Negate || to.polarity === AdvicePolarity.Negate ||
      from.modality || to.modality) return synsem;
  const scoped = synsem.cont.scopedAdministrations;
  if (scoped?.length) {
    // A preposed guard can close on the preceding procedure alone. Its
    // separately anchored course continuation still follows that procedure.
    // A shared or independently qualified pair has no implicit order.
    const guard = scoped[0].condition;
    if (scoped.length !== 1 || guard.relation !== AdviceRelation.If ||
        guard.frames.length !== 1 || guard.frames[0] !== from ||
        guard.sourceEnd > from.span.start || guard.targetStart !== from.span.start ||
        guard.targetEnd !== from.span.end || to.predicate.semanticClass !== "course" ||
        !to.args.some(argument => argument.role === AdviceArgumentRole.Activity &&
          argument.relation === AdviceRelation.After && argument.span &&
          contains(to.span, argument.span))) return synsem;
  }
  const fromEndpoint = { action: from, sourceRange: selectedActionOrigin(from).span };
  const toEndpoint = { action: to, sourceRange: selectedActionOrigin(to).span };
  const administration = (sign: HpsgSign, endpoint: HpsgInstructionRelationEndpoint): boolean =>
    ownsAdministrationAmount(sign, endpoint) || Boolean(sign.synsem.head.method?.headClass === "administration" &&
      sign.synsem.head.method.sourceRange && endpoint.action &&
      contains(endpoint.action.span, sign.synsem.head.method.sourceRange));
  if (administration(left, fromEndpoint) || administration(right, toEndpoint)) return synsem;
  const kind = getUniqueAdviceRelationByGrammarFeature("defaultSequenceRelation");
  if (!kind) return synsem;
  const relation: HpsgInstructionRelation = { kind, from: fromEndpoint, to: toEndpoint,
    sourceRange: { start: from.span.end, end: to.span.start }, implicit: true };
  if (!permitted(relation, synsem)) return synsem;
  const inherited = inheritedContent ?? mergeInstructionRelationContent(left.synsem, right.synsem);
  if (inherited.instructionRelationMarkers?.some(marker =>
      relation.sourceRange.start <= marker.sourceRange.start &&
      marker.sourceRange.end <= relation.sourceRange.end)) return synsem;
  const relations = inherited.instructionRelations?.slice() ?? [];
  appendRelation(relations, relation);
  return { ...synsem, cont: { ...synsem.cont, ...inherited, instructionRelations: relations } };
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
function pushUniqueMarker(markers: HpsgInstructionRelationMarker[], marker: HpsgInstructionRelationMarker): void {
  for (let i = 0; i < markers.length; i++) {
    const item = markers[i];
    if (item.kind === marker.kind &&
        item.sourceRange.start === marker.sourceRange.start && item.sourceRange.end === marker.sourceRange.end) return;
  }
  markers.push(marker);
}

/** A lexical Repeat can select its measured Duration before the chart
 * consumes the governor token. That token fills the local argument slot
 * between the Amount and Duration. It cannot also order two other events. */
function openRelationMarkers(
  markers: readonly HpsgInstructionRelationMarker[] | undefined, actions: readonly AdviceFrame[] | undefined
): readonly HpsgInstructionRelationMarker[] | undefined {
  if (!markers?.length || !actions?.length) return markers;
  let open: HpsgInstructionRelationMarker[] | undefined;
  for (let i = markers.length - 1; i >= 0; i--) {
    const { kind, sourceRange, implicit } = markers[i];
    if (implicit || kind !== AdviceRelation.After && kind !== AdviceRelation.In) continue;
    for (const action of actions) {
      if (!isDirectElapsedRepeat(action)) continue;
      const [amount, time] = action.args;
      if (time.relation !== kind || !amount.span || !time.span ||
          amount.span.end > sourceRange.start || sourceRange.end > time.span.start) continue;
      if (markers.length === 1) return undefined;
      if (!open) open = markers.slice();
      open.splice(i, 1);
      break;
    }
  }
  return open?.length === 0 ? undefined : open ?? markers;
}

export function mergeInstructionRelationContent(left: HpsgSynsem, right: HpsgSynsem):
  Pick<HpsgSynsem["cont"], "instructionRelations" | "instructionRelationMarkers"> {
  const leftRels = left.cont.instructionRelations, rightRels = right.cont.instructionRelations;
  const leftMarks = openRelationMarkers(left.cont.instructionRelationMarkers, right.valence.instructionActions);
  const rightMarks = openRelationMarkers(right.cont.instructionRelationMarkers, left.valence.instructionActions);
  if (!leftRels?.length && !rightRels?.length && !leftMarks?.length && !rightMarks?.length)
    return EMPTY_RELATION_CONTENT;
  let instructionRelations: readonly HpsgInstructionRelation[] | undefined;
  if (leftRels?.length && rightRels?.length) {
    const relations: HpsgInstructionRelation[] = [];
    for (let i = 0; i < leftRels.length; i++) appendRelation(relations, leftRels[i]);
    for (let i = 0; i < rightRels.length; i++) appendRelation(relations, rightRels[i]);
    instructionRelations = relations;
  } else if (leftRels?.length) {
    if (leftRels.length === 1) instructionRelations = leftRels;
    else {
      const relations: HpsgInstructionRelation[] = [];
      for (let i = 0; i < leftRels.length; i++) appendRelation(relations, leftRels[i]);
      instructionRelations = relations;
    }
  } else if (rightRels?.length) {
    if (rightRels.length === 1) instructionRelations = rightRels;
    else {
      const relations: HpsgInstructionRelation[] = [];
      for (let i = 0; i < rightRels.length; i++) appendRelation(relations, rightRels[i]);
      instructionRelations = relations;
    }
  }
  let instructionRelationMarkers: readonly HpsgInstructionRelationMarker[] | undefined;
  if (leftMarks?.length && rightMarks?.length) {
    const markers: HpsgInstructionRelationMarker[] = [];
    for (let i = 0; i < leftMarks.length; i++) pushUniqueMarker(markers, leftMarks[i]);
    for (let i = 0; i < rightMarks.length; i++) pushUniqueMarker(markers, rightMarks[i]);
    instructionRelationMarkers = markers;
  } else if (leftMarks?.length) {
    if (leftMarks.length === 1) instructionRelationMarkers = leftMarks;
    else {
      const markers: HpsgInstructionRelationMarker[] = [];
      for (let i = 0; i < leftMarks.length; i++) pushUniqueMarker(markers, leftMarks[i]);
      instructionRelationMarkers = markers;
    }
  } else if (rightMarks?.length) {
    if (rightMarks.length === 1) instructionRelationMarkers = rightMarks;
    else {
      const markers: HpsgInstructionRelationMarker[] = [];
      for (let i = 0; i < rightMarks.length; i++) pushUniqueMarker(markers, rightMarks[i]);
      instructionRelationMarkers = markers;
    }
  }
  return { instructionRelations, instructionRelationMarkers };
}


type NativeRelationEndpoint = AdviceFrame | TextRange;

function nativeEndpointRange(value: NativeRelationEndpoint): TextRange {
  return "span" in value ? selectedActionOrigin(value).span : value;
}

function endpointNamesNative(endpoint: HpsgInstructionRelationEndpoint, value: NativeRelationEndpoint): boolean {
  return "span" in value
    ? !!endpoint.action && (endpoint.action === value || selectedActionOrigin(endpoint.action) === selectedActionOrigin(value))
    : !endpoint.action && endpoint.sourceRange.start === value.start && endpoint.sourceRange.end === value.end;
}

function nativeEndpointsEqual(left: NativeRelationEndpoint, right: NativeRelationEndpoint): boolean {
  return "span" in left && "span" in right
    ? left === right || selectedActionOrigin(left) === selectedActionOrigin(right)
    : !("span" in left) && !("span" in right) && left.start === right.start && left.end === right.end;
}

function materializeNativeEndpoint(value: NativeRelationEndpoint): HpsgInstructionRelationEndpoint {
  return "span" in value ? { action: value, sourceRange: selectedActionOrigin(value).span }
    : { sourceRange: value, administration: true };
}

function actionCoversRange(sign: HpsgSign, range: TextRange): boolean {
  const actions = sign.synsem.valence.instructionActions;
  if (actions) for (const action of actions) if (contains(selectedActionOrigin(action).span, range)) return true;
  return false;
}

/** Select the existing endpoint fact in the original Action/Method/Amount
 * order. The discarded list of endpoint records is never constructed. */
function nativeBoundaryEndpoint(sign: HpsgSign, boundary: number, before: boolean): NativeRelationEndpoint | undefined {
  let selected: NativeRelationEndpoint | undefined;
  let selectedBoundary = before ? -Infinity : Infinity;
  const actions = sign.synsem.valence.instructionActions;
  const ordered = actions && orderedActionOrigins(actions);
  if (actions && ordered) {
    const i = orderedBoundary(ordered, boundary, before);
    if (i >= 0 && i < ordered.length) {
      selected = actions[i];
      selectedBoundary = before ? ordered[i].span.end : ordered[i].span.start;
    }
  } else if (actions) for (let i = 0; i < actions.length; i++) {
    const action = actions[i];
    const range = selectedActionOrigin(action).span;
    const value = before ? range.end : range.start;
    if (before ? value <= boundary && value > selectedBoundary : boundary <= value && value < selectedBoundary) {
      selected = action; selectedBoundary = value;
    }
  }
  const { method, dose } = sign.synsem.head;
  let methodRange: TextRange | undefined;
  let methodRangeChecked = false;
  if (method?.headClass !== "procedure" && method?.sourceRange) {
    const mr = method.sourceRange;
    const value = before ? mr.end : mr.start;
    if (before ? value <= boundary && value > selectedBoundary : boundary <= value && value < selectedBoundary) {
      methodRangeChecked = true;
      if (!actionCoversRange(sign, mr)) {
        methodRange = mr;
        selected = mr; selectedBoundary = value;
      }
    }
  }
  const ranges = dose && dose.attachmentClass !== "procedure" ? sign.synsem.valence.temporal?.doseRanges : undefined;
  if (ranges) amount: for (let index = 0; index < ranges.length; index++) {
    const range = ranges[index];
    const value = before ? range.end : range.start;
    if (!(before ? value <= boundary && value > selectedBoundary : boundary <= value && value < selectedBoundary))
      continue;
    if (!methodRangeChecked && method?.headClass !== "procedure" && method?.sourceRange) {
      methodRangeChecked = true;
      if (!actionCoversRange(sign, method.sourceRange)) methodRange = method.sourceRange;
    }
    if (actionCoversRange(sign, range) || methodRange && contains(methodRange, range)) continue;
    // A previously covered range has a covering predecessor of its own.
    // Transitivity therefore preserves the original endpoint-list condition.
    for (let prior = 0; prior < index; prior++) if (contains(ranges[prior], range)) continue amount;
    selected = range; selectedBoundary = value;
  }
  return selected;
}

/** One native edge change plus inherited components. Slots borrow actual
 * records; filtering and insertion need no speculative parent arrays. */
class NativeInstructionRelationView implements HpsgInstructionRelationView {
  readonly relationSlots: number;
  readonly markerSlots: number;
  private readonly insertion: number;

  constructor(
    private readonly inheritedRelations: readonly HpsgInstructionRelation[] | undefined,
    private readonly inheritedMarkers: readonly HpsgInstructionRelationMarker[] | undefined,
    private readonly removedMarker: number,
    private readonly edge: HpsgInstructionRelation | undefined,
    private readonly replaced: number
  ) {
    const inheritedLength = inheritedRelations?.length ?? 0;
    const remaining = inheritedLength - (replaced >= 0 ? 1 : 0);
    let insertion = replaced >= 0 ? replaced : inheritedLength;
    if (edge) {
      while (insertion > 0 && compareRelation(this.inheritedAt(insertion - 1), edge) > 0) insertion--;
      while (insertion < remaining && compareRelation(edge, this.inheritedAt(insertion)) > 0) insertion++;
    }
    this.insertion = insertion;
    this.relationSlots = remaining + (edge ? 1 : 0);
    this.markerSlots = inheritedMarkers?.length ?? 0;
  }

  private inheritedAt(index: number): HpsgInstructionRelation {
    return this.inheritedRelations![this.replaced >= 0 && index >= this.replaced ? index + 1 : index];
  }

  relationAtSlot(index: number): HpsgInstructionRelation | undefined {
    const relation = this.edge && index === this.insertion ? this.edge
      : this.inheritedAt(this.edge && index > this.insertion ? index - 1 : index);
    // This view is constructed only when every scoped domain is absent.
    return relation.implicit && (independentAdvice(relation.from.action) || independentAdvice(relation.to.action))
      ? undefined : relation;
  }

  markerAtSlot(index: number): HpsgInstructionRelationMarker | undefined {
    return index === this.removedMarker ? undefined : this.inheritedMarkers![index];
  }

  materialize(synsem: HpsgSynsem): HpsgSynsem {
    const relations: HpsgInstructionRelation[] = [];
    for (let index = 0; index < this.relationSlots; index++) {
      const relation = this.relationAtSlot(index);
      if (relation) relations.push(relation);
    }
    const markers: HpsgInstructionRelationMarker[] = [];
    for (let index = 0; index < this.markerSlots; index++) {
      const marker = this.markerAtSlot(index);
      if (marker) markers.push(marker);
    }
    return { ...synsem, cont: { ...synsem.cont,
      instructionRelations: relations.length ? relations : undefined,
      instructionRelationMarkers: markers.length ? markers : undefined
    } };
  }
}

/** Solve the native single-boundary relation domain without materializing its
 * parent lists. Undefined leaves other shapes with the original operator;
 * null is the original measured-administration constraint refusal. */
export function prepareInstructionRelationView(
  left: HpsgSign, right: HpsgSign, synsem: HpsgSynsem,
  inherited: Pick<HpsgSynsem["cont"], "instructionRelations" | "instructionRelationMarkers"> | undefined
): HpsgInstructionRelationView | null | undefined {
  if (!inherited || left.span.end !== right.span.start || synsem.valence.prn ||
      synsem.cont.scopedAdministrations?.length || left.synsem.cont.scopedAdministrations?.length ||
      right.synsem.cont.scopedAdministrations?.length) return undefined;
  const relations = inherited.instructionRelations, markers = inherited.instructionRelationMarkers;
  if (!relations?.length && !markers?.length) return undefined;
  const actions = synsem.valence.instructionActions;
  const ordered = actions && orderedActionOrigins(actions);
  let actionOrigins: AdviceFrame[] | undefined;
  // Existing endpoints remain the same actual current Action records. A
  // genuine rebinding continues through the existing complete operator.
  if (relations && actions?.length) for (let r = 0; r < relations.length; r++) {
    const relation = relations[r];
    for (let side = 0; side < 2; side++) {
      const endpointAction = side ? relation.to.action : relation.from.action;
      if (!endpointAction) continue;
      const origin = selectedActionOrigin(endpointAction);
      if (ordered) {
        // The full operator would change the endpoint only on a different
        // current frame with this origin. Absence leaves the edge intact.
        const at = originPosition(ordered, origin);
        if (at >= 0 && actions[at] !== endpointAction) return undefined;
        continue;
      }
      for (let i = 0; i < actions.length; i++) {
        // The full operator selects the first exact-or-origin match. Preserve
        // that order if a refined reading precedes the original Action.
        if (actions[i] === endpointAction) break;
        if (!actionOrigins) {
          actionOrigins = new Array<AdviceFrame>(actions.length);
          for (let a = 0; a < actions.length; a++) actionOrigins[a] = selectedActionOrigin(actions[a]);
        }
        if (actionOrigins[i] === origin) return undefined;
      }
    }
  }
  let removedMarker = -1, replaced = -1;
  let edge: HpsgInstructionRelation | undefined;
  if (markers) for (let index = 0; index < markers.length; index++) {
    const marker = markers[index];
    const from = nativeBoundaryEndpoint(left, marker.sourceRange.start, true);
    const to = nativeBoundaryEndpoint(right, marker.sourceRange.end, false);
    if (!from || !to || nativeEndpointsEqual(from, to)) continue;
    if (removedMarker >= 0) return undefined;
    removedMarker = index;
    let duplicate = -1;
    if (relations) for (let prior = 0; prior < relations.length; prior++) {
      const relation = relations[prior];
      if (relation.kind === marker.kind && endpointNamesNative(relation.from, from) && endpointNamesNative(relation.to, to)) {
        duplicate = prior; break;
      }
    }
    const fromEndpoint = materializeNativeEndpoint(from), toEndpoint = materializeNativeEndpoint(to);
    if (!marker.implicit && marker.kind === AdviceRelation.Then &&
        ownsAdministrationAmount(left, fromEndpoint) && ownsAdministrationAmount(right, toEndpoint)) return null;
    if (duplicate < 0 || relations![duplicate].implicit && !marker.implicit) {
      edge = marker.implicit
        ? { kind: marker.kind, from: fromEndpoint, to: toEndpoint, sourceRange: marker.sourceRange, implicit: true }
        : { kind: marker.kind, from: fromEndpoint, to: toEndpoint, sourceRange: marker.sourceRange };
      replaced = duplicate;
    }
  }
  // A nested Event may already own this temporal edge. Only its original
  // no-change append is inherited; a new or stronger edge needs its full owner.
  const events = synsem.cont.eventSelections;
  if (events) for (let e = 0; e < events.length; e++) {
    const event = events[e];
    if (!event.owner) continue;
    let owner: AdviceFrame | undefined;
    let ownerChecked = false;
    const daughters = event.daughters;
    for (let d = 0; d < daughters.length; d++) {
      const daughter = daughters[d];
      const action = daughter.nominal.action ?? daughter.nominal.administrationRange;
      if (!action || !daughter.relation || !relationHasSemanticClass(daughter.relation as AdviceRelation, "temporal")) continue;
      if (!ownerChecked) {
        ownerChecked = true;
        if (actions?.length) {
          const eventOrigin = selectedActionOrigin(event.owner);
          if (ordered) {
            const at = originPosition(ordered, eventOrigin);
            if (at >= 0) owner = actions[at];
          } else if (actionOrigins) {
            for (let i = 0; i < actionOrigins.length; i++) {
              if (actionOrigins[i] === eventOrigin) { owner = actions[i]; break; }
            }
          } else {
            for (let i = 0; i < actions.length; i++) {
              if (actions[i] === event.owner || selectedActionOrigin(actions[i]) === eventOrigin) {
                owner = actions[i]; break;
              }
            }
          }
        }
      }
      if (!owner) break;
      let present = false;
      if (relations) for (let index = 0; index < relations.length; index++) {
        if (index === replaced) continue;
        const relation = relations[index];
        if (relation.kind === daughter.relation && endpointNamesNative(relation.from, owner) && endpointNamesNative(relation.to, action)) {
          if (relation.implicit) return undefined;
          present = true; break;
        }
      }
      if (!present && edge && edge.kind === daughter.relation &&
          endpointNamesNative(edge.from, owner) && endpointNamesNative(edge.to, action)) {
        if (edge.implicit) return undefined;
        present = true;
      }
      if (!present) return undefined;
    }
  }
  return new NativeInstructionRelationView(relations, markers, removedMarker, edge, replaced);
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
    if (event.owner && event.daughters.some(daughter => daughter.nominal.action || daughter.nominal.administrationRange))
      (nestedEvents ??= []).push(event);
  }
  if (!left.synsem.cont.instructionRelationMarkers?.length && !right.synsem.cont.instructionRelationMarkers?.length &&
      !left.synsem.cont.instructionRelations?.length && !right.synsem.cont.instructionRelations?.length && !nestedEvents)
    return synsem;
  const inherited = inheritedContent ?? mergeInstructionRelationContent(left.synsem, right.synsem);
  const currentActions = synsem.valence.instructionActions;
  const currentOrigins = currentActions && orderedActionOrigins(currentActions);
  const selectedEndpoint = (endpoint: HpsgInstructionRelationEndpoint) => {
    if (!endpoint.action || !currentActions) return endpoint;
    const action = currentEndpointAction(currentActions, currentOrigins, endpoint.action);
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
        to.action.polarity !== AdvicePolarity.Negate &&
        right.synsem.valence.instructionDirectives?.some(directive => !directive.dependent &&
          (directive.explicit && to!.action!.force === AdviceForce.Instruction ||
           directive.directObjectCategory === "recipient" && to!.action!.force === AdviceForce.Sequence &&
           !directive.directObjectCoordinations?.length && isMeasuredFollowUpAdministration(from!.action!)) &&
          selectedActionOrigin(directive.frame) === selectedActionOrigin(to!.action!))) {
      for (const { condition } of left.synsem.cont.scopedAdministrations ?? []) {
        // After an already closed dependent administration, a finite
        // predicate can open the following communication directive. A bare
        // indication, an exception or an exclusive guard stays with its dose.
        const predicate = condition.predicateDaughter?.predicate;
        if (to.action.force === AdviceForce.Sequence && (condition.relation !== AdviceRelation.If ||
            condition.predicateDaughter?.restrictive || !predicate ||
            !("operator" in predicate) && !predicate.aspect)) continue;
        if (predicate && condition.targetEnd <= condition.sourceStart &&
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
    const action = daughter.nominal.action ?? daughter.nominal.administrationRange;
    if (!action || !daughter.relation || !relationHasSemanticClass(daughter.relation as AdviceRelation, "temporal")) continue;
    const owner = currentActions && currentEndpointAction(currentActions, currentOrigins, event.owner!);
    if (!owner) continue;
    // The selected governor owns its actual tokens, not the whitespace up
    // to its nominal. A Thai governor may be directly attached to its verb.
    let first: HpsgSign["tokens"][number] | undefined, last: HpsgSign["tokens"][number] | undefined;
    for (const sign of [left, right]) for (const token of sign.tokens) {
      if (token.index < daughter.start || token.index >= daughter.nominal.start) continue;
      if (!first || token.index < first.index) first = token;
      if (!last || token.index > last.index) last = token;
    }
    const sourceRange = first && last
      ? { start: first.sourceStart, end: last.sourceEnd }
      : { start: event.source.start, end: nativeEndpointRange(action).start };
    appendRelation(relations, { kind: daughter.relation as AdviceRelation,
      from: { action: owner, sourceRange: selectedActionOrigin(owner).span },
      to: materializeNativeEndpoint(action), sourceRange });
  }
  const selected = relations.filter(relation => permitted(relation, synsem));
  // An open temporal complement cannot reach across an overt sequencer to
  // reuse its successor. Only markers discharged here share both endpoint
  // records from the two daughter lists. A completed dependency stays local.
  if (inherited.instructionRelationMarkers && inherited.instructionRelationMarkers.length > 1)
    for (const sequence of selected) {
      if (sequence.implicit || sequence.kind !== AdviceRelation.Then) continue;
      for (const link of selected)
        if (link.from === sequence.from && link.to === sequence.to && !link.implicit &&
            link.sourceRange.end <= sequence.sourceRange.start &&
            relationHasSemanticClass(link.kind, "temporal") && relationHasGrammarFeature(link.kind, "timeComplement"))
          return undefined;
    }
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
