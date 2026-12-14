import type { HpsgConditionInput } from "./condition-input";
import type { HpsgInstructionRelationView } from "./native-relation-projection";
import { AdviceArgumentRole, AdviceModality, AdvicePolarity, AdviceRelation } from "../types";
import type { AdviceArgument, AdviceFrame } from "../types";
import { relationHasGrammarFeature, relationHasSemanticClass } from "../relation-terminology";
import { selectedActionOrigin, selectedActionOwnsMethod } from "./action-binding";
import type { HpsgAdministrationTechnique, HpsgSiteFeature, HpsgSynsem } from "./signature";

function sameHead(left: AdviceFrame, right: AdviceFrame): boolean {
  return left === right || selectedActionOrigin(left) === selectedActionOrigin(right);
}

function selectedFrame(synsem: HpsgSynsem, head: AdviceFrame): AdviceFrame | undefined {
  const actions = synsem.valence.instructionActions;
  if (!actions?.length) return undefined;
  const origin = selectedActionOrigin(head);
  for (let i = 0; i < actions.length; i++) {
    const frame = actions[i];
    if (frame === head || frame === origin || selectedActionOrigin(frame) === origin) return frame;
  }
  return undefined;
}

function owns(sign: HpsgConditionInput, head: AdviceFrame, headOrigin: AdviceFrame): boolean {
  const directives = sign.synsem.valence.instructionDirectives;
  if (!directives?.length) return false;
  for (let i = 0; i < directives.length; i++) {
    const frame = directives[i].frame;
    if (frame === head || frame === headOrigin || selectedActionOrigin(frame) === headOrigin) return true;
  }
  return false;
}

function relationCrossed(left: HpsgConditionInput, right: HpsgConditionInput, first: AdviceFrame, last: AdviceFrame): boolean {
  const firstOrigin = selectedActionOrigin(first);
  const leftHasFirst = owns(left, first, firstOrigin);
  if (leftHasFirst) {
    const lastOrigin = selectedActionOrigin(last);
    if (owns(right, last, lastOrigin)) return true;
    return owns(right, first, firstOrigin) && owns(left, last, lastOrigin);
  }
  if (!owns(right, first, firstOrigin)) return false;
  return owns(left, last, selectedActionOrigin(last));
}

function mayCloseTechniqueWithoutPath(first: AdviceFrame, last: AdviceFrame): boolean {
  const fl = first.predicate.lemma, ll = last.predicate.lemma;
  if (fl === "apply") return ll === "cover";
  if (fl !== "swish" && fl !== "hold" && fl !== "wait" && fl !== "spit" && fl !== "swallow") return false;
  return ll === "hold" || ll === "wait" || ll === "spit" || ll === "swallow";
}

function unqualified(frame: AdviceFrame, synsem: HpsgSynsem, mandatory = false): boolean {
  if (frame.polarity === AdvicePolarity.Negate || frame.modality &&
      !(mandatory && frame.modality === AdviceModality.Must) ||
      frame.relation && relationHasGrammarFeature(frame.relation, "conditionScope")) return false;
  // A completed scope still qualifies its selected Action when the open
  // condition has been discharged into the administration.
  const scoped = synsem.cont.scopedAdministrations;
  if (scoped) for (const scope of scoped) {
    for (const target of scope.condition.frames) if (sameHead(frame, target)) return false;
  }
  const condition = synsem.cont.condition;
  if (condition) {
    for (const target of condition.frames) if (sameHead(frame, target)) return false;
    const start = selectedActionOrigin(frame).span.start;
    if (condition.targetStart <= start && start < condition.targetEnd) return false;
    for (const range of condition.targetRanges ?? []) if (range.start <= start && start < range.end) return false;
  }
  return true;
}

