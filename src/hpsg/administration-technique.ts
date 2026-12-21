import { selectedActionOrigin } from "../action-origin";
import type { HpsgConditionInput } from "./condition-input";
import type { HpsgInstructionRelationView } from "./native-relation-projection";
import { AdviceArgumentRole, AdviceModality, AdvicePolarity, AdviceRelation } from "../types";
import type { AdviceArgument, AdviceFrame } from "../types";
import { relationHasGrammarFeature, relationHasSemanticClass } from "../relation-terminology";
import { selectedActionOwnsMethod } from "./action-binding";
import type { HpsgAdministrationTechnique, HpsgMethodFeature, HpsgSign, HpsgSiteFeature, HpsgSynsem } from "./signature";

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
  return mayCloseRinseKinds(rinseAction(first), rinseAction(last));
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

function selectedTechniqueSite(head: AdviceFrame, site: HpsgSiteFeature): AdviceArgument | undefined {
  const range = site.range;
  if (range) for (const argument of head.args)
    if (argument.role === AdviceArgumentRole.Site && argument.span &&
        argument.span.start <= range.start && range.end <= argument.span.end) return argument;
}

function topicalTechniqueMethod(method: HpsgMethodFeature | undefined, head: AdviceFrame, route?: string): boolean {
  return method?.coding?.code === "738991002" && selectedActionOwnsMethod(head, method) &&
    (route ?? method.defaultRoute) === "6064005";
}

function selectedOcclusiveMaterial(argument: AdviceArgument, cover: AdviceFrame): boolean {
  return argument.role === AdviceArgumentRole.Material && argument.conceptId === "occlusive_dressing" &&
    (argument.relation ?? cover.relation) === AdviceRelation.With;
}

function singleUnqualifiedAction(synsem: HpsgSynsem, kind: RinseAction): AdviceFrame | undefined {
  const actions = synsem.valence.instructionActions;
  if (actions?.length === 1 && rinseAction(actions[0]) === kind &&
      unqualified(actions[0], synsem, kind === "cover")) return actions[0];
}

/** The same actual receiver and material are required before transport
 * and when the original unifier certifies the resulting technique. */
export function selectedOcclusiveCover(synsem: HpsgSynsem): AdviceFrame | undefined {
  const cover = singleUnqualifiedAction(synsem, "cover");
  if (cover?.args.some(arg => selectedOcclusiveMaterial(arg, cover))) return cover;
}

export function occlusiveTechniqueLink(synsem: HpsgSynsem): boolean {
  const { coordinationMarker, instructionRelationMarkers } = synsem.cont;
  return (coordinationMarker?.coordination === "conjunction" && !coordinationMarker.implicit) ||
    (instructionRelationMarkers?.length === 1 && instructionRelationMarkers[0].kind === AdviceRelation.Then &&
      !instructionRelationMarkers[0].implicit);
}

export interface OcclusiveSourceWitness {
  readonly covers: ReadonlySet<AdviceFrame>;
  readonly after: (boundary: number) => AdviceFrame | undefined;
}

/** Deliver an actual source daughter of an attested, unqualified Cover.
 * In particular an ordinary Apply+Site is not a dressing receiver. */
