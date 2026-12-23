import { selectedActionDescendsFrom, selectedActionOrigin } from "../action-origin";
import { conditionInputCoverage, conditionInputToken, type HpsgConditionInput } from "./condition-input";
import { JoinedCoverage, SourceCursor } from "./source-history";
import type { HpsgInstructionRelationView } from "./native-relation-projection";
import type { NativeUnificationSource } from "./unification-contracts";
import { isCadenceArgument, isRepeatTime } from "./cadence-argument";
import { isDirectElapsedRepeat, isElapsedRepeatReference, selectsRepeatDose, isMeasuredFollowUpAdministration } from "../instruction-concept-terminology";
import { LexKind } from "../lexer/token-types";
import { AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, EventTiming, type AdviceFrame, type TextRange } from "../types";
import { getUniqueAdviceRelationByGrammarFeature, relationHasGrammarFeature, relationHasSemanticClass } from "../relation-terminology";
import { selectedActionOccurrences, hasOrderedActionOrigins, orderedOriginPosition } from "./action-binding";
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
  function project(sign: HpsgConditionInput, before: boolean) {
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
    const start = conditionInputToken(sign.tokens, 0)?.sourceStart;
    const end = conditionInputToken(sign.tokens, sign.tokens.length - 1)?.sourceEnd;
    if (start === undefined || end === undefined ||
        marker && (marker.sourceRange.start < start || marker.sourceRange.end > end)) return;
    for (const range of ranges) if (range.start < start || range.end > end) return;
    const verb = head.method?.sourceRange;
    if (verb && (verb.start < start || verb.end > end)) return;
    // Without a local marker, the adjacent sister must carry it.
    // No endpoint outside these token edges may replace the Amount.
    const edge = before ? end : start;
    const at = marker ? before ? marker.sourceRange.start : marker.sourceRange.end : edge;
    const endpoint = selectedBoundaryEndpoint(sign, at, before);
    if (endpoint && ownsAdministrationAmount(sign, materializeNativeEndpoint(endpoint)))
      return marker ? Role.MarkedAmount : Role.Amount;
  }
  return {
    left: sign => project(sign, true),
    right: sign => project(sign, false),
    sourceTerm(payload, before) {
      const source = payload as NativeUnificationSource;
      const input = source.nativeSign ?? ("conditionInput" in source ? source.conditionInput : undefined);
      // Retained sources without this input carry selected Actions,
      // which the original projection excludes.
      return input ? project(input, before) : undefined;
    },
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
export function ownsAdministrationAmount(sign: HpsgConditionInput, endpoint: HpsgInstructionRelationEndpoint): boolean {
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
function orderedBoundary(actions: readonly AdviceFrame[], at: number, before: boolean): number {
  let lo = 0, hi = actions.length;
  while (lo < hi) {
    const middle = lo + Math.floor((hi - lo) / 2), range = selectedActionOrigin(actions[middle]).span;
    if (before ? range.end <= at : range.start < at) lo = middle + 1;
    else hi = middle;
  }
  return before ? lo - 1 : lo;
}

function currentEndpointAction(
  actions: readonly AdviceFrame[], ordered: boolean | undefined, target: AdviceFrame
): AdviceFrame | undefined {
  const origin = selectedActionOrigin(target);
  if (ordered) {
    const at = orderedOriginPosition(actions, origin);
    return at < 0 ? undefined : actions[at];
  }
  return actions.find(frame => frame === target || selectedActionOrigin(frame) === origin);
}

/** A new edge names the completed occurrence only when the selected
 * constructor actually descends from that daughter. Equal origins alone
 * cannot choose between independent readings. Keep the authored range. */
function publishedEndpoint(endpoint: HpsgInstructionRelationEndpoint,
  actions: readonly AdviceFrame[] | undefined): HpsgInstructionRelationEndpoint {
  if (!endpoint.action || !actions) return endpoint;
  const action = selectedActionOccurrences(actions).current(endpoint.action);
  return action && action !== endpoint.action ? { ...endpoint, action } : endpoint;
}

function endpoints(sign: HpsgConditionInput): HpsgInstructionRelationEndpoint[] {
  const result: HpsgInstructionRelationEndpoint[] = [];
  const actions = sign.synsem.valence.instructionActions;
  const ordered = actions && hasOrderedActionOrigins(actions);
  if (actions) for (let i = 0; i < actions.length; i++) {
    const action = actions[i], origin = selectedActionOrigin(action);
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
  left: HpsgConditionInput, right: HpsgConditionInput, repeat: AdviceFrame, guarded: boolean
): TextRange | undefined {
  const end = conditionInputToken(right.tokens, 0)!.sourceStart;
  if (left.synsem.head.schedule?.when?.[0] === EventTiming.Immediate)
    return { start: conditionInputToken(left.tokens, left.tokens.length - 1)!.sourceEnd, end };
  if (guarded || left.synsem.head.schedule?.when || end >= repeat.span.start) return;
  const anchor = right.synsem.valence.temporal?.eventAnchors?.[0];
  if (!anchor || anchor.owner || anchor.event !== EventTiming.Immediate || anchor.sourceRange.start !== end) return;
  const cursor = new SourceCursor(right.tokens);
  for (let token = cursor.next(); token !== undefined; token = cursor.next()) {
    if (token.sourceEnd !== anchor.sourceRange.end) continue;
    if (cursor.next()?.sourceStart === repeat.span.start)
      return { start: anchor.sourceRange.end, end: repeat.span.start };
    break;
  }
}

/** Adjacent completed procedural daughters close the grammar's implicit
 * sequence. The actual boundary Actions, rather than source text or a later
 * graph traversal, own the relation. */
export function completeImplicitProcedureSequence(
  left: HpsgConditionInput, right: HpsgConditionInput, synsem: HpsgSynsem,
  inheritedContent?: Pick<HpsgSynsem["cont"], "instructionRelations" | "instructionRelationMarkers">
): HpsgSynsem {
  if (left.span.end !== right.span.start ||
      conditionInputCoverage(left).length !== left.span.end - left.span.start ||
      conditionInputCoverage(right).length !== right.span.end - right.span.start ||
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
  const ordered = members && hasOrderedActionOrigins(members);
  const boundaryAction = (sign: HpsgConditionInput, preceding: boolean): AdviceFrame | undefined => {
    const boundary = preceding ? conditionInputToken(sign.tokens, sign.tokens.length - 1)?.sourceEnd
      : conditionInputToken(sign.tokens, 0)?.sourceStart;
    let selected: AdviceFrame | undefined;
    for (const action of sign.synsem.valence.instructionActions ?? []) {
      if ((preceding ? action.span.end : action.span.start) !== boundary) continue;
      const current = members && currentEndpointAction(members, ordered, action);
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
  const administration = (sign: HpsgConditionInput, endpoint: HpsgInstructionRelationEndpoint): boolean =>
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
export function hasOpenInstructionRelation(synsem: HpsgSynsem, selected?: HpsgInstructionRelationMarker): boolean {
  return Boolean(synsem.cont.instructionRelationMarkers?.some(marker =>
    marker !== selected && !marker.implicit && relationHasSemanticClass(marker.kind, "temporal")));
}

const EMPTY_RELATION_CONTENT: Pick<
  HpsgSynsem["cont"], "instructionRelations" | "instructionRelationMarkers"
> = {};

/** Merge only already selected constituents. No source lookup or lexical recognition. */
/** Merge selected edges by the same endpoints as sameEndpoint. Strictly
 * increasing origin starts already prove distinct sources, including
 * refined Actions whose current spans differ from their origins. */
function mergeRelations(
  left: readonly HpsgInstructionRelation[] | undefined,
  right: readonly HpsgInstructionRelation[] | undefined
): readonly HpsgInstructionRelation[] | undefined {
  if (!left?.length && !right?.length) return;
  const split = left?.length ?? 0, count = split + (right?.length ?? 0);
  if (count === 1) return split ? left : right;
  const edges = left?.length ? right?.length ? left.concat(right) : left.slice() : right!.slice();
  let prior = -Infinity;
  for (let i = 0; i < count; i++) {
    const from = edges[i].from;
    const start = from.action ? selectedActionOrigin(from.action).span.start : from.sourceRange.start;
    if (start <= prior || i && compareRelation(edges[i - 1], edges[i]) > 0) return indexedRelations(edges);
    prior = start;
  }
  return edges;
}

function indexedRelations(edges: HpsgInstructionRelation[]): HpsgInstructionRelation[] {
  const origins = new Map<AdviceFrame, number>();
  function endpoint(value: HpsgInstructionRelationEndpoint): string {
    if (!value.action) return value.sourceRange.start + ":" + value.sourceRange.end;
    const action = selectedActionOrigin(value.action);
    let id = origins.get(action);
    if (id === undefined) origins.set(action, id = origins.size);
    return "a" + id;
  }
  const unique = new Map<string, { edge: HpsgInstructionRelation; order: number }>();
  for (let i = 0; i < edges.length; i++) {
    const edge = edges[i], key = endpoint(edge.from) + "/" + endpoint(edge.to) + "/" + edge.kind;
    const saved = unique.get(key);
    if (!saved) unique.set(key, { edge, order: i });
    else if (saved.edge.implicit && !edge.implicit) {
      // appendRelation moves a replacement only past strictly ordered
      // peers. Enter an equal group from below at its front, from above
      // at its end, or retain the old position when the key is unchanged.
      const direction = compareRelation(saved.edge, edge);
      if (direction) saved.order = direction < 0 ? -i : i;
      saved.edge = edge;
    }
  }
  const ordered = Array.from(unique.values());
  ordered.sort((a, b) => compareRelation(a.edge, b.edge) || a.order - b.order);
  edges.length = ordered.length;
  for (let i = 0; i < ordered.length; i++) edges[i] = ordered[i].edge;
  return edges;
}

function markerKey(marker: HpsgInstructionRelationMarker): string {
  return marker.sourceRange.start + ":" + marker.sourceRange.end + ":" + marker.kind;
}

/** Ordered source starts prove distinct marker occurrences directly.
 * A selected or overlapping argument can break that order. Index the
 * prefix once on the first tie or inversion, keeping the first actual
 * marker in daughter order, including its original implicit flag. */
function mergeMarkers(
  left: readonly HpsgInstructionRelationMarker[] | undefined,
  right: readonly HpsgInstructionRelationMarker[] | undefined
): readonly HpsgInstructionRelationMarker[] | undefined {
  if (!left?.length && !right?.length) return;
  const split = left?.length ?? 0, count = split + (right?.length ?? 0);
  if (count === 1) return split ? left : right;
  const result: HpsgInstructionRelationMarker[] = [];
  let keys: Set<string> | undefined;
  for (let i = 0; i < count; i++) {
    const marker = i < split ? left![i] : right![i - split];
    if (!keys && i && marker.sourceRange.start <= result[i - 1].sourceRange.start) {
      keys = new Set();
      for (let j = 0; j < i; j++) keys.add(markerKey(result[j]));
    }
    if (keys) {
      const key = markerKey(marker);
      if (keys.has(key)) continue;
      keys.add(key);
    }
    result.push(marker);
  }
  return result;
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
  const instructionRelations = mergeRelations(leftRels, rightRels);
  const instructionRelationMarkers = mergeMarkers(leftMarks, rightMarks);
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

function materializeNativeEndpoint(value: NativeRelationEndpoint,
  records?: Map<NativeRelationEndpoint, HpsgInstructionRelationEndpoint>): HpsgInstructionRelationEndpoint {
  const prior = records?.get(value);
  if (prior) return prior;
  const endpoint: HpsgInstructionRelationEndpoint = "span" in value
    ? { action: value, sourceRange: selectedActionOrigin(value).span }
    : { sourceRange: value, administration: true };
  records?.set(value, endpoint);
  return endpoint;
}

/** Original constructor for one already selected boundary edge. Callers
 * supply actual current Action occurrences or already published endpoints,
 * not alternative readings sharing an origin. Endpoint and marker ranges
 * retain their original source identities. */
export function selectedInstructionBoundaryRelation(
  marker: HpsgInstructionRelationMarker,
  from: AdviceFrame | HpsgInstructionRelationEndpoint,
  to: AdviceFrame | HpsgInstructionRelationEndpoint
): HpsgInstructionRelation {
  const selectedFrom = "span" in from ? materializeNativeEndpoint(from) : from;
  const selectedTo = "span" in to ? materializeNativeEndpoint(to) : to;
  return marker.implicit
    ? { kind: marker.kind, from: selectedFrom, to: selectedTo, sourceRange: marker.sourceRange, implicit: true }
    : { kind: marker.kind, from: selectedFrom, to: selectedTo, sourceRange: marker.sourceRange };
}

function actionCoversRange(sign: HpsgConditionInput, range: TextRange): boolean {
  const actions = sign.synsem.valence.instructionActions;
  if (actions) for (const action of actions) if (contains(selectedActionOrigin(action).span, range)) return true;
  return false;
}

/** Select the existing endpoint fact in the original Action/Method/Amount
 * order. The discarded list of endpoint records is never constructed. */
function selectedBoundaryEndpoint(sign: HpsgConditionInput, boundary: number, before: boolean): NativeRelationEndpoint | undefined {
  let selected: NativeRelationEndpoint | undefined;
  let selectedBoundary = before ? -Infinity : Infinity;
  const actions = sign.synsem.valence.instructionActions;
  const ordered = actions && hasOrderedActionOrigins(actions);
  if (actions && ordered) {
    const i = orderedBoundary(actions, boundary, before);
    if (i >= 0 && i < actions.length) {
      selected = actions[i];
      const range = selectedActionOrigin(selected).span;
      selectedBoundary = before ? range.end : range.start;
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

/** Original relation-result constructor. Retain the selected containers and
 * their actual relation and marker records without a publication-only copy. */
export function withSelectedInstructionRelations(
  synsem: HpsgSynsem, relations: readonly HpsgInstructionRelation[], markers: readonly HpsgInstructionRelationMarker[]
): HpsgSynsem {
  return { ...synsem, cont: { ...synsem.cont,
    instructionRelations: relations.length ? relations : undefined,
    instructionRelationMarkers: markers.length ? markers : undefined
  } };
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
    private readonly replaced: number,
    orderedPosition?: number
  ) {
    const inheritedLength = inheritedRelations?.length ?? 0;
    const remaining = inheritedLength - (replaced >= 0 ? 1 : 0);
    let insertion = orderedPosition ?? (replaced >= 0 ? replaced : inheritedLength);
    if (edge && orderedPosition === undefined) {
      while (insertion > 0 && compareRelation(this.inheritedAt(insertion - 1), edge) > 0) insertion--;
      while (insertion < remaining && compareRelation(edge, this.inheritedAt(insertion)) > 0) insertion++;
    }
    this.insertion = insertion;
    this.relationSlots = remaining + (edge ? 1 : 0);
    this.markerSlots = inheritedMarkers?.length ?? 0;
  }

  /** A shared deduction fixes the removed and ordered slots. The records
   * occupying them must still come from this support before competition. */
  withSupport(select: <T extends object>(record: T) => T,
    selectEdge: (edge: HpsgInstructionRelation) => HpsgInstructionRelation): NativeInstructionRelationView {
    const { relations, markers } = select({ relations: this.inheritedRelations, markers: this.inheritedMarkers });
    const edge = this.edge && selectEdge(this.edge);
    if (relations === this.inheritedRelations && markers === this.inheritedMarkers && edge === this.edge) return this;
    return new NativeInstructionRelationView(relations, markers, this.removedMarker, edge, this.replaced, this.insertion);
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
    return withSelectedInstructionRelations(synsem, relations, markers);
  }
}

/** The original non-executable warning owns every selected Day argument. */
export function selectedCalendarAdviceBody(synsem: HpsgSynsem): AdviceFrame | undefined {
  const { head, valence } = synsem, actions = valence.instructionActions, holds = valence.instructionWithholding;
  const constraints = valence.temporal?.constraints;
  if (head.dose || head.method || head.schedule || actions?.length !== 1 || holds?.length !== 1 ||
      !holds[0].calendarAdviceOnly || holds[0].adviceOnly || holds[0].requiresNegation || !constraints?.length) return;
  const action = actions[0], direction = action.args[0]?.relation;
  if (!direction || !action.args.every(arg => arg.role === AdviceArgumentRole.Time &&
      arg.relation === direction && arg.span && action.span.start <= arg.span.start && arg.span.end <= action.span.end) ||
      constraints.some(day => day.selectedScope !== "procedure" || day.owner !== action || !day.value.dayOfWeek?.length) ||
      constraints[0].sourceRange.start !== action.args[0].span!.start ||
      constraints[constraints.length - 1].sourceRange.end !== action.args[action.args.length - 1].span!.end) return;
  return action;
}

/** A directional Calendar governor already bound its Time inside one
 * warning. It is not another open relation between two Actions. Both
 * compact and ordinary relation composition discharge that same marker. */
function selectedCalendarAdviceGovernor(left: HpsgConditionInput, right: HpsgConditionInput,
  synsem: HpsgSynsem, marker: HpsgInstructionRelationMarker): boolean {
  const prospective = right.synsem.cont.instructionRelationMarkers;
  const received = right.synsem.valence.temporal?.constraints;
  const holds = left.synsem.valence.instructionWithholding;
  const owner = selectedCalendarAdviceBody(synsem), selected = synsem.valence.temporal?.constraints;
  if (marker.implicit || prospective?.length !== 1 || prospective[0] !== marker ||
      conditionInputToken(right.tokens, 0)?.sourceStart !== marker.sourceRange.start ||
      !received?.length || received.length !== selected?.length ||
      right.synsem.valence.instructionActions?.length || holds?.length !== 1 || !holds[0].calendarAdviceOnly ||
      holds[0].adviceOnly || holds[0].requiresNegation || !owner) return false;
  const original = left.synsem.valence.instructionActions?.[0];
  if (!original || !selectedActionDescendsFrom(owner, original) ||
      !selectedActionDescendsFrom(holds[0].frame, original) ||
      owner.args[0].relation !== marker.kind || owner.args[0].span!.start < marker.sourceRange.end ||
      owner.args[owner.args.length - 1].span!.end !== owner.span.end ||
      owner.span.end !== conditionInputToken(right.tokens, right.tokens.length - 1)?.sourceEnd) return false;
  for (let i = 0; i < received.length; i++) {
    const from = received[i], actual = selected[i];
    if (actual.value !== from.value || actual.sourceRange !== from.sourceRange) return false;
  }
  return true;
}

/** Solve the native single-boundary relation domain without materializing its
 * parent lists. Undefined leaves other shapes with the original operator;
 * null is the original measured-administration constraint refusal. */
export function prepareInstructionRelationView(
  left: HpsgConditionInput, right: HpsgConditionInput, synsem: HpsgSynsem,
  inherited: Pick<HpsgSynsem["cont"], "instructionRelations" | "instructionRelationMarkers"> | undefined
): NativeInstructionRelationView | null | undefined {
  if (!inherited || left.span.end !== right.span.start || synsem.valence.prn ||
      synsem.cont.scopedAdministrations?.length || left.synsem.cont.scopedAdministrations?.length ||
      right.synsem.cont.scopedAdministrations?.length) return undefined;
  const relations = inherited.instructionRelations, markers = inherited.instructionRelationMarkers;
  if (!relations?.length && !markers?.length) return undefined;
  const actions = synsem.valence.instructionActions;
  const ordered = actions && hasOrderedActionOrigins(actions);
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
        const at = orderedOriginPosition(actions, origin);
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
    if (selectedCalendarAdviceGovernor(left, right, synsem, marker)) {
      if (removedMarker >= 0) return undefined;
      removedMarker = index;
      continue;
    }
    const from = selectedBoundaryEndpoint(left, marker.sourceRange.start, true);
    const to = selectedBoundaryEndpoint(right, marker.sourceRange.end, false);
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
      const selectedFrom = publishedEndpoint(fromEndpoint, actions), selectedTo = publishedEndpoint(toEndpoint, actions);
      edge = selectedInstructionBoundaryRelation(marker, selectedFrom, selectedTo);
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
            const at = orderedOriginPosition(actions, eventOrigin);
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

type RelationToken = HpsgSign["tokens"][number];

// The Activity selects actual clause-local token ordinals. A confirmed
// endpoint proves the extremum even if the interior has a gap.
function relationToken(sign: HpsgConditionInput, index: number): RelationToken | undefined {
  if (index < sign.span.start || index >= sign.span.end) return;
  const token = conditionInputToken(sign.tokens, index - sign.span.start);
  return token?.index === index ? token : undefined;
}

/** The binary construction closes a connective only with an event from each daughter. */
export function composeInstructionRelations(
  left: HpsgConditionInput, right: HpsgConditionInput, synsem: HpsgSynsem,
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
  const currentOrdered = currentActions && hasOrderedActionOrigins(currentActions);
  const selectedEndpoint = (endpoint: HpsgInstructionRelationEndpoint) => {
    if (!endpoint.action || !currentActions) return endpoint;
    const action = currentEndpointAction(currentActions, currentOrdered, endpoint.action);
    return action && action !== endpoint.action ? { ...endpoint, action } : endpoint;
  };
  const relations = inherited.instructionRelations?.map(relation => {
    const from = selectedEndpoint(relation.from), to = selectedEndpoint(relation.to);
    return from === relation.from && to === relation.to ? relation : { ...relation, from, to };
  }) ?? [];
  // Several markers can select the same actual pair. Retain that alias for
  // the complete operator's shared-endpoint valence refusal below.
  let published: Map<HpsgInstructionRelationEndpoint, HpsgInstructionRelationEndpoint> | undefined;
  const publish = (endpoint: HpsgInstructionRelationEndpoint) => {
    const prior = published?.get(endpoint);
    if (prior) return prior;
    const next = publishedEndpoint(endpoint, currentActions);
    if (next !== endpoint) (published ??= new Map()).set(endpoint, next);
    return next;
  };
  const remaining: HpsgInstructionRelationMarker[] = [];
  const markers = inherited.instructionRelationMarkers ?? [];
  // Several authored markers can select the same endpoint fact. The
  // later coupled-valence check compares those actual endpoint records.
  let leftEvents: Map<NativeRelationEndpoint, HpsgInstructionRelationEndpoint> | undefined;
  let rightEvents: Map<NativeRelationEndpoint, HpsgInstructionRelationEndpoint> | undefined;
  for (const marker of markers) {
    // A cover across an unresolved gap cannot manufacture the missing daughter.
    if (left.span.end < right.span.start) continue;
    if (left.span.end !== right.span.start) { remaining.push(marker); continue; }
    if (selectedCalendarAdviceGovernor(left, right, synsem, marker)) continue;
    const fromSource = selectedBoundaryEndpoint(left, marker.sourceRange.start, true);
    const toSource = selectedBoundaryEndpoint(right, marker.sourceRange.end, false);
    if (!fromSource || !toSource || nativeEndpointsEqual(fromSource, toSource)) {
      remaining.push(marker); continue;
    }
    if (markers.length > 1 && !leftEvents) { leftEvents = new Map(); rightEvents = new Map(); }
    const from = materializeNativeEndpoint(fromSource, leftEvents), to = materializeNativeEndpoint(toSource, rightEvents);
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
          let delimiter: RelationToken | undefined;
          for (const source of [left, right]) {
            const cursor = new SourceCursor(source.tokens);
            for (let token = cursor.next(); token !== undefined; token = cursor.next()) {
              if (token.sourceStart !== marker.sourceRange.start || token.sourceEnd !== marker.sourceRange.end) continue;
              delimiter = token;
              break;
            }
            if (delimiter) break;
          }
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
      const selectedGap = (daughter: HpsgConditionInput): boolean => {
        const coverage = conditionInputCoverage(daughter);
        const contiguous = coverage instanceof JoinedCoverage && coverage.ascending &&
          coverage.length === coverage.last - coverage.first + 1 ? coverage : undefined;
        let consumed: Set<number> | undefined;
        const cursor = new SourceCursor(daughter.tokens);
        for (let token = cursor.next(); token !== undefined; token = cursor.next()) {
          if (token.sourceEnd <= prn.end || token.sourceStart >= to!.sourceRange.start) continue;
          if (!(marker.sourceRange.start <= token.sourceStart && token.sourceEnd <= marker.sourceRange.end ||
              token.kind === LexKind.Punctuation || token.kind === LexKind.Separator)) return false;
          if (contiguous) {
            if (!(contiguous.first <= token.index && token.index <= contiguous.last)) return false;
          } else if (Array.isArray(coverage)) {
            if (coverage.indexOf(token.index) < 0) return false;
          } else {
            if (!consumed) {
              consumed = new Set();
              const support = new SourceCursor(coverage);
              for (let index = support.next(); index !== undefined; index = support.next()) consumed.add(index);
            }
            if (!consumed.has(token.index)) return false;
          }
        }
        return true;
      };
      if (selectedGap(left) && selectedGap(right))
        sourceRange = { start: prn.end, end: to.sourceRange.start };
    }
    appendRelation(relations, { kind: marker.kind,
      from: publish(from), to: publish(to),
      sourceRange, ...(marker.implicit ? { implicit: true } : {}) });
  }
  let sparse: Map<number, RelationToken> | undefined;
  for (const event of nestedEvents ?? []) for (const daughter of event.daughters) {
    const action = daughter.nominal.action ?? daughter.nominal.administrationRange;
    if (!action || !daughter.relation || !relationHasSemanticClass(daughter.relation as AdviceRelation, "temporal")) continue;
    const owner = currentActions && currentEndpointAction(currentActions, currentOrdered, event.owner!);
    if (!owner) continue;
    // The selected governor owns its actual tokens, not the whitespace up
    // to its nominal. A Thai governor may be directly attached to its verb.
    const start = daughter.start, end = daughter.nominal.start;
    let first: RelationToken | undefined, last: RelationToken | undefined;
    if (start < end) {
      first = relationToken(left, start) ?? relationToken(right, start);
      last = end === start + 1 ? first : relationToken(left, end - 1) ?? relationToken(right, end - 1);
      if (!first || !last) {
        // A selected schedule can omit tokens. Index actual membership
        // once per join, retaining the first occurrence at a shared index.
        if (!sparse) {
          sparse = new Map();
          for (const sign of [left, right]) {
            const cursor = new SourceCursor(sign.tokens);
            for (let token = cursor.next(); token !== undefined; token = cursor.next())
              if (!sparse.has(token.index)) sparse.set(token.index, token);
          }
        }
        for (let i = start; !first && i < end; i++) first = sparse.get(i);
        for (let i = end - 1; first && !last && i >= start; i--) last = sparse.get(i);
      }
    }
    const sourceRange = first && last
      ? { start: first.sourceStart, end: last.sourceEnd }
      : { start: event.source.start, end: nativeEndpointRange(action).start };
    appendRelation(relations, { kind: daughter.relation as AdviceRelation,
      from: { action: owner, sourceRange: selectedActionOrigin(owner).span },
      to: publish(materializeNativeEndpoint(action)), sourceRange });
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
  return withSelectedInstructionRelations(synsem, selected, remaining);
}

/** Lower only actions selected by the chart, including event daughters. */
export function selectedInstructionActions(synsem: HpsgSynsem): AdviceFrame[] {
  // Direct readings of the root are complementary and must all reach
  // projection. Each nested member or endpoint contributes only its first
  // reading of an origin, in the same parent / member / endpoint order.
  const actions = [...(synsem.valence.instructionActions ?? [])];
  if (synsem.cont.instructionRelations?.length || synsem.cont.utterance && !synsem.cont.utterance.pending) {
    const origins = new Set(actions.map(selectedActionOrigin));
    const visited = new Set<HpsgSynsem>();
    const append = (action: AdviceFrame) => {
      const origin = selectedActionOrigin(action);
      if (!origins.has(origin)) {
        origins.add(origin);
        actions.push(action);
      }
    };
    const visit = (node: HpsgSynsem) => {
      // This union only grows. A shared member encountered again has
      // already contributed every exposed head, including its endpoints.
      if (visited.has(node)) return;
      visited.add(node);
      if (node !== synsem) for (const action of node.valence.instructionActions ?? []) append(action);
      const utterance = node.cont.utterance;
      if (utterance && !utterance.pending) for (const member of utterance.members) visit(member.synsem);
      if (!node.cont.instructionRelations?.length) return;
      // A bound support blocks publication as a relation endpoint only
      // in the member that selected its administration.
      const bound = new Set<AdviceFrame>();
      for (const support of node.valence.instructionSupports ?? [])
        if (support.administration) bound.add(selectedActionOrigin(support.frame));
      for (const relation of node.cont.instructionRelations)
        for (const { action } of [relation.from, relation.to])
          if (action && !bound.has(selectedActionOrigin(action))) append(action);
    };
    visit(synsem);
  }
  // Every reading of an origin shares its sort key. Sorting once retains
  // both the first reading and the stable order of coincident origins.
  return actions.sort((left, right) => selectedActionOrigin(left).span.start - selectedActionOrigin(right).span.start);
}