/** Compare selected nominal identities; no anatomy or source text is parsed here. */
function recipientAgrees(argument: AdviceArgument, site: HpsgSiteFeature | undefined, head: AdviceFrame): boolean {
  if (argument.relation && !relationHasSemanticClass(argument.relation, "locative")) return false;
  // A Cover-owned reference is its argument, not a second administration target.
  if (site?.attachmentClass === "procedure") site = undefined;
  if (site?.actionOwner && !sameHead(site.administrationOwner ?? site.actionOwner, head)) return false;
  if (argument.administrationSiteReference && !argument.components?.length) {
    return argument.administrationTargetCount === undefined || Boolean(site) &&
      argument.administrationTargetCount === (site!.administrationTargetCount ?? 1);
  }
  if (!site || argument.role !== AdviceArgumentRole.Site) return false;
  const target = head.args.find(value => value.role === AdviceArgumentRole.Site && value.span && site.range &&
    value.span.start <= site.range.start && site.range.end <= value.span.end);
  const identity = target?.conceptId ?? target?.normalized ?? site.lookupRequest?.canonical;
  if (!identity || (argument.conceptId ?? argument.normalized) !== identity) return false;
  if (argument.coding?.code && site.coding?.code &&
      (argument.coding.code !== site.coding.code || argument.coding.system !== site.coding.system)) return false;
  return (argument.administrationTargetCount ?? 1) === (site.administrationTargetCount ?? 1);
}

function occlusiveMaterial(frame: AdviceFrame, site: HpsgSiteFeature | undefined, head: AdviceFrame): boolean {
  let material = false;
  for (const argument of frame.args) {
    if (argument.role === AdviceArgumentRole.Material && argument.conceptId === "occlusive_dressing" &&
        (argument.relation ?? frame.relation) === AdviceRelation.With) material = true;
    if ((argument.role === AdviceArgumentRole.Site || argument.role === AdviceArgumentRole.Object ||
        argument.role === AdviceArgumentRole.Theme || argument.role === AdviceArgumentRole.Container) &&
        !recipientAgrees(argument, site, head)) return false;
  }
  return material;
}

/** The compound remains a property of its selected medication, not of another
 * administration subsequently coordinated with this procedure. */
function compatible(value: HpsgAdministrationTechnique, synsem: HpsgSynsem): boolean {
  const head = selectedFrame(synsem, value.head), complement = selectedFrame(synsem, value.complement);
  if (!head || !complement || !unqualified(head, synsem) ||
      !unqualified(complement, synsem, value.kind === "occlusive-dressing")) return false;
  const method = synsem.head.method, dose = synsem.head.dose;
  const binding = dose?.actionBinding;
  if (value.kind === "occlusive-dressing") return Boolean(
    (!binding || sameHead(binding.administration ?? binding.frame, head)) && method && method.headClass !== "procedure" &&
    method.coding?.code === "738991002" && selectedActionOwnsMethod(head, method) &&
    (synsem.head.route?.code ?? method.defaultRoute) === "6064005" &&
    occlusiveMaterial(complement, synsem.valence.site, head));
  const tail = head.predicate.lemma !== "swish";
  if (!tail && binding && !sameHead(binding.frame, head) &&
      (!binding.administration || !sameHead(binding.administration, head))) return false;
  if (value.kind === "swish-swallow") return dose?.unit === "mL" &&
    (!method || method.headClass === "procedure" || method.coding?.code === "738995006" &&
      selectedActionOwnsMethod(complement, method));
  if (tail) return !method || method.headClass === "procedure" ||
    method.coding?.code === "738995006" &&
      (selectedActionOwnsMethod(head, method) || selectedActionOwnsMethod(complement, method));
  return value.kind === "oral-rinse-conflict" || !method || method.headClass === "procedure";
}

type RinseDisposition = "pending" | "spit" | "swallow" | "conflict";
function disposition(kind: HpsgAdministrationTechnique["kind"]): RinseDisposition {
  switch (kind) {
    case "swish-spit": case "oral-rinse-tail-spit": return "spit";
    case "swish-swallow": case "oral-rinse-tail-swallow": return "swallow";
    case "oral-rinse-conflict": case "oral-rinse-tail-conflict": return "conflict";
    default: return "pending";
  }
}
function bridge(frame: AdviceFrame): boolean {
  return frame.predicate.lemma === "hold" || frame.predicate.lemma === "wait";
}
function terminalDisposition(frame: AdviceFrame): "spit" | "swallow" | undefined {
  return frame.predicate.lemma === "spit" ? "spit" : frame.predicate.lemma === "swallow" ? "swallow" : undefined;
}
function continuationHead(frame: AdviceFrame): boolean {
  return bridge(frame) || terminalDisposition(frame) !== undefined;
}
function independentTablet(frame: AdviceFrame): boolean {
  return frame.args.some(argument => argument.conceptId === "medication-tablet" ||
    argument.conceptId === "medication-capsule");
}