export function occlusiveTechniqueOperands(left: HpsgSign, right: HpsgSign, witnessed?: OcclusiveSourceWitness): boolean {
  if (!witnessed) return false;
  const before = left.synsem, after = right.synsem;
  if (right.type === "site-sign") {
    const cover = witnessed.after(right.span.end);
    if (!cover) return false;
    const site = after.valence.site, method = before.head.method;
    if (!site?.range || !site.coding?.code || before.valence.site || !method?.applicationVerb) return false;
    const owner = singleUnqualifiedAction(before, "apply");
    const argument = owner && selectedTechniqueSite(owner, site);
    return !!owner && topicalTechniqueMethod(method, owner, before.head.route?.code) &&
      argument?.span?.end === site.range.end && argument.relation === site.locativeGovernor &&
      argument.coding?.code === site.coding.code && argument.coding.system === site.coding.system &&
      occlusiveMaterial(cover, site, owner);
  }
  if (right.type === "event-complement-phrase") {
    const owner = selectedOcclusiveCover(before), events = after.cont.eventSelections;
    const args = events?.length === 1 && events[0].arguments;
    const argument = args && args.length === 1 && args[0];
    return !!owner && witnessed.covers.has(selectedActionOrigin(owner)) && !!argument &&
      selectedOcclusiveMaterial(argument, owner) &&
      owner.args.some(arg => selectedOcclusiveMaterial(arg, owner) &&
        arg.span?.start === argument.span?.start && arg.span?.end === argument.span?.end);
  }
  if (left.type !== "connector-sign" && right.type !== "head-marker-phrase") return false;
  if (!occlusiveTechniqueLink(left.type === "connector-sign" ? before : after)) return false;
  const cover = selectedOcclusiveCover(after);
  if (!cover || !witnessed.covers.has(selectedActionOrigin(cover)) ||
      cover.span.end !== right.tokens[right.tokens.length - 1].sourceEnd) return false;
  if (left.type === "connector-sign")
    return witnessed.after(left.span.start) === selectedActionOrigin(cover);
  const apply = singleUnqualifiedAction(before, "apply");
  return !!apply && witnessed.after(right.span.start) === selectedActionOrigin(cover) &&
    apply.span.end === left.tokens[left.tokens.length - 1].sourceEnd &&
    topicalTechniqueMethod(before.head.method, apply, before.head.route?.code);
}

function bareTechniqueReference(argument: AdviceArgument): boolean {
  return argument.administrationSiteReference === true && !argument.components?.length;
}

/** Compare selected nominal identities; no anatomy or source text is parsed here. */
function recipientAgrees(argument: AdviceArgument, site: HpsgSiteFeature | undefined, head: AdviceFrame): boolean {
  if (argument.relation && !relationHasSemanticClass(argument.relation, "locative")) return false;
  // A Cover-owned reference is its argument, not a second administration target.
  if (site?.attachmentClass === "procedure") site = undefined;
  if (site?.actionOwner && !sameHead(site.administrationOwner ?? site.actionOwner, head)) return false;
  if (bareTechniqueReference(argument)) {
    return argument.administrationTargetCount === undefined || Boolean(site) &&
      argument.administrationTargetCount === (site!.administrationTargetCount ?? 1);
  }
  if (!site || argument.role !== AdviceArgumentRole.Site) return false;
  const target = selectedTechniqueSite(head, site);
  const identity = target?.conceptId ?? target?.normalized ?? site.lookupRequest?.canonical;
  if (!identity || (argument.conceptId ?? argument.normalized) !== identity) return false;
  if (argument.coding?.code && site.coding?.code &&
      (argument.coding.code !== site.coding.code || argument.coding.system !== site.coding.system)) return false;
  return (argument.administrationTargetCount ?? 1) === (site.administrationTargetCount ?? 1);
}