type RinseAction = "other" | "apply" | "cover" | "swish" | "bridge" | "spit" | "swallow";
type TechniqueBoundary = RinseAction | "blocked";

function rinseAction(frame: AdviceFrame): RinseAction {
  const lemma = frame.predicate.lemma;
  if (lemma === "apply" || lemma === "cover" || lemma === "swish" || lemma === "spit" || lemma === "swallow") return lemma;
  return bridge(frame) ? "bridge" : "other";
}

/** The native disposition equation. The source operation and its closed
 * interface use the same result kind and complement-selection decision. */
function rinseTransition(
  first: RinseAction, last: RinseAction,
  prefixKind?: HpsgAdministrationTechnique["kind"], prefixHead?: RinseAction,
  suffixKind?: HpsgAdministrationTechnique["kind"]
): { kind: HpsgAdministrationTechnique["kind"]; retainComplement: boolean } | undefined {
  if (first === "apply" && last === "cover" ||
      !prefixKind && (first === "other" || first === "apply" || first === "cover")) return;
  const prior = prefixKind ? disposition(prefixKind)
    : first === "spit" || first === "swallow" ? first : "pending";
  const next = suffixKind ? disposition(suffixKind)
    : last === "spit" || last === "swallow" ? last : last === "bridge" ? "pending" : undefined;
  if (!next) return;
  const closed = prior === "conflict" || next === "conflict" ||
    prior !== "pending" && next !== "pending" && prior !== next ? "conflict" :
    next === "pending" ? prior : next;
  const tail = (prefixKind ? prefixHead : first) !== "swish";
  const kind: HpsgAdministrationTechnique["kind"] = closed === "pending" ? "oral-rinse-pending" :
    closed === "conflict" ? tail ? "oral-rinse-tail-conflict" : "oral-rinse-conflict" :
    closed === "spit" ? tail ? "oral-rinse-tail-spit" : "swish-spit" :
    tail ? "oral-rinse-tail-swallow" : "swish-swallow";
  return { kind, retainComplement: next === "pending" && prior !== "pending" };
}

interface ClosedTechniquePath {
  readonly kind: HpsgAdministrationTechnique["kind"];
  readonly head: RinseAction;
  readonly headUnqualified: boolean;
  readonly complementUnqualified: boolean;
  readonly starts: boolean;
  readonly ends: boolean;
}

/** Observations needed by one more independent Action conjunction.
 * Actual head/complement/continuation objects remain in its source payload. */
export interface IndependentActionTechnique {
  readonly first: TechniqueBoundary;
  readonly last: TechniqueBoundary;
  readonly value?: ClosedTechniquePath;
  readonly key: string;
}

function techniqueState(first: TechniqueBoundary, last: TechniqueBoundary,
  value?: ClosedTechniquePath): IndependentActionTechnique {
  const key = first + "/" + last + (value
    ? "/" + value.kind + "/" + value.head + "/" + Number(value.starts) + "/" + Number(value.ends) +
      "/" + Number(value.headUnqualified) + "/" + Number(value.complementUnqualified) : "/none");
  return { first, last, value, key };
}

/** Called only after the independent Action source has proved empty heads,
 * no scopes, positive disjoint ordered owners and complete local links. */
export function independentActionTechnique(synsem: HpsgSynsem): IndependentActionTechnique | undefined {
  const path = synsem.cont.administrationTechnique;
  if (path && !compatible(path, synsem)) return;
  return observeIndependentActionTechnique(synsem, path);
}

function observeIndependentActionTechnique(synsem: HpsgSynsem,
  path: HpsgAdministrationTechnique | undefined): IndependentActionTechnique | undefined {
  const actions = synsem.valence.instructionActions;
  if (!actions?.length) return;
  const boundary = (frame: AdviceFrame): TechniqueBoundary =>
    unqualified(frame, synsem) && !independentTablet(frame) ? rinseAction(frame) : "blocked";
  const first = actions[0], last = actions[actions.length - 1];
  const head = path && selectedFrame(synsem, path.head), complement = path && selectedFrame(synsem, path.complement);
  if (path && (!head || !complement || path.continuation && !selectedFrame(synsem, path.continuation))) return;
  return techniqueState(boundary(first), boundary(last), path ? {
    kind: path.kind, head: rinseAction(path.head),
    headUnqualified: unqualified(head!, synsem),
    complementUnqualified: unqualified(complement!, synsem, path.kind === "occlusive-dressing"),
    starts: sameHead(path.head, first),
    ends: sameHead(path.continuation ?? path.complement, last)
  } : undefined);
}

/** The binder may change current arguments/qualification while preserving
 * original origins. Keep the original path even when its current head or
 * complement became qualified: native selection may replace that complement.
 * Both inputs are actual native stages; callers still establish empty heads,
 * no scope operands and local unchanged Action membership for this equation. */
export function independentActionTechniqueBinding(original: HpsgSynsem,
  selected: HpsgSynsem): IndependentActionTechnique | undefined {
  return observeIndependentActionTechnique(selected, original.cont.administrationTechnique);
}

function compatibleIndependentTechnique(path: ClosedTechniquePath | undefined): path is ClosedTechniquePath {
  return !!path && path.headUnqualified && path.complementUnqualified &&
    path.kind !== "occlusive-dressing" && path.kind !== "swish-swallow";
}

/** Inherited links have both endpoints in one original daughter. The only
 * new crossing link joins the actual left terminal and right first Action.
 * The source proof must preserve the actual Action/Event bindings.
 * This equation is constant work; its boundary flags retain source identity
 * relationships, not a substitute Action or a selected witness. */
export function composeIndependentActionTechnique(
  left: IndependentActionTechnique, right: IndependentActionTechnique,
  leftMembers: number, rightMembers: number
): IndependentActionTechnique {
  const a = left.value, b = right.value, previous = a ?? b;
  let value: ClosedTechniquePath | undefined = compatibleIndependentTechnique(previous)
    ? a ? { ...a, ends: false } : { ...b!, starts: false } : undefined;
  const step = independentRinseTransition(left, right);
  if (step) value = {
    kind: step.next.kind, head: step.prefix?.head ?? step.first,
    headUnqualified: true, complementUnqualified: true,
    starts: step.prefix ? step.prefix.starts : leftMembers === 1,
    ends: step.suffix ? step.suffix.ends : rightMembers === 1
  };
  return techniqueState(left.first, right.last, value);
}

function independentRinseTransition(left: IndependentActionTechnique, right: IndependentActionTechnique) {
  const first = left.last, last = right.first;
  if (first === "blocked" || last === "blocked") return;
  const a = left.value, b = right.value;
  const prefix = a?.kind !== "occlusive-dressing" && a?.ends ? a : undefined;
  const suffix = b?.starts && (b.head === "bridge" || b.head === "spit" || b.head === "swallow") ? b : undefined;
  const next = rinseTransition(first, last, prefix?.kind, prefix?.head, suffix?.kind);
  // The original compatible() requires a measured liquid Dose for this
  // result. Independent Action sources have no Dose or Method.
  if (!next || next.kind === "swish-swallow" || prefix && !prefix.headUnqualified) return;
  const retained = next.retainComplement ? prefix : suffix;
  if (retained && !retained.complementUnqualified) return;
  return { first, prefix, suffix, next };
}

/** Select original native references after the disposition equation. */
function selectedRinsePath(first: AdviceFrame, last: AdviceFrame,
  prefix: HpsgAdministrationTechnique | undefined, suffix: HpsgAdministrationTechnique | undefined,
  next: { kind: HpsgAdministrationTechnique["kind"]; retainComplement: boolean }): HpsgAdministrationTechnique {
  const head = prefix?.head ?? first, kind = next.kind;
  const complement = next.retainComplement ? prefix?.complement ?? first : suffix?.complement ?? last;
  const end = suffix?.continuation ?? suffix?.complement ?? last;
  return sameHead(end, complement) ? { kind, head, complement } : { kind, head, complement, continuation: end };
}

/** Native payload for the same certified crossing edge. The interface and
 * these actual source endpoints/paths must belong to the same selected proof.
 * No selected Action is reconstructed from its interface or source range. */
export function composeIndependentActionTechniquePayload(
  left: IndependentActionTechnique, right: IndependentActionTechnique,
  first: AdviceFrame, last: AdviceFrame,
  leftPath?: HpsgAdministrationTechnique, rightPath?: HpsgAdministrationTechnique
): HpsgAdministrationTechnique | undefined {
  const step = independentRinseTransition(left, right);
  if (step) return selectedRinsePath(first, last, step.prefix ? leftPath : undefined,
    step.suffix ? rightPath : undefined, step.next);
  return compatibleIndependentTechnique(left.value ?? right.value) ? leftPath ?? rightPath : undefined;
}