function occlusiveMaterial(frame: AdviceFrame, site: HpsgSiteFeature | undefined, head: AdviceFrame): boolean {
  let material = false;
  for (const argument of frame.args) {
    if (selectedOcclusiveMaterial(argument, frame)) material = true;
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
  if (value.kind === "occlusive-dressing") {
    if (!method || !topicalTechniqueMethod(method, head, synsem.head.route?.code) ||
        binding && !sameHead(binding.administration ?? binding.frame, head)) return false;
    const site = synsem.valence.site;
    // The genuine Apply Method can own the bare registered implicit
    // reference without manufacturing anatomy or a second administration.
    if (method.headClass === "procedure" &&
        (dose || site || method.procedureHead || !method.applicationVerb ||
          head.args.some(arg => arg.role === AdviceArgumentRole.Site) ||
          !head.args.some(arg => arg.role === AdviceArgumentRole.Material && arg.conceptId) ||
          !complement.args.some(arg => bareTechniqueReference(arg) && arg.administrationTargetCount === undefined))) return false;
    return occlusiveMaterial(complement, site, head);
  }
  if (!dose && (!method || method.headClass === "procedure"))
    return compatibleUnmeasuredProcedureTechnique(value.kind);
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
/** A finite intra-procedure retention step is not a course or a
 * withholding instruction. Its original duration stays on Wait or Hold. */
export function selectedRinseRetention(frame: AdviceFrame): boolean {
  const duration = frame.args[0];
  return bridge(frame) && !frame.polarity && !frame.modality && frame.args.length === 1 &&
    duration.role === AdviceArgumentRole.Duration && !!duration.quantity &&
    (duration.quantity.unit === "s" || duration.quantity.unit === "min");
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

/** A local Time can block technique formation while the original
 * procedure still owns its terminal action in an explicit sequence. */
export function terminalRinseAction(frame: AdviceFrame): boolean {
  const kind = rinseAction(frame);
  return (kind === "spit" || kind === "swallow") && !frame.polarity && !frame.modality;
}

function continuationRinseAction(kind: RinseAction): boolean {
  return kind === "bridge" || kind === "spit" || kind === "swallow";
}

function mayCloseRinseKinds(first: RinseAction, last: RinseAction): boolean {
  if (first === "apply") return last === "cover";
  if (first !== "swish" && !continuationRinseAction(first)) return false;
  return continuationRinseAction(last);
}

/** Compatibility for sparse unmeasured sources. Their Method producer
 * requires procedureHead; this cannot be the bare topical recipient. */
function compatibleUnmeasuredProcedureTechnique(kind: HpsgAdministrationTechnique["kind"]): boolean {
  return kind !== "occlusive-dressing" && kind !== "swish-swallow";
}

interface TechniquePath<Head> {
  readonly kind: HpsgAdministrationTechnique["kind"];
  readonly head: Head;
  readonly complement: Head;
  readonly continuation?: Head;
}

interface TechniquePathSelectors<Head> {
  readonly kind: (head: Head) => RinseAction;
  readonly same: (left: Head, right: Head) => boolean;
  readonly tablet: (head: Head) => boolean;
}

const selectedTechniqueHeads: TechniquePathSelectors<AdviceFrame> = {
  kind: rinseAction, same: sameHead, tablet: independentTablet
};

// Native boundary observations already certify the tablet exclusion. Keep
// the original selection operation without rescanning retained arguments.
const observedProcedureTechniqueHeads: TechniquePathSelectors<AdviceFrame> = {
  kind: rinseAction, same: sameHead, tablet: () => false
};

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
    compatibleUnmeasuredProcedureTechnique(path.kind);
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
function selectedRinsePath<Head>(first: Head, last: Head,
  prefix: TechniquePath<Head> | undefined, suffix: TechniquePath<Head> | undefined,
  next: { kind: HpsgAdministrationTechnique["kind"]; retainComplement: boolean },
  same: (left: Head, right: Head) => boolean): TechniquePath<Head> {
  const head = prefix?.head ?? first, kind = next.kind;
  const complement = next.retainComplement ? prefix?.complement ?? first : suffix?.complement ?? last;
  const end = suffix?.continuation ?? suffix?.complement ?? last;
  return same(end, complement) ? { kind, head, complement } : { kind, head, complement, continuation: end };
}

/** The original local frontier: left path has priority for both prefix and
 * suffix, independently of temporal edge orientation. Ordinary SYNSEM and
 * retained procedure sources use this same selector, transition and record
 * constructor. Only their already-proved head identity representation differs. */
function closeRinseTechnique<Head>(
  first: Head, last: Head,
  leftPath: TechniquePath<Head> | undefined, rightPath: TechniquePath<Head> | undefined,
  read: TechniquePathSelectors<Head>
): TechniquePath<Head> | undefined {
  const prefix = leftPath && leftPath.kind !== "occlusive-dressing" &&
    read.same(leftPath.continuation ?? leftPath.complement, first) ? leftPath :
    rightPath && rightPath.kind !== "occlusive-dressing" &&
    read.same(rightPath.continuation ?? rightPath.complement, first) ? rightPath : undefined;
  const suffix = leftPath && continuationRinseAction(read.kind(leftPath.head)) &&
    read.same(leftPath.head, last) ? leftPath :
    rightPath && continuationRinseAction(read.kind(rightPath.head)) &&
    read.same(rightPath.head, last) ? rightPath : undefined;
  const firstKind = read.kind(first);
  if (!prefix && (firstKind === "other" || firstKind === "apply" || firstKind === "cover")) return;
  if (read.tablet(first) || read.tablet(last)) return;
  const next = rinseTransition(firstKind, read.kind(last), prefix?.kind,
    prefix && read.kind(prefix.head), suffix?.kind);
  return next && selectedRinsePath(first, last, prefix, suffix, next, read.same);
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
    step.suffix ? rightPath : undefined, step.next, sameHead);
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
  const value = closeRinseTechnique(first, last, leftPath, rightPath, selectedTechniqueHeads);
  return value && compatible(value, synsem) ? value : undefined;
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

/** A bounded point in the actual ordered Action source. Disjoint positive
 * origin supports make point equality exactly the original sameHead test.
 * The point never reconstructs or substitutes for an AdviceFrame. */
export interface ProcedureTechniquePoint {
  readonly position: number;
  readonly kind: RinseAction;
}

/** Unlike independent coordination's terminal flags, explicit After can
 * select a reversed or interior head/end. Keep all three selected positions. */
export interface ProcedureSequenceTechnique {
  readonly first: TechniqueBoundary;
  readonly last: TechniqueBoundary;
  readonly path?: TechniquePath<ProcedureTechniquePoint>;
  readonly key: string;
}

function procedureTechniqueState(first: TechniqueBoundary, last: TechniqueBoundary,
  path?: TechniquePath<ProcedureTechniquePoint>): ProcedureSequenceTechnique {
  const point = (value: ProcedureTechniquePoint) => value.position + ":" + value.kind;
  const key = first + "/" + last + (path ? "/" + path.kind + "/" + point(path.head) +
    "/" + point(path.complement) + "/" + (path.continuation ? point(path.continuation) : "-") : "/none");
  return { first, last, path, key };
}

/** Transfer the original observation on an admitted actual singleton. The
 * leaf declarations prove no existing path; a positive mother is composed
 * below and never reclassified by pretending it is a new native leaf. */
export function procedureSequenceLeafTechnique(
  leaf: IndependentActionTechnique
): ProcedureSequenceTechnique | undefined {
  if (leaf.value || leaf.first !== leaf.last) return;
  return procedureTechniqueState(leaf.first, leaf.last);
}

/** An inert leaf can neither start nor finish a crossing technique.
 * A serial chain of these observations has no technique-path ambiguity. */
export function inertProcedureSequenceTechnique(technique: ProcedureSequenceTechnique): boolean {
  const inert = (kind: TechniqueBoundary) => kind === "blocked" || kind === "other";
  return !technique.path && inert(technique.first) && inert(technique.last);
}

/** When either endpoint is blocked or outside the technique alphabet,
 * this edge cannot start, continue or redirect a retained technique path.
 * Original transition points never use an "other" head or complement. */
export function neutralProcedureTechniqueEdge(
  left: ProcedureSequenceTechnique, right: ProcedureSequenceTechnique,
  relation: AdviceRelation.Before | AdviceRelation.After | AdviceRelation.Then
): boolean {
  if (left.path || right.path) return false;
  const first = relation === AdviceRelation.After ? right.first : left.last;
  const last = relation === AdviceRelation.After ? left.last : right.first;
  return first === "other" || first === "blocked" || last === "other" || last === "blocked";
}

const procedureTechniquePoints: TechniquePathSelectors<ProcedureTechniquePoint> = {
  kind: value => value.kind,
  same: (left, right) => left.position === right.position,
  // A blocked native boundary cannot enter the frontier below. Every point
  // retained in a path was selected from those same unblocked observations.
  tablet: () => false
};

function shiftedProcedureTechnique(path: TechniquePath<ProcedureTechniquePoint> | undefined,
  offset: number): TechniquePath<ProcedureTechniquePoint> | undefined {
  if (!path) return;
  const shift = (point: ProcedureTechniquePoint): ProcedureTechniquePoint =>
    ({ position: point.position + offset, kind: point.kind });
  return { kind: path.kind, head: shift(path.head), complement: shift(path.complement),
    ...(path.continuation ? { continuation: shift(path.continuation) } : {}) };
}

/** The explicit ordered-boundary part of composeAdministrationTechnique. All
 * inherited relations have both endpoints in one original daughter; exactly
 * the new edge crosses. Method is absent/procedure, Dose and scopes absent,
 * and selected Actions stay unchanged under this producing declaration.
 *
 * Source endpoints always remain left.last -> right.first. Only the temporal
 * first/last are reversed for After. Previous/prefix/suffix path priority
 * remains left then right, as in the original operation. No prefix is read. */
export function composeProcedureSequenceTechnique(
  left: ProcedureSequenceTechnique, right: ProcedureSequenceTechnique,
  leftMembers: number, rightMembers: number,
  relation: AdviceRelation.Before | AdviceRelation.After | AdviceRelation.Then
): ProcedureSequenceTechnique {
  if (leftMembers < 1 || rightMembers < 1)
    throw new TypeError("A declared procedure technique requires nonempty Action sources");
  const leftPath = left.path, rightPath = shiftedProcedureTechnique(right.path, leftMembers);
  const previous = leftPath ?? rightPath;
  let path = previous && compatibleUnmeasuredProcedureTechnique(previous.kind) ? previous : undefined;
  const firstKind = relation === AdviceRelation.After ? right.first : left.last;
  const lastKind = relation === AdviceRelation.After ? left.last : right.first;
  if (firstKind !== "blocked" && lastKind !== "blocked" &&
      (previous || mayCloseRinseKinds(firstKind, lastKind))) {
    const first: ProcedureTechniquePoint = {
      position: relation === AdviceRelation.After ? leftMembers : leftMembers - 1, kind: firstKind
    };
    const last: ProcedureTechniquePoint = {
      position: relation === AdviceRelation.After ? leftMembers - 1 : leftMembers, kind: lastKind
    };
    const next = closeRinseTechnique(first, last, leftPath, rightPath, procedureTechniquePoints);
    if (next && compatibleUnmeasuredProcedureTechnique(next.kind)) path = next;
  }
  return procedureTechniqueState(left.first, right.last, path);
}

/** Actual-reference half of the same original operation. The source proof
 * couples each retained path reference to its finite point; original joins
 * preserve those Actions and their origins. No SYNSEM is requested and no
 * Action is recovered from a range, interface key or reconstructed value. */
export function composeProcedureSequenceTechniquePayload(
  left: ProcedureSequenceTechnique, right: ProcedureSequenceTechnique,
  leftLast: AdviceFrame, rightFirst: AdviceFrame,
  relation: AdviceRelation.Before | AdviceRelation.After | AdviceRelation.Then,
  leftPath?: HpsgAdministrationTechnique, rightPath?: HpsgAdministrationTechnique
): HpsgAdministrationTechnique | undefined {
  if (left.path?.kind !== leftPath?.kind || right.path?.kind !== rightPath?.kind)
    throw new TypeError("A declared procedure path must retain its original selected technique");
  const previous = leftPath ?? rightPath;
  const retained = previous && compatibleUnmeasuredProcedureTechnique(previous.kind) ? previous : undefined;
  const firstKind = relation === AdviceRelation.After ? right.first : left.last;
  const lastKind = relation === AdviceRelation.After ? left.last : right.first;
  if (firstKind === "blocked" || lastKind === "blocked" ||
      !previous && !mayCloseRinseKinds(firstKind, lastKind)) return retained;
  const first = relation === AdviceRelation.After ? rightFirst : leftLast;
  const last = relation === AdviceRelation.After ? leftLast : rightFirst;
  const next = closeRinseTechnique(first, last, leftPath, rightPath, observedProcedureTechniqueHeads);
  return next && compatibleUnmeasuredProcedureTechnique(next.kind) ? next : retained;
}