/** Close the actual daughter edge. A Hold/Wait suffix carries its selected
 * disposition until the Swish daughter supplies the liquid it governs. */
function closeTechnique(
  first: AdviceFrame, last: AdviceFrame, synsem: HpsgSynsem,
  leftPath: HpsgAdministrationTechnique | undefined, rightPath: HpsgAdministrationTechnique | undefined
): HpsgAdministrationTechnique | undefined {
  first = selectedFrame(synsem, first) ?? first;
  last = selectedFrame(synsem, last) ?? last;
  if (!unqualified(first, synsem) || !unqualified(last, synsem, last.predicate.lemma === "cover")) return undefined;
  if (first.predicate.lemma === "apply" && last.predicate.lemma === "cover") {
    const value: HpsgAdministrationTechnique = { kind: "occlusive-dressing", head: first, complement: last };
    return compatible(value, synsem) ? value : undefined;
  }
  const prefix = leftPath && leftPath.kind !== "occlusive-dressing" && sameHead(leftPath.continuation ?? leftPath.complement, first) ? leftPath :
    rightPath && rightPath.kind !== "occlusive-dressing" && sameHead(rightPath.continuation ?? rightPath.complement, first) ? rightPath : undefined;
  const suffix = leftPath && continuationHead(leftPath.head) && sameHead(leftPath.head, last) ? leftPath :
    rightPath && continuationHead(rightPath.head) && sameHead(rightPath.head, last) ? rightPath : undefined;
  const firstKind = rinseAction(first);
  if (!prefix && (firstKind === "other" || firstKind === "apply" || firstKind === "cover")) return undefined;
  if (independentTablet(first) || independentTablet(last)) return undefined;
  const next = rinseTransition(firstKind, rinseAction(last), prefix?.kind,
    prefix && rinseAction(prefix.head), suffix?.kind);
  if (!next) return undefined;
  const value = selectedRinsePath(first, last, prefix, suffix, next);
  return compatible(value, synsem) ? value : undefined;
}

export function composeAdministrationTechnique(
  left: HpsgConditionInput, right: HpsgConditionInput, synsem: HpsgSynsem, relationView?: HpsgInstructionRelationView
): HpsgSynsem {
  const leftPath = left.synsem.cont.administrationTechnique, rightPath = right.synsem.cont.administrationTechnique;
  const previous = leftPath ?? rightPath;
  const relationSlots = relationView?.relationSlots ?? synsem.cont.instructionRelations?.length ?? 0;
  const coordinations = synsem.valence.instructionCoordinations;
  if (!previous && !relationSlots && !coordinations?.length) return synsem;
  let value = previous && compatible(previous, synsem) ? previous : undefined;
  const hasPath = Boolean(previous);
  for (let index = 0; index < relationSlots; index++) {
    const relation = relationView ? relationView.relationAtSlot(index) : synsem.cont.instructionRelations![index];
    if (!relation) continue;
    if (!relation.from.action || !relation.to.action ||
        relation.kind !== AdviceRelation.Then && relation.kind !== AdviceRelation.Before && relation.kind !== AdviceRelation.After) continue;
    const first = relation.kind === AdviceRelation.After ? relation.to.action : relation.from.action;
    const last = relation.kind === AdviceRelation.After ? relation.from.action : relation.to.action;
    if (!hasPath && !mayCloseTechniqueWithoutPath(first, last)) continue;
    if (relationCrossed(left, right, first, last)) value = closeTechnique(first, last, synsem, leftPath, rightPath) ?? value;
  }
  if (coordinations) {
    for (let i = 0; i < coordinations.length; i++) {
      const coordination = coordinations[i];
      if (coordination.coordination !== "conjunction") continue;
      if (!hasPath && !mayCloseTechniqueWithoutPath(coordination.left, coordination.right)) continue;
      if (relationCrossed(left, right, coordination.left, coordination.right))
        value = closeTechnique(coordination.left, coordination.right, synsem, leftPath, rightPath) ?? value;
    }
  }
  if (value === synsem.cont.administrationTechnique) return synsem;
  return Object.assign({}, synsem, { cont: Object.assign({}, synsem.cont, { administrationTechnique: value }) });
}
