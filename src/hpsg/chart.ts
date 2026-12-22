import { unownedRelativeClock } from "./action-scope";
import { selectedActionOrigin } from "../action-origin";
import type { NativeUnificationSource } from "./unification";
import { completeCoverage, consumedCount, nativeSourceMeaning, SourceCursor, type PhaseList } from "./source-history";
import { evidenceLength } from "./evidence-history";
import { ObligationAgenda, ObligationBucket, ObligationCoverage, type ObligationLink } from "./obligation-agenda";
import type { HpsgUtteranceLink } from "./utterance-model";
import type { ClinicalMemberInput } from "./clinical-daughter-domains";
import type { ForestRankEnvelope, ForestSpanAdmission, HpsgUnpackBound, ConstraintPairAdmission } from "./constraint-forest";
import { DaughterDemand, type DaughterFactors, type DeferredLeaves } from "./daughter-demand";
import { LiveInventoryQueries, type LiveInventoryIndex, type LiveInventoryPredicate } from "./live-inventory-query";
import { compileDaughterPlan, publishAdmittedChartDaughter, sameRegisteredDaughterProduction, type HpsgProductionIdentity, requireDaughterDeclaration, daughterAlternatives, type DaughterFactor, DaughterRelationIndex, retireDaughter } from "./daughter-relation";
import { compareAgendaOrder, RELEASE_PHASE, type AgendaOrder, type SignAgendaOrder } from "./agenda-order";
import { completeSpanPaths, constraintForest, type ForestDaughterRelations, type ForestDeductions, type ForestOrdinaryRequest, type ForestSourceReader } from "./constraint-forest";
import { ownsProcedureIndication, procedureIndicationAfter, intrinsicActionDirective, selectedActionOwnsMethod, selectedActionLocalDuration } from "./action-binding";
import { codingEquivalent } from "../instruction-graph-ownership";
import { AdviceArgumentRole, AdviceForce, AdviceRelation } from "../types";
import { collectPredicateRanges } from "./condition-source";
import type { HpsgEventComplement, HpsgEventSelection } from "./event-constituents";
import { hasOpenInstructionDirective } from "./action-directives";
import { hasOpenActionDose, ownsDeclaredAccompaniment, independentApplicationChoice, provisionalAmountObject, selectedSpatialApplication } from "./action-binding";
import { hasOpenInstructionRelation } from "./instruction-relations";
import { equalStructuredValues } from "../stable-structure";
import { equalEventComplement, equalSynsemMeaning, NativePacking } from "./native-relation-admission";
import type { HpsgInstructionRelationView } from "./native-relation-projection";
import { Token } from "../parser-state";
import {
  HpsgDaughterKeyValue,
  HpsgDaughterValueKey,
  HpsgGrammar,
  HpsgMotherAcceptance, HpsgMotherTraits, HpsgOutsideDaughters,
  HpsgSynsem,
  HpsgPhraseRule,
  HpsgSign,
  HpsgType
} from "./signature";
import { equalFeatureGraphs, HPSG_TYPE_SYSTEM, type HpsgFeatureValue } from "./type-system";

export interface HpsgChartContext {
  tokens: Token[];
  /** Original live slot publication, installed only while this chart runs. */
  writeLiveProperty?(target: object, key: unknown, before: unknown, after: unknown): void;
  /** A Boolean witness over the original live chart row, maintained at publication. */
  hasLiveSign?(index: LiveInventoryIndex<{ readonly sign?: HpsgSign }>, at: number,
    predicate: LiveInventoryPredicate<HpsgSign>, observe?: HpsgMotherAcceptance["observeLive"]): boolean;
}

interface LiveDaughter {
  agendaIndex: number;
  sign?: HpsgSign;
}
type ProductInventory = readonly (readonly Pick<LiveDaughter, "sign">[] | undefined)[];

interface HpsgChartRankReceipt {
  readonly limit: number;
  readonly features: number;
  readonly ownedSource: number;
  readonly starts: Int32Array;
  readonly ends: Int32Array;
  readonly bodyEnd: number;
  readonly body?: { readonly features: number; readonly ownedSource: number;
    readonly score: number; readonly evidence: number };
  readonly fold?: HpsgSign["synsem"]["cont"]["utterance"];
}

export interface HpsgChartProvisionalOwner {
  readonly provisional?: HpsgChartProvisional;
}

/** One issued immutable recipient proof and its original publication owner. */
export interface HpsgChartProvisional {
  signs: readonly HpsgSign[];
  /** Same complete production as a whole root, still subject to
   * lexical competition outside its own signed interval. */
  closedInterval?: true;
  fixedRankProducer?: string;
  rankBasis?: readonly HpsgSign[];
  scopeEnd?: number;
  scopeBodyStart?: number;
  independentBodyRankBasis?: readonly HpsgSign[];
  scopeWitnesses?: readonly HpsgSign[];
  /** Complete attachments in authored order with the same closed
   * selection and projected clinical allocation on both folds. */
  independentReadings?: HpsgSign[];
  completeScope?: (modifier: HpsgSign) => HpsgSign | undefined;
  /** Closed event heads whose only signed consumer is inside this
   * terminal source dependency, never the staged utterance. */
  localRankHeads?: ReadonlySet<HpsgSign>;
  /** Rank witnesses establish an envelope but must not become parser
   * daughters ahead of the ordinary producer and its original agenda. */
  boundsOnly?: boolean;
  /** Necessary span of the surviving operands; not a ranking certificate. */
  admitsSpan?(start: number, end: number, observe?: HpsgMotherAcceptance["observeLive"]): boolean;
  supplies?(owner: HpsgSign, start: number, end: number, rule: HpsgProductionIdentity): boolean;
  discard(): void;
  /** Copied evidence retains this original field owner, never another source. */
  rankReceiptOwner?: HpsgChartProvisionalOwner;
  /** The original receipt's numeric compilation; no selection callbacks. */
  compiledRank?: HpsgChartRankReceipt;
}

interface LocalChartDomains {
  /** Fully discharged alternatives in native competition order. */
  closedReadings?: HpsgSign[];
  /** The selected calendar scopes have their own ranked recipient proof. */
  readonly rankedPartition?: boolean;
  /** A local argument boundary can intersect the live member postings.
   * Only a partition with all daughters can supply the posting itself. */
  readonly partition?: readonly (ClinicalMemberInput |
    Pick<ClinicalMemberInput, "owner" | "marker" | "link" | "start" | "end" | "time">)[];
  /** A signed prefix before an overt marker with no possible right
   * operand. The original chart still owns every lexical ending. */
  fragmentEnd?: number;
  /** Whether a partial root retains the complete governed interval and
   * outranks any fragment disjoint from one of its required members. */
  coversArguments?(sign: HpsgSign): boolean;
  /** Keep a local link competition intact until it releases the scope
   * needed by the ranked root. */
  deferRank?: boolean;
  /** This projection can close only under the ranked recipient scope. */
  requiresRank?: boolean;
  /** Lexical variants offered only under a complete ownership proof. */
  provisional?: HpsgChartProvisional;
  /** On failed ownership a grammar may release one further local
   * dependency before returning to the unrestricted agenda. */
  broaden?(rejected: HpsgSign): boolean;
  /** End of the independent member owning each token. Adjacent
   * daughters must fit one member until the first product decision. */
  memberEnds?: Int32Array;
  /** Exact locally closed operands of the original staged production. */
  localOperandSpans?: readonly { start: number; end: number }[];
  /** The original local operand reader retains every enclosed selected request. */
  acceptsLocalSelectedRequests?: true;
  /** A product may need the ordered native daughters of a winning
   * sign. Index only this pass, by the actual realized mother. */
  retainDaughters?(sign: HpsgSign, left: HpsgSign, right: HpsgSign): void;
  completeProduct?(inventory: ProductInventory,
    uniqueMaximum: (readings: HpsgSign[]) => HpsgSign | undefined,
    rankOperand: (readings: HpsgSign[], end: number, marker?: HpsgSign, start?: number) => HpsgSign | undefined): HpsgSign | HpsgSign[] | undefined;
  admits(start: number, end: number, observe?: HpsgMotherAcceptance["observeLive"]): boolean;
  deferred?: ReadonlySet<HpsgSign>;
  admitsStaged?(start: number, end: number, observe?: HpsgMotherAcceptance["observeLive"]): boolean;
  /** A domain may have typed demand beyond its extent. A rejected
   * native mother stays recoverable by ordinary agenda widening. */
  admitsMother?(type: HpsgType, start: number, end: number, synsem: HpsgSynsem, score: number, evidenceCount: number): boolean;
  owns(root: HpsgSign, observe?: HpsgMotherAcceptance["observeLive"]): boolean;
  /** Every subspan of this interval retains ordinary local competition. */
  unrestricted?(start: number, end: number): boolean;
  compareRoots?(candidate: HpsgSign, incumbent: HpsgSign): number;
  /** Prove that tied local readings differ only in a selected native receipt. */
  refinesLocalRoot?(candidate: HpsgSign, incumbent: HpsgSign): boolean;
  admitsDaughters?: {
    (left: HpsgSign, right: HpsgSign,
      inventory: readonly (readonly LiveDaughter[] | undefined)[], observe?: HpsgMotherAcceptance["observeLive"]): boolean;
    native?(left: HpsgSign | NativeUnificationSource, right: HpsgSign | NativeUnificationSource,
      inventory: readonly (readonly LiveDaughter[] | undefined)[], observe?: HpsgMotherAcceptance["observeLive"]): boolean;
  };
}

type LexicalCover = readonly (readonly { sign: HpsgSign }[] | undefined)[];

/** Given the reachable lexical daughters, project those also able to reach
 * the right edge for a complete-root proof. Keep every terminal and its
 * original order in the ordinary agenda if the proof fails. */
export function completeLexicalRows(rows: LexicalCover, limit: number): LexicalCover {
  const suffix = new Uint8Array(limit + 1);
  suffix[limit] = 1;
  let complete: LexicalCover[number][] | undefined;
  for (let start = limit - 1; start >= 0; start--) {
    const row = rows[start];
    if (!row?.length) continue;
    let live = 0;
    for (const entry of row) if (suffix[entry.sign.span.end]) live++;
    if (live) suffix[start] = 1;
    if (live !== row.length) {
      complete ??= rows.slice();
      complete[start] = live ? row.filter(entry => suffix[entry.sign.span.end]) : undefined;
    }
  }
  return complete ?? rows;
}

interface ObservedGoal<TContext> {
  /** A rejected projection can leave a separate, verifiable scope
   * while earlier registered consumers still need the full agenda. */
  reopen?(root: HpsgSign): LocalChartDomains | undefined;
  coversArguments?(sign: HpsgSign): boolean;
  admits: {
    (rule: HpsgPhraseRule<TContext>, left: HpsgSign, right: HpsgSign): boolean;
    native?(rule: HpsgPhraseRule<TContext>, left: HpsgSign | NativeUnificationSource, right: HpsgSign | NativeUnificationSource): boolean;
  };
  terminalRank?(synsem: HpsgSynsem): number | undefined;
  owns(root: HpsgSign, observe?: HpsgMotherAcceptance["observeLive"]): boolean;
  unrestricted?(start: number, end: number): boolean;
}

export interface HpsgLexicalClosure<TContext> {
  /** A finite lexical dependency cover can constrain native full-root
   * demand without changing the grammar, its production or its agenda. */
  nativeDependencyCut?(context: TContext, grammar: HpsgGrammar<TContext>,
    starts: readonly (readonly LiveDaughter[] | undefined)[]): ForestSpanAdmission | undefined;

  /** Read the admitted lexical inventory before selecting semantic closure or rank. */
  observeLexicalInventory?(context: TContext, starts: readonly (readonly LiveDaughter[] | undefined)[]): void;

  /** Publish prospective lexical obligations before any rule observes
   * its daughters. The actual winner still belongs to the live chart. */
  prepare?(context: TContext, lexicalEnd: number,
    starting: (start: number) => readonly LiveDaughter[] | undefined): void;
  daughterFactors?(context: TContext, starts: readonly (readonly LiveDaughter[] | undefined)[],
    partition?: LocalChartDomains["partition"]): undefined | DaughterFactors & {
      /** Local argument support leaves independent recipient and rank domains live. */
      readonly localArguments?: boolean;
    readonly dependencies: readonly object[];
    suppliedBy?(operands: readonly HpsgSign[]): boolean;
    unmet(root: HpsgSign, visit: (key: object) => void): void;
  };
  /** A partial parse cannot consume part of a selected lexical dependency
   * as an independent clinical argument. Full readings still compete. */
  fragmentDomain?(context: TContext, starts: readonly (readonly LiveDaughter[] | undefined)[]):
    (sign: HpsgSign) => boolean;
  compareOwnedRoots?(context: TContext, candidate: HpsgSign, incumbent: HpsgSign): number;
  /** On this domain ownership order (including nonzero preferences)
   * depends only on the original complete signs. Reuse requires the
   * same comparator, domain and an unchanged set of competing roots. */
  fixedOwnedRoots?: {
    readonly compare: NonNullable<HpsgLexicalClosure<TContext>["compareOwnedRoots"]>;
    /** False disables reuse. A nonempty key identifies the active
     * comparison domain when the grammar has more than one. */
    current(context: TContext): boolean | string;
  };
  /** On a current domain the paired comparator is zero and has no effects
   * between admitted roots. Make no such assumption about a replacement. */
  neutralOwnedRoots?: {
    readonly compare: NonNullable<HpsgLexicalClosure<TContext>["compareOwnedRoots"]>;
    current(context: TContext): boolean;
    admits(root: HpsgSign): boolean;
  };
  completedNativeRoot?(context: TContext): ((root: HpsgSign) => boolean) | undefined;
  stagedDirectiveDomains?(context: TContext, starts: readonly (readonly LiveDaughter[] | undefined)[]):
    { admits(start: number, end: number): boolean; owns(root: HpsgSign, observe?: HpsgMotherAcceptance["observeLive"]): boolean } | undefined;
  /** A compulsory terminal can support a connected lexical cover.
   * The grammar must certify every requested argument and the whole cover. */
  connectedLexicon?(context: TContext, first: HpsgSign,
    rows: () => LexicalCover | undefined): LocalChartDomains | undefined;
  /** Complete local readings of independently governed source members. */
  directiveDomains?(context: TContext, starts: readonly (readonly LiveDaughter[] | undefined)[]):
    LocalChartDomains | undefined;
  /** Independent lexical dependencies that must also hold across a member boundary. */
  incidentDomains?(context: TContext, starts: readonly (readonly LiveDaughter[] | undefined)[],
    scope?: "staged"): LocalChartDomains | undefined;
  /** An unchanged grammar prefix may still publish its original built
   * signs, but cannot close an agenda containing other reachable rules. */
  competingGrammar?(context: TContext, grammar: HpsgGrammar<TContext>): HpsgGrammar<TContext> | undefined;
  /** A gap does not release the arguments of an independent member.
   * Offer a licensed but nonexclusive whole reading to the same agenda.
   * Only a domain that certifies its coverage and competitors may close. */
  independentMembers?(context: TContext, starts: readonly (readonly LiveDaughter[] | undefined)[],
    grammar: HpsgGrammar<TContext>, partial: boolean, offer: (sign: HpsgSign) => void):
    HpsgSign | LocalChartDomains | { observed: ObservedGoal<TContext> } | undefined;
  /** Necessary daughter capacity for a grammar-ranked root. Retry the
   * original competition when no complete preferred witness survives. */
  rankGoal?(candidates: readonly LiveDaughter[], starts: readonly (readonly LiveDaughter[] | undefined)[],
    ends: readonly (readonly LiveDaughter[] | undefined)[], limit: number, context: TContext):
    { supports: {
        (sign: HpsgSign): boolean;
        native?(source: NativeUnificationSource): boolean;
      };
      owns(root: HpsgSign, observe?: HpsgMotherAcceptance["observeLive"]): boolean;
      admits?(start: number, end: number): boolean;
      crossesTime?(start: number, end: number): boolean } | undefined;
  /** Two sources of demand in the same agenda. Only the ordinary
   * clinical root can close it. Observer work has no ranking weight. */
  observedGoal?(context: TContext, grammar: HpsgGrammar<TContext>, candidates: readonly LiveDaughter[],
    starts: readonly (readonly LiveDaughter[] | undefined)[], ends: readonly (readonly LiveDaughter[] | undefined)[]):
    ObservedGoal<TContext> | undefined;
  /** Whether a lexical ending supports speculative whole-root constraints. */
  closedEnding?(entries: readonly LiveDaughter[]): boolean;
  /** Restrict retained construction results to the native grammar and
   * its owned dependencies. Extension rules always run in full. */
  retainsDeductions?(context: TContext, grammar: HpsgGrammar<TContext>): boolean;
  /** Certify concatenation in the absence of gaps and lexical requests. */
  adjacentSpans?(context: TContext, grammar: HpsgGrammar<TContext>): boolean;
  rule: HpsgPhraseRule<TContext>;
  /** The producing grammar declares which live lexical occurrences need
   * its argument-binding visit. The chart does not select clinical roles. */
  requestsArgumentBinding?(sign: HpsgSign, priorType: HpsgType | undefined): boolean;
  /** Resolve local valence against the live lexical inventory, before any
   * phrase is attempted. Other grammars need no extra dependency pass. */
  bindArguments?(context: TContext, candidates: readonly LiveDaughter[],
    starts: readonly (readonly LiveDaughter[] | undefined)[],
    ends: readonly (readonly LiveDaughter[] | undefined)[], grammar: HpsgGrammar<TContext>,
    generation: () => number): void | {
      compareRoots?(candidate: HpsgSign, incumbent: HpsgSign): number;
      domains?: LocalChartDomains;
      /** The lexical obligations admit an independent observer projection. */
      observed?: ObservedGoal<TContext>;
    };
  /** Mark source proven by the grammar's closed local lexical constituents.
   * A typed compound may own a word without a standalone lexical analysis. */
  closedCoverage?(context: TContext, starts: readonly (readonly LiveDaughter[] | undefined)[],
    coverage: Uint8Array): void;
  /** Resolve deferred joins after the local agenda is saturated. Resume
   * this same agenda for every new mother if its domain remains open.
   * With no deferred work, return undefined to retain the live selection. */
  resolve?(context: TContext, starts: readonly (readonly LiveDaughter[] | undefined)[],
    ends: readonly (readonly LiveDaughter[] | undefined)[],
    offer: (rule: HpsgPhraseRule<TContext>, left: HpsgSign, right: HpsgSign) => HpsgSign | undefined): boolean | undefined;
  pending?(context: TContext): boolean;
  apply(modifiers: readonly LiveDaughter[], lexicalEnd: number,
    starting: (start: number) => readonly LiveDaughter[] | undefined,
    ending: (end: number) => readonly LiveDaughter[] | undefined,
    offer: {
      (left: HpsgSign, right: HpsgSign): HpsgSign | undefined;
      /** Use only for the actual operand role. Coverage, uniqueness and
       * other lexical evidence read the original source occurrences. */
      representatives(entries: readonly LiveDaughter[], left: boolean): readonly LiveDaughter[];
    }, context: TContext): void;
}

export interface HpsgChartOptions {
  preferWholeActionProgram?: boolean;
  limit?: number;
}

export interface HpsgChartParseResult {
  signs: HpsgSign[];
  best?: HpsgSign;
}

function tokenSpanLength(sign: HpsgSign): number {
  return Math.max(0, sign.span.end - sign.span.start);
}

/** Predicate syntax owns its markers, but an opaque operand has not
 * established a typed clinical extent inside them. Credit its coded or
 * measured siblings independently. No predicate candidate is discarded. */
/** A separately scoped withholding predicate restricts its own
 * position without taking the prepared Amount from the application.
 * A bound guard or an explicit calendar selector has its own scope. */
function terminalApplication(s: HpsgSynsem, receiver: import("../types").AdviceFrame, peer?: HpsgSynsem): boolean {
  const actions = s.valence.instructionActions;
  if (!actions?.length) return false;
  const last = actions[actions.length - 1];
  if (last === receiver) return true;
  const adjunct = s.cont.clinicalAdjunct, scopes = s.cont.scopedAdministrations;
  if (actions[actions.length - 2] !== receiver || last.predicate.semanticClass !== "withhold-administration" ||
      !s.cont.scopeClosed || scopes?.length !== 1 || !adjunct ||
      adjunct.unresolved) return false;
  const scope = scopes[0].condition, bound = scope.boundWithholdingActions;
  if (scope.frames.length !== 1 || selectedActionOrigin(scope.frames[0]) !== selectedActionOrigin(last) ||
      scope.targetStart !== last.span.start || scope.targetEnd !== last.span.end) return false;
  // Neither a bound condition nor the unallocated calendar selector is
  // an instruction to consume the material from the preparation.
  if (!last.args.length && adjunct.condition && !adjunct.conditionTarget)
    return bound?.length === 1 && bound[0] === last;
  if (last.args.length !== 1) return false;
  const time = last.args[0], range = time.span;
  if (time.role !== AdviceArgumentRole.Time || !range || !adjunct.evidence.some(e =>
        e.kind === "calendar-exclusion" && e.ranges.some(r => r.start === range.start && r.end === range.end))) return false;
  // An unallocated restriction can still have a complete reference to
  // its own predicate. It cannot take away the preceding recipient's
  // selected preparation. Its calendar target remains unresolved.
  const target = adjunct.conditionTarget;
  if (target) {
    const source = target.sourceActionRanges;
    return !!target.allocationUnresolved && !target.hasUnconsumedSource && !!target.condition &&
      !adjunct.condition && source?.length === 1 && source[0].start === last.span.start &&
      source[0].end === last.span.end && target.excludedWeekdays?.length === 1 &&
      bound?.length === 1 && bound[0] === last;
  }
  if (adjunct.condition) return bound?.length === 1 && bound[0] === last;
  // After distribution the unselected position retains the same frame
  // with an empty binding. Its peer must actually bind that predicate.
  if (!peer) return false;
  const selected = peer.cont.scopedAdministrations?.[0]?.condition.boundWithholdingActions;
  return bound?.length === 0 && !!peer.cont.clinicalAdjunct?.condition &&
    selected?.length === 1 && selectedActionOrigin(selected[0]) === selectedActionOrigin(last);
}

/** A treatment locus may have a lexical concept without an anatomy code.
 * Require the actual lexical head inside the selected Site argument. */
function selectedTreatmentNominal(site: HpsgSynsem["valence"]["site"], arg: import("../types").AdviceArgument): boolean {
  const range = site?.range, span = arg.span, request = site?.lookupRequest;
  // A direct recipient may name a condition without an anatomical code.
  // Its lexical route and selected locative argument license the Site
  // even when it cannot supply an implicit treatment locus to another head.
  return !!site && !!(site.treatmentLocus || site.routeHint && !site.locationOnly &&
    site.attachmentClass === "administration" && site.actionOwner &&
    site.actionOwner.args.indexOf(arg) >= 0) && site.source === "text" && !site.coding && !site.spatialRelation &&
    !!arg.conceptId && arg.conceptId === site.text && arg.normalized === site.text &&
    !!site.locativeGovernor && site.actionOwner?.relation === site.locativeGovernor &&
    (arg.administrationTargetCount ?? 1) === (site.administrationTargetCount ?? 1) &&
    !!range && !!span && !!request && !request.isProbe && !!request.sourceText &&
    request.range?.start === range.start && request.range.end === range.end &&
    arg.text.length === span.end - span.start && arg.text.slice(range.start - span.start) === request.sourceText;
}

/** Preserve all outgoing links in authored order. The semantic checks
 * still inspect the original edge and both endpoints. */
function linksByOrigin(links: readonly HpsgUtteranceLink[]) {
  const outgoing = new Map<number, HpsgUtteranceLink[]>();
  for (const link of links) {
    const row = outgoing.get(link.from);
    if (row) row.push(link);
    else outgoing.set(link.from, [link]);
  }
  return outgoing;
}

export function ownedClinicalSourceRanges(
  sign: Pick<HpsgSign, "synsem"> | HpsgSynsem, includeIntrinsicHeads = true
): Array<{ start: number; end: number }> {
  const synsem = "synsem" in sign ? sign.synsem : sign;
  const ranges: Array<{ start: number; end: number }> = [];
  const course = synsem.cont.utterance;
  let outgoing: ReturnType<typeof linksByOrigin> | undefined;
  const collect = (synsem: HpsgSynsem, index: number) => {
    const scheduleRanges = synsem.head.schedule?.sourceRanges;
    const events = synsem.cont.eventSelections;
    const clinical = synsem.cont.clinicalAdjunct;
    const scoped = synsem.cont.scopedAdministrations;
    if (scheduleRanges) ranges.push(...scheduleRanges);
    const { head, valence } = synsem;
    // Compare the source owned by actual clinical daughters across categories.
    // A temporal reading of an ambiguous word is not intrinsically more specific
    // than its selected anatomical, method, route or quantity reading.
    if (head.method?.sourceRanges) ranges.push(...head.method.sourceRanges);
    else if (head.method?.sourceRange) ranges.push(head.method.sourceRange);
    if (head.route?.sourceRanges) ranges.push(...head.route.sourceRanges);
    else if (head.route?.sourceRange) ranges.push(head.route.sourceRange);
    const siteRange = valence.site?.range;
    if (siteRange) ranges.push(siteRange);
    // A selected instruction retains its own head and Sites when another
    // administration supplies the primary slots. Lexical Site tokens alone do
    // not prove that their meaning survived in this selected constituent.
    for (const action of valence.instructionActions ?? []) {
      const headRange = includeIntrinsicHeads ? intrinsicActionDirective(action)?.head : undefined;
      if (headRange) ranges.push(headRange);
      // A selected application or support head can retain a different
      // Action's Site. The transfer still owns its local Destination
      // even when it no longer supplies the Site slot.
      const binding = head.dose?.actionBinding;
      // A distributed Event repeats the same treatment when its implicit
      // link selects the same prepared Amount and its actual recipient.
      const prepared = includeIntrinsicHeads && binding?.preparation && binding.frame === action &&
        binding.administration && action.args.indexOf(binding.argument) >= 0;
      const distributed = prepared && course && (events?.some(event => event.owner === binding.administration &&
        event.kind === "coordination" && event.representation === "schedule" &&
        (outgoing ??= linksByOrigin(course.links)).get(index)?.some(link => {
          if (!link.implicit ||
              link.kind !== (event.coordination === "disjunction" ? "alternative" : "coordination") ||
              link.sourceRange.start !== event.source.start || link.sourceRange.end !== event.source.end) return false;
          const sibling = course.members[link.to].synsem.head.dose?.actionBinding;
          return sibling?.argument === binding.argument && sibling.administration &&
            selectedActionOrigin(sibling.administration) === selectedActionOrigin(event.owner!);
        })) ||
        // Explicitly coordinated Times can also share an actual Amount.
        // Check both ends of the transfer against the other member. The
        // same application owns the patient Site even when its local Time
        // arguments differ. Its preparatory Destination remains distinct.
        binding.administration && head.method?.applicationVerb &&
        valence.site?.actionOwner === binding.administration && siteRange &&
        selectedActionOwnsMethod(binding.administration, head.method) &&
        (outgoing ??= linksByOrigin(course.links)).get(index)?.some(link => {
          if (link.implicit || link.condition || link.phaseBoundary || link.recipientDomain) return false;
          const member = course.members[index], other = course.members[link.to], recipient = other.synsem;
          // Distinct alternatives can select the same preparation. The
          // choice retains both branches and their own local modifiers.
          const grouped = link.kind === "coordination" && member.administrationGroup &&
            other.administrationGroup === member.administrationGroup;
          const choice = link.kind === "alternative" && member.choice && other.choice &&
            member.choice.groupId === other.choice.groupId && member.choice.branchId !== other.choice.branchId;
          const amount = recipient.head.dose?.actionBinding, site = recipient.valence.site;
          if (choice && amount && independentApplicationChoice(synsem, recipient, link.sourceRange) &&
              terminalApplication(synsem, binding.administration!) && terminalApplication(recipient, amount.frame))
            return true;
          return !!(grouped || choice) &&
            amount?.argument === binding.argument && amount.preparation && amount.administration &&
            terminalApplication(synsem, binding.administration!, recipient) &&
            terminalApplication(recipient, amount.administration, synsem) &&
            selectedActionOrigin(amount.frame) === selectedActionOrigin(action) &&
            selectedActionOrigin(amount.administration) === selectedActionOrigin(binding.administration!) &&
            recipient.head.method?.applicationVerb && selectedActionOwnsMethod(amount.administration, recipient.head.method) &&
            site?.actionOwner === amount.administration && site.range && (
              site.range.start === siteRange.start && site.range.end === siteRange.end ||
              // Two applications can share their preparation while each
              // selects its own local Site and Time around an overt link.
              siteRange.end <= link.sourceRange.start && link.sourceRange.end <= site.range.start &&
              head.schedule && recipient.head.schedule &&
              binding.administration!.args.some(arg => arg.role === AdviceArgumentRole.Site &&
                arg.span?.end === siteRange.end && arg.span.start <= siteRange.start &&
                !!arg.relation && arg.relation === valence.site?.locativeGovernor) &&
              amount.administration.args.some(arg => arg.role === AdviceArgumentRole.Site &&
                arg.span?.end === site.range!.end && arg.span.start <= site.range!.start &&
                !!arg.relation && arg.relation === site.locativeGovernor));
        }));
      // Only a selected link between the two actual endpoints owns the
      // connective as part of the prepared treatment. A separate untimed
      // row retains the separator but loses that argument dependency.
      if (distributed) {
        for (const edge of synsem.cont.instructionRelations ?? []) {
          if (edge.kind === AdviceRelation.Then && !edge.implicit && edge.from.action === action &&
              edge.to.action === binding.administration) ranges.push(edge.sourceRange);
        }
        for (const edge of valence.instructionCoordinations ?? []) {
          if (edge.coordination === "conjunction" && !edge.implicit && edge.left === action &&
              edge.right === binding.administration) ranges.push(edge.sourceRange);
        }
      }
      // A terminal cleansing action with its own direct Site can follow
      // the measured application. The selected THEN retains its two actual
      // owners. An independent amount, cadence or reference stays open.
      const after = prepared && binding.administration && valence.site?.actionOwner === binding.administration &&
        synsem.cont.instructionRelations?.find(edge => {
          const next = edge.to.action, actions = valence.instructionActions;
          if (edge.kind !== AdviceRelation.Then || edge.implicit || edge.from.action !== binding.administration ||
              !next || next.force !== AdviceForce.Sequence || next.polarity || next.modality ||
              next.predicate.semanticClass !== "cleanse" || next.args.length !== 1 ||
              !actions || actions[actions.length - 1] !== next || actions[actions.length - 2] !== binding.administration ||
              binding.administration!.span.end > edge.sourceRange.start || edge.sourceRange.end > next.span.start ||
              valence.instructionReferences?.length || valence.instructionCondition || synsem.cont.guard ||
              synsem.cont.scopedAdministrations?.length || synsem.cont.clinicalAdjunct ||
              valence.prn && (!valence.prn.sourceRange || valence.prn.sourceRange.end > edge.sourceRange.start) ||
              head.schedule && !head.schedule.sourceRanges?.every(r => r.end <= edge.sourceRange.start)) return false;
          const arg = next.args[0];
          return arg.role === AdviceArgumentRole.Site && !arg.relation && !!arg.coding?.code && !!arg.span &&
            arg.span.start >= next.span.start && arg.span.end === next.span.end &&
            !codingEquivalent(arg.coding, valence.site?.coding);
        });
      const shared = prepared && binding.administration && valence.site?.actionOwner && valence.site.actionOwner !== action &&
        (binding.administration === valence.site.administrationOwner && valence.site.treatmentLocus ||
          // The receiving head can close the chain at its own coded
          // locative. When the chain continues, require the ordered
          // successor to confirm that same patient Site.
          binding.administration === valence.site.actionOwner && head.method?.applicationVerb &&
          selectedActionOwnsMethod(binding.administration, head.method) && (
            // An independently scoped Hold does not consume the prepared
            // material. Its binding must be complete here without a peer.
            (after || terminalApplication(synsem, binding.administration)) &&
            !(course && (outgoing ??= linksByOrigin(course.links)).get(index)?.some(link => {
              if (link.kind === "independent") return false;
              // The preparation can close before an explicit sequence
              // when the following procedure has its own selected Site
              // and Method. A shared cadence or Amount still connects them.
              if (link.kind !== "sequence" || !link.phaseBoundary || link.implicit || link.cadenceDonor !== undefined ||
                  link.prnAmountEllipsis || link.recipientDomain || link.condition) return true;
              const next = course.members[link.to].synsem, target = next.valence.site, owner = target?.actionOwner;
              return !owner || !target.range || !next.head.method?.procedureHead || !selectedActionOwnsMethod(owner, next.head.method) ||
                next.valence.instructionActions?.[0] !== owner || next.head.dose ||
                target.text === valence.site?.text || codingEquivalent(target.coding, valence.site?.coding) ||
                next.valence.instructionCondition || next.valence.instructionReferences ||
                owner.span.start < link.sourceRange.end || target.range.start < owner.span.start ||
                binding.administration!.span.end > link.sourceRange.start;
            })) &&
            valence.site.attachmentClass === "administration" && siteRange &&
            binding.administration.args.some(arg => arg.role === AdviceArgumentRole.Site && arg.span &&
              arg.span.start <= siteRange.start && arg.span.end === siteRange.end &&
              (valence.site?.locativeGovernor && arg.relation === valence.site.locativeGovernor ||
                selectedSpatialApplication(valence.site, arg)) && (
                !!arg.coding?.code && codingEquivalent(arg.coding, valence.site?.coding) ||
                // An uncoded instruction argument can contain the lexical
                // Site of this very application. Both select the same
                // governor and right edge. Keep any distinct identification
                // or structured argument for independent adjudication.
                !arg.coding && !arg.codings?.length && !arg.components?.length &&
                !arg.quantity && !arg.relationAlternatives?.length &&
                valence.site && (!arg.conceptId && !!valence.site.coding?.code || selectedTreatmentNominal(valence.site, arg)) &&
                !valence.site.coordination && !valence.site.destination && !valence.site.locationOnly &&
                (!valence.site.spatialRelation || selectedSpatialApplication(valence.site, arg)) &&
                !valence.site.restrictions?.length &&
                !binding.administration!.args.some(other => other !== arg && other.role === AdviceArgumentRole.Site))) ||
            distributed ||
            synsem.cont.instructionRelations?.some(edge => edge.kind === AdviceRelation.Then && !edge.implicit &&
              edge.from.action === binding.administration && edge.to.action?.args.some(arg =>
                arg.role === AdviceArgumentRole.Site && !!arg.span && codingEquivalent(arg.coding, valence.site?.coding)))) ||
          head.method?.supportVerb && valence.site.attachmentClass === "procedure" &&
          selectedActionOwnsMethod(binding.administration, head.method));
      if (shared && after) ranges.push(after.sourceRange);
      // A licensed local Duration belongs to this selected head. A runtime
      // or course candidate still waits for its independent duration scope.
      // Like the private head license, this cannot prove a SYNSEM-only bound.
      for (const argument of action.args) {
        if (argument.span && (argument.role === AdviceArgumentRole.Site ||
            shared && argument.role === AdviceArgumentRole.Destination ||
            binding?.preparation && binding.administration && binding.administration !== action &&
              argument.role === AdviceArgumentRole.Manner && ownsProcedureIndication(action, argument) ||
            includeIntrinsicHeads && argument.role === AdviceArgumentRole.Duration &&
            argument === selectedActionLocalDuration(action))) ranges.push(argument.span);
      }
    }
    for (const directive of valence.instructionDirectives ?? [])
      if (directive.complementSource) ranges.push(directive.complementSource);
    const prnRange = valence.prn?.sourceRange;
    if (prnRange) {
      // A conditional PRN is the same selected predicate, even when
      // its target is an administration rather than an instruction.
      const selected = valence.instructionConditionAntecedents?.find(d =>
        d.prnReading && d.sourceStart === prnRange.start && d.sourceEnd === prnRange.end);
      if (selected?.predicate) collectPredicateRanges(selected.predicate, ranges, prnRange.start, prnRange.end);
      else ranges.push(prnRange);
    }
    for (const constraint of valence.temporal?.constraints ?? []) ranges.push(constraint.sourceRange);
    if (head.dose) {
      ranges.push(...(valence.temporal?.doseRanges ?? []));
      if (head.dose.actionBinding?.argument.span) ranges.push(head.dose.actionBinding.argument.span);
      const binding = head.dose.actionBinding;
      // A measured preparation retains its ingredient when the next
      // Action supplies a separate patient dose. Count both source
      // ranges only on the selected relation with its actual Method.
      if (includeIntrinsicHeads && binding && !binding.preparation && !binding.administration &&
          binding.argument.role === AdviceArgumentRole.Amount && head.method?.headClass === "administration" &&
          !head.method.supportVerb && synsem.cont.instructionRelations) {
        for (const edge of synsem.cont.instructionRelations) {
          const before = edge.from.action, recipient = edge.to.action;
          if (edge.kind !== AdviceRelation.Then || edge.implicit || before?.predicate.semanticClass !== "prepare" ||
              before.polarity || before.modality || !recipient || recipient.force !== AdviceForce.Sequence ||
              recipient.polarity || recipient.modality || recipient.args.indexOf(binding.argument) < 0 ||
              !selectedActionOwnsMethod(recipient, head.method)) continue;
          for (const arg of before.args) if (arg.quantity && arg.span &&
              (arg.role === AdviceArgumentRole.Amount || arg.role === AdviceArgumentRole.Theme)) ranges.push(arg.span);
        }
      }
      // An opaque Object sharing the Amount has only that Amount's clinical
      // extent. Keep its full lexical binding, as for opaque predicate operands.
      if (binding?.nominal?.span && !provisionalAmountObject(binding, binding.nominal))
        ranges.push(binding.nominal.span);
    }
    // A completed temporal daughter owns its whole selected extent, including
    // non-recurring events, course bounds, pauses and calendar exclusions.
    for (const event of events ?? []) ranges.push(event.source);
    const addClinical = (adjunct: HpsgSign["synsem"]["cont"]["clinicalAdjunct"]) => {
      if (!adjunct) return;
      for (const evidence of adjunct.evidence) {
        const selected = evidence.kind === "condition" && (adjunct.condition || adjunct.conditionTarget) ||
          evidence.kind === "course-boundary" && (adjunct.courseStart || adjunct.courseEnd) ||
          evidence.kind === "treatment-pause" && adjunct.treatmentPause ||
          evidence.kind === "calendar-exclusion" &&
            (adjunct.excludedDates?.length || adjunct.excludedWeekdays?.length || adjunct.conditionTarget);
        // The first range is the actual clinical daughter; later ranges retain
        // ancillary source and do not supply another semantic extent.
        if (!selected) continue;
        if (evidence.ownedRanges) for (const range of evidence.ownedRanges) ranges.push(range);
        else if (evidence.ranges[0]) ranges.push(evidence.ranges[0]);
      }
    };
    addClinical(clinical);
    // A selected alternative between two measured administrations
    // owns its overt OR just as a single course limit owns the OR
    // within its unresolved criterion. Do not reward swallowing
    // the second administration as text solely for this connector.
    if (includeIntrinsicHeads && course && !course.pending && clinical?.courseEnd?.anchor === "unresolved" &&
        head.dose?.actionBinding && head.method && selectedActionOwnsMethod(head.dose.actionBinding.frame, head.method)) {
      const member = course.members[index];
      for (const link of (outgoing ??= linksByOrigin(course.links)).get(index) ?? []) {
        if (link.kind !== "alternative" || link.implicit || link.condition ||
            !member.choice || member.sourceRange.end > link.sourceRange.start) continue;
        const next = course.members[link.to], target = next.synsem.head;
        if (next.choice?.groupId === member.choice.groupId && next.choice.branchId !== member.choice.branchId &&
            link.sourceRange.end <= next.sourceRange.start && target.schedule && target.method &&
            target.dose?.actionBinding && target.dose.actionBinding !== head.dose.actionBinding &&
            selectedActionOwnsMethod(target.dose.actionBinding.frame, target.method)) ranges.push(link.sourceRange);
      }
    }
    for (const member of scoped ?? []) {
      addClinical(member.clinicalAdjunct);
      const predicate = member.condition.predicateDaughter ?? member.condition;
      const selected = predicate.predicate;
      if (selected)
        collectPredicateRanges(selected, ranges, predicate.sourceStart, predicate.sourceEnd);
      else ranges.push({ start: predicate.sourceStart, end: predicate.sourceEnd });
    }
  };
  if (course) for (let i = 0; i < course.members.length; i++) collect(course.members[i].synsem, i);
  else collect(synsem, 0);
  return ranges;
}

export function sourceLength(ranges: Array<{ start: number; end: number }>, tokens: PhaseList<Token>): number {
  if (!ranges.length) return 0;
  // Compare owned lexical source, excluding spaces between daughter tokens.
  // A compound alias cannot gain meaning merely by spanning their whitespace.
  if (ranges.length > 1) ranges.sort((left, right) => left.start - right.start || left.end - right.end);
  const cursor = new SourceCursor(tokens);
  let length = 0, coveredUntil = ranges[0].start, token = cursor.next();
  for (const range of ranges) {
    let start = Math.max(coveredUntil, range.start);
    while (start < range.end && token) {
      if (token.sourceStart >= range.end) break;
      const ownedStart = Math.max(start, token.sourceStart);
      const ownedEnd = Math.min(range.end, token.sourceEnd);
      if (ownedEnd > ownedStart) {
        length += ownedEnd - ownedStart;
        start = ownedEnd;
      }
      if (token.sourceEnd <= range.end) token = cursor.next();
      else break;
    }
    if (range.end > coveredUntil) coveredUntil = range.end;
  }
  return length;
}

function ownedClinicalSourceLength(sign: HpsgSign): number {
  return sourceLength(ownedClinicalSourceRanges(sign), sign.tokens);
}

/** Scope-independent local evidence is a reusable source-token projection.
 * Unknown or partial-token ownership retains the exact range comparator.
 * This is a rank input only: no alternative or evidence is discarded. */
function clinicalSourceProjection(tokens: readonly Token[]) {
  const starts = new Map<number, number>(), ends = new Map<number, number>();
  const lengths = new Uint32Array(tokens.length);
  const covered = new Uint8Array(tokens.length);
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (i && token.sourceStart < tokens[i - 1].sourceEnd) return ownedClinicalSourceLength;
    starts.set(token.sourceStart, i);
    ends.set(token.sourceEnd, i + 1);
    lengths[i] = token.sourceEnd - token.sourceStart;
  }
  const projections = new WeakMap<HpsgSynsem, readonly number[] | false>();
  const project = (synsem: HpsgSynsem): readonly number[] | false => {
    const prior = projections.get(synsem);
    if (prior !== undefined) return prior;
    if (synsem.cont.utterance || synsem.head.dose?.actionBinding?.preparation ||
        synsem.cont.clinicalAdjunct?.courseEnd?.anchor === "unresolved") {
      projections.set(synsem, false);
      return false;
    }
    const indices = new Set<number>();
    for (const range of ownedClinicalSourceRanges({ synsem })) {
      if (range.start === range.end) continue;
      const from = starts.get(range.start), to = ends.get(range.end);
      if (from === undefined || to === undefined || from >= to) {
        projections.set(synsem, false);
        return false;
      }
      for (let i = from; i < to; i++) indices.add(i);
    }
    const result = Array.from(indices);
    projections.set(synsem, result);
    return result;
  };
  return (sign: HpsgSign): number => {
    const course = sign.synsem.cont.utterance;
    // Complete native signs expose their complete shared source in order.
    // A partial or copied token extent may not expose the same intervals.
    if (!course || sign.span.start !== 0 || sign.span.end !== tokens.length ||
        sign.tokens.length !== tokens.length || sign.consumedTokenIndices.length !== tokens.length)
      return ownedClinicalSourceLength(sign);
    for (let i = 0; i < tokens.length; i++) if (sign.tokens[i] !== tokens[i])
      return ownedClinicalSourceLength(sign);
    covered.fill(0);
    let result = 0;
    for (const member of course.members) {
      const positions = project(member.synsem);
      if (!positions) return ownedClinicalSourceLength(sign);
      for (const position of positions) if (!covered[position]) {
        covered[position] = 1;
        result += lengths[position];
      }
    }
    return result;
  };
}

type FeatureCount = (sign: Pick<HpsgSign, "synsem">, witnessedAllocation?: boolean) => number;

/** The rank of a signed daughter depends on the allocation proof of
 * its containing scope. Reuse that reduction within one native selection.
 * Every occurrence still contributes, even for a shared daughter. */
function selectionFeatures(): FeatureCount {
  let regular: WeakMap<HpsgSynsem, number> | undefined, allocated: WeakMap<HpsgSynsem, number> | undefined;
  const read: FeatureCount = (sign, witnessed = false) => {
    const counts = witnessed ? (allocated ??= new WeakMap<HpsgSynsem, number>()) : (regular ??= new WeakMap<HpsgSynsem, number>());
    const previous = counts.get(sign.synsem);
    if (previous !== undefined) return previous;
    const count = countSynsemFeatures(sign, witnessed, read);
    counts.set(sign.synsem, count);
    return count;
  };
  return read;
}

function countSynsemFeatures(
  sign: Pick<HpsgSign, "synsem">, witnessedAllocation = false, read: FeatureCount = countSynsemFeatures
): number {
  const utterance = sign.synsem.cont.utterance;
  if (utterance) {
    // An explicit one-position scope owns the only recipient test. Count
    // that test's semantic result, not mirrored read evidence on siblings.
    const scope = utterance.adjuncts?.length === 1 ? utterance.adjuncts[0] : undefined;
    const target = scope?.synsem.cont.clinicalAdjunct?.conditionTarget;
    const local = witnessedAllocation || !!(scope && !scope.alternativeGroup && !scope.boundaryPending &&
      target && !target.site && !target.dose && !target.members && !target.quantifier &&
      !target.clockWindow && !target.clockLimit && !target.durationBounded &&
      !target.hasUnconsumedSource && !target.allocationUnresolved && target.timeOfDay?.length === 1 &&
      target.sourceActionRanges?.length === 1 &&
      scope.synsem.cont.scopedAdministrations?.length === 1 &&
      scope.synsem.cont.scopedAdministrations[0].condition.boundWithholdingActions?.length === 1);
    return utterance.members.reduce((count, member) => count + (member.daughters ?? [member]).reduce(
      (sum, daughter) => sum + read(daughter, local), 0), 0);
  }
  let count = 0;
  const { head, valence, cont } = sign.synsem;
  if (head.method) count += 1;
  if (head.route) count += 1;
  if (head.dose) count += 1;
  if (head.schedule) {
    count += 1;
    if (head.schedule.repeatCycle) count += 1;
    // A course and an Activity window can share one schedule record.
    // Count the second dependency only on the recipient that selected
    // the Event. A copied schedule cannot establish that ownership.
    const schedule = head.schedule, site = valence.site;
    if (schedule.duration !== undefined && schedule.durationUnit && schedule.attachmentClass !== "procedure" &&
        schedule.activityTiming?.length && site?.actionOwner && site.range) {
      const owner = selectedActionOrigin(site.actionOwner), end = site.range.end;
      for (const event of cont.eventSelections ?? []) {
        if (event.representation !== "schedule" || !event.owner || selectedActionOrigin(event.owner) !== owner ||
            event.source.start < end || event.daughters.length !== 1) continue;
        const part = event.daughters[0], times = event.timing?.schedule.activityTiming;
        if ((part.relation === AdviceRelation.Before || part.relation === AdviceRelation.After) &&
            part.nominal.temporalActivity && times?.length === 1 &&
            schedule.activityTiming.some(value => equalStructuredValues(value, times[0]))) {
          count += 1;
          break;
        }
      }
    }
  }
  if (valence.site) count += valence.site.coordination ? 3 : 1;
  if (valence.prn) count += 1;
  if (valence.instructions?.length) count += valence.instructions.length;
  if (valence.instructionActions?.length) count += valence.instructionActions.length;
  if (valence.patientInstruction) count += 1;
  const adjunct = cont.clinicalAdjunct;
  // An evidence view on a nonrecipient does not contribute a clinical
  // feature. A recognized but unbound target is retained for review,
  // not ranked above the actual signed restriction it could not select.
  if (adjunct && (!witnessedAllocation || adjunct.courseStart || adjunct.courseEnd || adjunct.treatmentPause ||
      adjunct.condition || adjunct.calendarDayCondition || adjunct.excludedDates?.length ||
      adjunct.excludedWeekdays?.length || adjunct.conditionTarget && !adjunct.conditionTarget.allocationUnresolved))
    count += 1;
  if (cont.guard || cont.scopedAdministrations?.length) count += 1;
  if (cont.clauseKind) count += 1;
  return count;
}

/** Prefer the completed Activity/action dependency over an independent timing
 * reading of that exact occurrence. Other event readings remain admissible
 * when no selected action daughter closes the same source and relation. */
function completesCompetingActivity(sign: HpsgSign, other: HpsgSign): boolean {
  const events = other.synsem.cont.eventSelections;
  if (!events?.length) return false;
  const competing = (source: { start: number; end: number }, relation: string | undefined,
    owner?: import("../types").AdviceFrame, actual?: HpsgEventComplement) =>
    events.some(event => {
      if (event.condition || event.source.start !== source.start || event.source.end !== source.end ||
          event.daughters.length !== 1 || event.daughters[0].nominal.kind !== "activity" ||
          event.daughters[0].relation !== relation) return false;
      if (!(owner && event.owner && selectedActionOrigin(owner) === selectedActionOrigin(event.owner)))
        return !event.owner || event.representation === "schedule";
      const daughter = event.daughters[0], nominal = daughter.nominal, selected = actual?.nominal;
      const action = selected?.action, method = selected?.actionSynsem?.head.method;
      const site = selected?.actionSynsem?.valence.site;
      // A complete selected Action may contain this generic Activity and its
      // one Site. Preserve caller-selected nominals (specificity 4), independent
      // qualifiers and any argument whose complete meaning is not represented.
      if (!action || !method?.sourceRange || !site?.range || !site.actionOwner ||
          !sign.synsem.head.method || !selectedActionOwnsMethod(action, sign.synsem.head.method) ||
          selectedActionOrigin(site.actionOwner) !== selectedActionOrigin(action) ||
          daughter.quantity !== actual!.quantity || daughter.cadence !== actual!.cadence ||
          daughter.recurring !== actual!.recurring || daughter.unresolved !== actual!.unresolved ||
          daughter.nominalRelation !== actual!.nominalRelation || daughter.argumentRelation !== actual!.argumentRelation ||
          nominal.actionSynsem || nominal.specificity === 4 || nominal.start !== selected!.start ||
          nominal.end !== selected!.end || nominal.lead !== selected!.lead ||
          nominal.temporalActivity || nominal.adjuncts?.length || nominal.locations?.length !== 1 ||
          nominal.argument?.role !== AdviceArgumentRole.Activity || nominal.argument.quantity ||
          nominal.argument.components?.length || nominal.argument.relation ||
          method.sourceRange.start !== action.span.start ||
          nominal.argument.text !== action.sourceText.slice(0, method.sourceRange.end - action.span.start)) return false;
      const location = nominal.locations[0].site, range = nominal.locations[0].source;
      return range.start === site.range.start && range.end === site.range.end &&
        action.args.some(argument => argument.role === AdviceArgumentRole.Site &&
          argument.span?.start === range.start && argument.span.end === range.end) &&
        site.text === location.text && site.routeHint === location.routeHint &&
        site.administrationTargetCount === location.administrationTargetCount &&
        site.treatmentLocus === location.treatmentLocus &&
        equalStructuredValues(site.coding, location.coding) && equalStructuredValues(site.i18n, location.i18n) &&
        equalStructuredValues(site.spatialRelation, location.spatialRelation) &&
        equalStructuredValues(site.restrictions, location.restrictions) &&
        equalStructuredValues(site.coordination, location.coordination) &&
        equalStructuredValues(site.lookupRequest?.nominalModifiers, location.lookupRequest?.nominalModifiers);
    });
  if (sign.synsem.cont.scopedAdministrations?.some(scope => {
    const condition = scope.condition;
    return condition.predicateTiming?.role === "activity" && condition.frames.length > 0 &&
      competing({ start: condition.sourceStart, end: condition.sourceEnd }, condition.relation);
  })) return true;
  return Boolean(sign.synsem.cont.eventSelections?.some(event => event.owner &&
    event.representation === "instruction" && event.daughters.length === 1 &&
    event.daughters[0].nominal.kind === "activity" &&
    competing(event.source, event.daughters[0].relation, event.owner, event.daughters[0])));
}

/** A binary procedural conjunction can realize the same verb at both heads.
 * Prefer the reading that binds both actual Method and WITH daughters when
 * its rival has those same lexical occurrences and leaves a binding open. */
function groundsCoordinatedDaughters(sign: HpsgSign, other: HpsgSign): boolean {
  const a = sign.synsem, b = other.synsem;
  const method = a.head.method, rivalMethod = b.head.method;
  if (method?.headClass !== "procedure" || method.sourceRanges?.length !== 2 ||
      rivalMethod && (rivalMethod.verb !== method.verb || rivalMethod.headClass !== method.headClass) ||
      a.head.dose !== b.head.dose || a.head.route !== b.head.route || a.head.schedule !== b.head.schedule ||
      a.valence.site !== b.valence.site || a.valence.prn !== b.valence.prn ||
      a.cont.condition !== b.cont.condition || a.cont.clinicalAdjunct !== b.cont.clinicalAdjunct) return false;

  const frames = a.valence.instructionActions, rivals = b.valence.instructionActions;
  const links = a.valence.instructionCoordinations, otherLinks = b.valence.instructionCoordinations;
  const events = a.cont.eventSelections, otherEvents = b.cont.eventSelections;
  if (frames?.length !== 2 || rivals?.length !== 2 || links?.length !== 1 || otherLinks?.length !== 1 ||
      events?.length !== 2 || otherEvents?.length !== 2) return false;
  const link = links[0], rivalLink = otherLinks[0];
  if (link.coordination !== "conjunction" || rivalLink.coordination !== link.coordination ||
      link.implicit !== rivalLink.implicit || link.sourceRange.start !== rivalLink.sourceRange.start ||
      link.sourceRange.end !== rivalLink.sourceRange.end) return false;

  let improves = false;
  for (let i = 0; i < frames.length; i++) {
    const origin = selectedActionOrigin(frames[i]), head = intrinsicActionDirective(origin)?.head;
    const range = method.sourceRanges[i], side = i === 0 ? "left" : "right";
    if (!head || range.start !== head.start || range.end !== head.end ||
        origin !== selectedActionOrigin(rivals[i]) || origin !== selectedActionOrigin(link[side]) ||
        origin !== selectedActionOrigin(rivalLink[side])) return false;
    const event = events[i], rival = otherEvents[i], daughter = event.daughters[0];
    if (event.owner !== frames[i] || event.daughters.length !== 1 || rival.daughters.length !== 1 ||
        daughter !== rival.daughters[0] || daughter.relation !== "with" ||
        (daughter.nominal.kind !== "substance" && daughter.nominal.kind !== "material" &&
         daughter.nominal.kind !== "opaque") ||
        event.representation !== "instruction" || rival.representation !== event.representation ||
        event.arguments?.length !== 1 || rival.arguments?.length !== 1 ||
        event.arguments[0] !== rival.arguments[0] || frames[i].args.indexOf(event.arguments[0]) < 0 ||
        rival.owner && selectedActionOrigin(rival.owner) !== origin) return false;
    if (!rival.owner || !rivalMethod || !selectedActionOwnsMethod(rivals[i], rivalMethod)) improves = true;
  }
  return improves;
}

function openSelection(sign: HpsgSign): boolean {
  const { head, valence, cont } = sign.synsem;
  // Only an actual preceding phase discharges a targeted replacement.
  // A terminal delimiter can close its local Amount/Course, not that target.
  if (cont.regimenAdjustment === "replace-target") return true;
  // A procedure plus its overt trailing relation is a daughter waiting
  // for the second endpoint, not a longer completed clinical fragment.
  // Implicit sentence delimiters can still terminate the first member.
  if (sign.type === "head-marker-phrase" && valence.instructionActions?.length && cont.instructionRelationMarkers) {
    const end = sign.tokens[sign.tokens.length - 1].sourceEnd;
    for (const marker of cont.instructionRelationMarkers)
      if (!marker.implicit && marker.sourceRange.end === end) return true;
  }
  // A relative interval still selecting an administration is a modifier,
  // not an independent order, even if it has combined with another Time.
  if (valence.relativeInterval && !head.dose && !head.method && !cont.utterance &&
      !valence.instructionActions?.length) return true;
  return Boolean(sign.synsem.cont.coordinationMarker || sign.synsem.cont.utterance?.pending || hasOpenInstructionDirective(sign.synsem) || hasOpenInstructionRelation(sign.synsem) || sign.synsem.valence.opaqueInstruction || sign.synsem.valence.instructionCondition || sign.synsem.valence.instructionSiteEllipsis || sign.synsem.valence.site?.lateralComplementRequired ||
    sign.synsem.cont.eventSyntax && sign.synsem.cont.eventSyntax.kind !== "phrase");
}

/** Distinct scoped heads each select their own complete Event. The
 * widest Event of a different action must not hide an unattached or
 * decomposed Activity on this one. Count one extent per actual owner;
 * multiple fragments of a single complement cannot add their widths. */
function guardedEventExtent(sign: HpsgSign): number {
  const { scopedAdministrations: scopes, eventSelections: events } = sign.synsem.cont;
  if (!scopes || scopes.length < 2 || !events || events.length < 2) return 0;
  const widths = new Map<import("../types").AdviceFrame, number>();
  for (const scope of scopes) for (const action of scope.condition.frames) widths.set(action, 0);
  if (widths.size < 2) return 0;
  let extent = 0;
  for (const event of events) {
    if (!event.owner || event.condition || event.representation !== "instruction") continue;
    const previous = widths.get(event.owner);
    if (previous === undefined) continue;
    const width = event.source.end - event.source.start;
    if (width > previous) {
      extent += width - previous;
      widths.set(event.owner, width);
    }
  }
  return extent;
}

/** Do not fragment one authored coordinate program into several
 * administrations just because different local parses selected a Method.
 * This witness is exact on actual selected actions and connector ranges;
 * scheduled recipients, guards and independent phases cannot use it. */
function preservesWholeActionProgram(direct: HpsgSign, fragmented: HpsgSign): boolean {
  if (direct.type !== "coordination-phrase" || direct.span.start !== fragmented.span.start ||
      direct.span.end !== fragmented.span.end ||
      direct.consumedTokenIndices.length !== fragmented.consumedTokenIndices.length) return false;
  const s = direct.synsem, u = fragmented.synsem.cont.utterance;
  if (!u || u.pending || u.adjuncts?.length || u.mealPattern || u.members.length < 2 || !u.links.length ||
      u.kind !== "coordination" && u.kind !== "alternative") return false;
  const actions = s.valence.instructionActions, links = s.valence.instructionCoordinations;
  if (!actions?.length || links?.length !== actions.length - 1) return false;
  const kind = u.kind === "coordination" ? "conjunction" : "disjunction";
  const pure = (value: HpsgSynsem) => {
    const { head, valence, cont, nonlocal } = value;
    return !head.dose && !head.schedule && !valence.prn && !valence.instructionCondition &&
      !valence.instructionConditionAntecedents?.length && !valence.instructionAmounts?.length &&
      !cont.clinicalAdjunct && !cont.guard && !cont.scopedAdministrations?.length &&
      !cont.eventSelections?.length && !nonlocal?.scopeRequirements?.length;
  };
  if (!pure(s)) return false;
  const sameProjection = (member: HpsgSynsem): boolean => {
    const r = s.head.route, q = member.head.route, m = s.head.method, n = member.head.method;
    const site = s.valence.site, other = member.valence.site;
    return Boolean(
      (r === q || r && q && r.code === q.code && r.attachmentClass === q.attachmentClass && r.productFormKey === q.productFormKey) &&
      (m === n || m && n && m.verb === n.verb && m.headClass === n.headClass &&
        m.productFormKey === n.productFormKey && equalStructuredValues(m.coding, n.coding)) &&
      (site === other || site && other && site.text === other.text &&
        site.routeHint === other.routeHint && site.attachmentClass === other.attachmentClass &&
        site.distributive === other.distributive && site.treatmentLocus === other.treatmentLocus &&
        site.administrationTargetCount === other.administrationTargetCount &&
        !site.coordination && !other.coordination && !site.restrictions?.length && !other.restrictions?.length &&
        !site.spatialRelation && !other.spatialRelation &&
        Boolean(site.lookupRequest) === Boolean(other.lookupRequest) &&
        (!site.lookupRequest || site.coding?.code &&
          site.lookupRequest.normalized === other.lookupRequest!.normalized &&
          site.lookupRequest.canonical === other.lookupRequest!.canonical) &&
        equalStructuredValues(site.coding, other.coding) && equalStructuredValues(site.i18n, other.i18n)));
  };
  let at = 0, edge = 0;
  let outgoing: ReturnType<typeof linksByOrigin> | undefined;
  for (let i = 0; i < u.members.length; i++) {
    const member = u.members[i], local = member.synsem.valence.instructionActions;
    if (!pure(member.synsem) || !sameProjection(member.synsem) || !local?.length ||
        member.phase !== u.members[0].phase ||
        member.daughters?.length || member.allowance || member.administrationGroup || member.authored === false)
      return false;
    if (i) {
      const outside = (outgoing ??= linksByOrigin(u.links)).get(i - 1)?.find(link => link.to === i);
      const joined = links[edge++];
      if (!outside || outside.implicit || outside.condition || outside.phaseBoundary || outside.kind !== u.kind ||
          !joined || joined.implicit || joined.coordination !== kind ||
          joined.sourceRange.start !== outside.sourceRange.start || joined.sourceRange.end !== outside.sourceRange.end)
        return false;
    }
    for (let j = 0; j < local.length; j++) {
      const next = actions[at++], selected = local[j];
      if (!next || next.polarity || next.modality || selectedActionOrigin(next) !== selectedActionOrigin(selected) ||
          !equalStructuredValues(next, selected)) return false;
      if (j) {
        const inMember = member.synsem.valence.instructionCoordinations?.[j - 1], joined = links[edge++];
        if (!inMember || !joined || joined.implicit || inMember.implicit ||
            joined.coordination !== kind || inMember.coordination !== kind ||
            joined.sourceRange.start !== inMember.sourceRange.start || joined.sourceRange.end !== inMember.sourceRange.end)
          return false;
      }
    }
  }
  if (at !== actions.length || edge !== links.length || u.links.length !== u.members.length - 1) return false;
  for (let i = 0; i < links.length; i++) if (links[i].implicit || links[i].coordination !== kind ||
      selectedActionOrigin(links[i].left) !== selectedActionOrigin(actions[i]) ||
      selectedActionOrigin(links[i].right) !== selectedActionOrigin(actions[i + 1])) return false;
  return true;
}

/** Only the complete independent constructor contributes these member terms.
 * Each term has to reach every bound at once. Incomparable or tied daughters
 * leave the unrestricted complete-root comparison in charge. */
export function uniqueIndependentMaximum(readings: HpsgSign[], completeEnd?: number): HpsgSign | undefined {
  let owned = 0, features = 0, score = -Infinity, evidence = Infinity;
  const ranks = readings.map(sign => {
    if (completeEnd !== undefined && !closedRoot(sign, completeEnd)) return;
    const ranges = ownedClinicalSourceRanges(sign);
    if (ranges.some(r => r.start < sign.tokens[0].sourceStart || r.end > sign.tokens[sign.tokens.length - 1].sourceEnd)) return;
    const width = sourceLength(ranges, sign.tokens), count = countSynsemFeatures(sign);
    owned = Math.max(owned, width);
    features = Math.max(features, count);
    // A closed root has no remaining score contribution. As in
    // isBetterSign, shorter evidence breaks only a tie in score.
    // For open daughters keep both bounds independent.
    if (completeEnd !== undefined && sign.score > score) evidence = evidenceLength(sign);
    else if (completeEnd === undefined || sign.score === score) evidence = Math.min(evidence, evidenceLength(sign));
    score = Math.max(score, sign.score);
    return { sign, width, count };
  });
  let witness: HpsgSign | undefined;
  for (const rank of ranks) {
    if (!rank) return;
    if (rank.width !== owned || rank.count !== features || rank.sign.score !== score ||
        evidenceLength(rank.sign) !== evidence) continue;
    if (witness) return;
    witness = rank.sign;
  }
  return witness;
}

/** Prefer an actual procedural qualifier over lending its cadence and
 * indication to a different measured recipient. Both candidates must retain
 * the same Amount, terminal Action and exact authored qualifier. */
export function completesProceduralIndication(candidate: HpsgSign, incumbent: HpsgSign): boolean {
  const selected = candidate.synsem.cont.utterance?.members;
  const other = incumbent.synsem.cont.utterance?.members;
  for (let i = 0; i < (selected?.length ?? 1); i++) {
    const a = selected?.[i].synsem ?? candidate.synsem, amount = a.head.dose?.actionBinding;
    const target = a.valence.instructionActions?.[a.valence.instructionActions.length - 1];
    if (!amount?.preparation || !amount.administration || a.head.schedule || a.valence.prn || !target) continue;
    for (const value of a.valence.temporal?.constraints ?? []) {
      const need = procedureIndicationAfter(target, value);
      if (!need) continue;
      for (let j = 0; j < (other?.length ?? 1); j++) {
        const b = other?.[j].synsem ?? incumbent.synsem, prior = b.head.dose?.actionBinding;
        const same = b.valence.instructionActions?.[b.valence.instructionActions.length - 1];
        const prn = b.valence.prn?.sourceRange, cadence = b.valence.temporal?.recurrenceRanges;
        if (prior?.administration && prior.argument === amount.argument &&
            selectedActionOrigin(prior.administration) === selectedActionOrigin(amount.administration) &&
            same && selectedActionOrigin(same) === selectedActionOrigin(target) &&
            prn?.start === need.start && prn.end === need.end && cadence?.length === 1 &&
            cadence[0].start === value.sourceRange.start && cadence[0].end === value.sourceRange.end) return true;
      }
    }
  }
  return false;
}

/** A bare nominal and an overt coordinated administration can cover the
 * same words. Only the latter receives the prepared Amount. Keep that
 * reading when the other operand and its governing Action also survive. */
function receivesCompetingNominal(direct: HpsgSign, other: HpsgSign): boolean {
  const actual = direct.synsem, nominal = other.synsem;
  const given = actual.head.dose?.actionBinding, prep = nominal.head.dose?.actionBinding;
  if (!given?.preparation || !given.administration || !prep?.preparation || prep.administration ||
      nominal.head.method ||
      actual.head.schedule !== nominal.head.schedule || actual.valence.site !== nominal.valence.site ||
      actual.valence.prn !== nominal.valence.prn || actual.valence.relativeInterval !== nominal.valence.relativeInterval ||
      actual.cont.guard !== nominal.cont.guard || actual.cont.condition !== nominal.cont.condition ||
      actual.cont.clinicalAdjunct !== nominal.cont.clinicalAdjunct) return false;
  const method = actual.head.method, source = method?.sourceRange;
  const links = actual.valence.instructionCoordinations, selected = actual.cont.eventSelections;
  if (!method || !source || !selected || !links || !selectedActionOwnsMethod(given.administration, method)) return false;
  // Refining the medium can replace the frame without changing its
  // lexical governor or measured argument.
  const sameBinding = selectedActionOrigin(given.frame) === selectedActionOrigin(prep.frame) &&
    given.argument === prep.argument;
  if (!sameBinding) {
    // actionDoseValence also licenses a quantified Theme as the prepared
    // Amount. Compare these two valences only when the same head selects
    // the very same medium and retains every other argument by identity.
    const left = given.frame, right = prep.frame;
    const head = intrinsicActionDirective(left)?.head;
    if (given.preparation === prep.preparation || !head ||
        !equalStructuredValues(head, intrinsicActionDirective(right)?.head) ||
        !equalStructuredValues(left.predicate, right.predicate) || left.force !== right.force ||
        left.polarity !== right.polarity || left.modality !== right.modality ||
        !given.argument.span || !given.argument.quantity ||
        !equalStructuredValues({ ...given.argument, role: prep.argument.role }, prep.argument) ||
        !right.args.some(arg => arg !== prep.argument && arg.relation && arg.quantity) ||
        !right.args.every(arg => arg === prep.argument || left.args.indexOf(arg) >= 0)) return false;
  }
  for (const event of nominal.cont.eventSelections ?? []) {
    if (event.kind !== "coordination" || event.coordination !== "conjunction" ||
        event.daughters.length !== 2 || !event.owner) continue;
    const [first, last] = event.daughters;
    // A caller-selected product is independently licensed as a nominal.
    if (!last.bare || last.nominal.specificity === 4 || event.arguments?.some(arg => arg.conceptId) ||
        direct.tokens[last.nominal.start - direct.span.start]?.sourceStart !== source.start ||
        direct.tokens[last.nominal.end - 1 - direct.span.start]?.sourceEnd !== source.end) continue;
    const owner = selectedActionOrigin(event.owner);
    const retained = selected.find(e => e.owner &&
      (sameBinding ? selectedActionOrigin(e.owner) === owner : e.owner === given.frame && event.owner === prep.frame) &&
      e.daughters.length === 1 && equalEventComplement(e.daughters[0], first));
    if (retained && links.some(link => !link.implicit && link.coordination === "conjunction" &&
        link.left === retained.owner && link.right === given.administration)) return true;
  }
  return false;
}

/** A preparation with a locally selected Activity can also be
 * projected as an independent schedule on the next directive. Compare
 * the actual same Amount, occurrence and authored Action origins. */
function selectsPreparationActivity(sign: HpsgSign, other: HpsgSynsem): boolean {
  const direct = sign.synsem;
  const binding = direct.head.dose?.actionBinding, events = direct.cont.eventSelections;
  if (!binding || binding.preparation || binding.administration || !events?.length ||
      direct.cont.utterance && direct.cont.utterance.members.length !== 1) return false;
  const split = other.cont.utterance, initial = split?.members[0]?.synsem ?? other;
  const actions = direct.valence.instructionActions, schedule = direct.head.schedule;
  if (!actions?.length || !schedule?.when?.length || split?.pending || split?.mealPattern || split?.adjuncts?.length ||
      direct.head.dose !== initial.head.dose || direct.head.method !== initial.head.method ||
      !equalStructuredValues(schedule.when, initial.head.schedule?.when)) return false;
  let selected: HpsgEventSelection | undefined;
  for (const event of events) {
    const owner = event.owner;
    if (!owner || owner.predicate.semanticClass !== "prepare" || owner.polarity || owner.modality ||
        event.representation !== "instruction" || !event.timing || event.condition || event.administration ||
        event.initialActivity || event.daughters.length !== 1 || !event.daughters[0].nominal.temporalActivity ||
        owner.span.end !== event.source.end || event.start <= sign.span.start ||
        selectedActionOrigin(owner).span.end !== sign.tokens[event.start - sign.span.start - 1]?.sourceEnd ||
        event.arguments?.length !== 1 || actions.indexOf(owner) < 0) continue;
    const argument = event.arguments[0], range = argument.span;
    if (argument.role !== AdviceArgumentRole.Activity || !range || range.end !== event.source.end ||
        !owner.args.some(arg => arg === argument || arg.role === argument.role && arg.relation === argument.relation &&
          arg.span?.start === range.start && arg.span.end === range.end)) continue;
    selected = event;
    break;
  }
  if (!selected) return false;
  const { source, daughters } = selected;
  const competes = (event: HpsgEventSelection) => event.source.start === source.start &&
    event.source.end === source.end && event.daughters[0]?.relation === daughters[0].relation;
  if (!split || split.members.length <= 1) {
    const prior = initial.valence.instructionActions;
    return prior?.length === actions.length && prior.every((f, i) =>
      selectedActionOrigin(f) === selectedActionOrigin(actions[i])) &&
      !!initial.cont.eventSelections?.some(event => competes(event) &&
        (!event.owner || selectedActionOrigin(event.owner).span.start >= event.source.end));
  }
  if (split.links.some(link => !link.implicit || link.condition || link.kind === "alternative")) return false;
  // An adjunct can have copied its Action to an earlier member.
  // All lexical heads must survive in order in the single program.
  let at = 0, shared = false, displaced = false;
  for (const member of split.members) {
    const s = member.synsem;
    if (member.choice || member.allowance || s.valence.prn || s.cont.guard || s.cont.condition ||
        member !== split.members[0] && (s.head.dose || s.head.schedule && !s.head.schedule.activityTiming?.length))
      return false;
    for (const event of s.cont.eventSelections ?? []) {
      if (!competes(event)) continue;
      shared = true;
      if (!event.owner || selectedActionOrigin(event.owner) !== selectedActionOrigin(selected.owner!)) displaced = true;
    }
    for (const frame of s.valence.instructionActions ?? []) {
      if (frame.polarity || frame.modality) return false;
      const original = selectedActionOrigin(frame);
      if (at < actions.length && selectedActionOrigin(actions[at]) === original) at++;
      else if (!actions.some(action => selectedActionOrigin(action) === original)) return false;
      else displaced = true;
    }
  }
  return shared && at === actions.length && (displaced ||
    !!direct.valence.instructionConditionAntecedents?.length);
}

/** An Amount on a preparation can survive in its own medication row even
 * when the same complete actions and a separate prescribed Amount are
 * available together. Prefer the latter only for the same receiving Method,
 * its unchanged schedule and the complete ordered procedural arguments. */
function retainsMeasuredPreparation(direct: HpsgSign, fragmented: HpsgSign): boolean {
  const course = fragmented.synsem.cont.utterance;
  if (!course) return !!fragmented.synsem.head.dose?.actionBinding?.preparation &&
    !fragmented.synsem.head.dose.actionBinding.administration && receivesCompetingNominal(direct, fragmented);
  if (course.members.length !== 2 || course.links.length !== 1 || course.pending ||
      course.mealPattern || course.adjuncts?.length) return false;
  const [first, second] = course.members, link = course.links[0];
  const prep = first.synsem, administration = second.synsem, complete = direct.synsem;
  const prepared = prep.head.dose?.actionBinding, given = administration.head.dose?.actionBinding;
  if (!prepared || prepared.administration || first.choice || second.choice || first.allowance || second.allowance ||
      link.condition || link.kind === "alternative" || complete.cont.utterance && complete.cont.utterance.members.length !== 1)
    return false;
  const actions = complete.valence.instructionActions;
  const left = prep.valence.instructionActions, right = administration.valence.instructionActions;
  if (!left?.length || !right?.length || actions?.length !== left.length + right.length) return false;
  for (let i = 0; i < actions.length; i++) {
    const original = i < left.length ? left[i] : right[i - left.length], actual = actions[i];
    if (selectedActionOrigin(actual) !== selectedActionOrigin(original) ||
        !original.args.every(argument => actual.args.indexOf(argument) >= 0)) return false;
  }
  // The Amount can instead belong to the already scheduled support
  // Method. A transfer and its located application then remain ordered
  // arguments of that administration, whichever side retains the transfer
  // in the competing split. Neither procedure supplies another dose.
  if (!prepared.preparation) {
    const { head, valence } = prep, target = administration.head;
    // A measured support or application can license a sequence of
    // procedures. In a competing coordination a local Activity may
    // project as a schedule. Require its exact owner in the single
    // program and the implicit connector on the same two Actions.
    const method = target.method, application = administration.valence.site?.actionOwner;
    if (!method || !application || !selectedActionOwnsMethod(application, method)) return false;
    const at = actions.indexOf(application), transfer = actions[at - 1];
    const continuation = method.procedureHead && link.kind === "coordination" && link.implicit &&
      !link.phaseBoundary && complete.valence.site?.actionOwner === application &&
      complete.valence.instructionCoordinations?.some(edge => edge.implicit && edge.coordination === "conjunction" &&
        edge.left === actions[left.length - 1] && edge.right === actions[left.length] &&
        edge.sourceRange.start === link.sourceRange.start && edge.sourceRange.end === link.sourceRange.end);
    if (!head.method || !head.method.supportVerb && !(continuation && head.method.applicationVerb) ||
        !head.schedule || head.dose?.defaulted || head.dose?.attachmentClass === "procedure" ||
        !prepared.argument.quantity || !selectedActionOwnsMethod(prepared.frame, head.method) ||
        complete.head.dose !== head.dose || complete.head.method !== head.method ||
        method.doseReference || target.dose || valence.prn || administration.valence.prn ||
        valence.relativeInterval || administration.valence.relativeInterval) return false;
    if (continuation) {
      const timing = target.schedule, route = complete.head.route;
      if (!transfer || at < left.length || !method.usesSiteRoute || head.route ||
          !target.route || !route || route.code !== target.route.code || route.attachmentClass !== "procedure" ||
          !equalStructuredValues(route.sourceRange, target.route.sourceRange) ||
          !equalStructuredValues(route.sourceRange, method.sourceRange) ||
          !timing?.activityTiming?.length || timing.sourceRanges?.length !== timing.activityTiming.length ||
          !timing.sourceRanges.every(r => retainsLocalActivity(complete, r))) return false;
      for (const key in timing) if (key !== "activityTiming" && key !== "sourceRanges" &&
          key !== "attachmentClass" && timing[key as keyof typeof timing] !== undefined) return false;
    } else if (application !== actions[actions.length - 1] || !method.applicationVerb ||
        target.schedule || target.route || complete.head.route !== head.route ||
        link.kind !== "sequence" && !(link.kind === "independent" && link.implicit)) return false;
    if (!transfer || application.args.length !== 1 || application.args[0].role !== AdviceArgumentRole.Site ||
        !application.args[0].span || !transfer.args.some(arg => arg.role === AdviceArgumentRole.Destination && arg.span) ||
        valence.site && valence.site.actionOwner !== left[left.length - 1] &&
          !(valence.site.destination && transfer.args.indexOf(valence.site.destination) >= 0)) return false;
    for (const member of [prep, administration, complete])
      if (member.valence.instructionCondition || member.valence.instructionWithholding?.some(d => !d.requiresNegation) ||
          member.cont.guard || member.cont.condition || member.cont.clinicalAdjunct ||
          member.cont.scopedAdministrations?.length) return false;
    for (const action of actions)
      if (action.force !== AdviceForce.Sequence || action.polarity || action.modality) return false;
    const timing = complete.head.schedule;
    if (timing === head.schedule) return true;
    // Adjacent selected Times can project one compound extent or the
    // contiguous daughter extents on the same retained Method.
    let prior = head.schedule;
    const whole = timing?.sourceRanges;
    if (!timing || whole?.length !== 1 || !prior.sourceRanges?.length) return false;
    const ranges = prior.sourceRanges;
    let end = ranges.length - 1;
    if (prior.activityTiming?.length === 1 && !timing.activityTiming &&
        retainsLocalActivity(complete, ranges[end])) {
      const { activityTiming, ...rest } = prior;
      prior = rest;
      end--;
    }
    if (end < 0 || ranges[0].start !== whole[0].start || ranges[end].end !== whole[0].end) return false;
    for (let i = 1; i <= end; i++) if (ranges[i - 1].end !== ranges[i].start) return false;
    return equalStructuredValues({ ...timing, sourceRanges: ranges }, prior);
  }
  if (prep.head.method || prep.head.route ||
      prep.valence.site || prep.valence.instructionCondition ||
      prep.cont.guard || prep.cont.condition || prep.cont.clinicalAdjunct || prep.cont.scopedAdministrations?.length ||
      !given || given.preparation || complete.head.dose?.actionBinding?.argument !== given.argument ||
      !complete.head.method || !selectedActionOwnsMethod(given.frame, complete.head.method) ||
      complete.valence.site !== administration.valence.site ||
      complete.valence.prn !== administration.valence.prn || complete.valence.relativeInterval !== administration.valence.relativeInterval ||
      complete.cont.guard !== administration.cont.guard || complete.cont.condition !== administration.cont.condition ||
      complete.cont.clinicalAdjunct !== administration.cont.clinicalAdjunct) return false;
  // A fragmented course can distribute its one trailing adjunct to both
  // members. Its source must actually follow the consuming head, and the
  // unfragmented alternative must retain the very same selected daughter.
  const receiverEnd = administration.head.method?.sourceRange?.end;
  const indication = prep.valence.prn, interval = prep.valence.relativeInterval;
  if (indication && (indication !== administration.valence.prn || receiverEnd === undefined ||
      !indication.sourceRange || indication.sourceRange.start < receiverEnd)) return false;
  if (interval && (interval !== administration.valence.relativeInterval || receiverEnd === undefined ||
      interval.sourceRange.start < receiverEnd)) return false;
  if (complete.head.schedule !== administration.head.schedule &&
      (!administration.valence.relativeInterval || !equalStructuredValues(complete.head.schedule, administration.head.schedule))) return false;
  const timing = prep.head.schedule;
  if (!timing) return true;
  if (interval && timing.sourceRanges?.length === 1 &&
      timing.sourceRanges[0].start === interval.sourceRange.start && timing.sourceRanges[0].end === interval.sourceRange.end &&
      Object.keys(timing).every(key => key === "administrationOffsetMinutes" || key === "relativeAdministrationInterval" ||
        key === "sourceRanges")) return true;
  // A free Activity can compete with the same source explicitly selected
  // by the preparation. Independent cadences, clocks and bounds stay open.
  if (timing.activityTiming?.length !== 1 || timing.sourceRanges?.length !== 1 ||
      Object.keys(timing).some(key => key !== "activityTiming" && key !== "sourceRanges" && key !== "attachmentClass")) return false;
  return retainsLocalActivity(complete, timing.sourceRanges[0]);
}

function retainsLocalActivity(complete: HpsgSynsem, range: { start: number; end: number }): boolean {
  return complete.cont.eventSelections?.some(event => event.representation === "instruction" && event.owner &&
    event.source.start === range.start && event.source.end === range.end &&
    event.arguments?.length === 1 && event.owner.args.indexOf(event.arguments[0]) >= 0) ?? false;
}

/** A complete measured Time can share a bare numeral and daypart with
 * an implicit second administration. The latter has no independently
 * authored medication head, unit or timing governor at that occurrence. */
function retainsMeasuredTime(direct: HpsgSynsem, other: HpsgSynsem): boolean {
  const durations = direct.valence.temporal?.durations, course = other.cont.utterance;
  if (!durations?.length || course?.members.length !== 2 || course.links.length !== 1 ||
      !course.links[0].implicit || course.links[0].kind !== "coordination" || course.links[0].condition) return false;
  const [first, last] = course.members;
  const prior = first.synsem, tail = last.synsem, quantity = tail.head.dose;
  if (!quantity || quantity.actionBinding || !direct.head.dose?.actionBinding ||
      direct.head.dose !== prior.head.dose || direct.head.method !== prior.head.method ||
      direct.head.route !== prior.head.route || direct.valence.site !== prior.valence.site ||
      direct.valence.instructionActions !== prior.valence.instructionActions ||
      prior.head.method !== tail.head.method || tail.valence.instructionActions?.length ||
      last.choice || last.allowance || tail.valence.prn || tail.cont.guard || tail.cont.condition ||
      tail.cont.clinicalAdjunct || tail.valence.instructions?.length) return false;
  const time = tail.valence.temporal, measure = time?.doseRanges, anchors = time?.eventAnchors;
  if (measure?.length !== 1 || anchors?.length !== 1 || !anchors[0].bare ||
      measure[0].start !== last.sourceRange.start || measure[0].end > anchors[0].sourceRange.start ||
      anchors[0].sourceRange.end !== last.sourceRange.end ||
      direct.head.schedule?.duration !== quantity.value || !direct.head.schedule?.durationUnit ||
      !durations.some(d => d.kind === "duration" && d.sourceRange.start === last.sourceRange.start &&
        d.sourceRange.end === last.sourceRange.end)) return false;
  // The same signed Time owns the tail in the intact reading. Preserve
  // explicit separate amounts and the original Action's other timings.
  return !!direct.valence.instructionActions?.some(action => action.args.some(argument =>
    argument.role === AdviceArgumentRole.Time && argument.span &&
    argument.span.start < last.sourceRange.start && argument.span.end === last.sourceRange.end)) &&
    !!prior.head.schedule && Object.keys(prior.head.schedule).every(key => key === "sourceRanges" ||
      equalStructuredValues(prior.head.schedule![key as keyof typeof prior.head.schedule],
        direct.head.schedule![key as keyof typeof prior.head.schedule]));
}

/** One provisional Object can span a known complement and the following
 * administration cadence. Prefer the actual daughters when they account
 * for the entire same source and are selected by the same governor. */
function closesObjectAndCadence(
  parts: readonly HpsgEventSelection[], alternatives: readonly HpsgEventSelection[]
): boolean {
  if (parts.length < 2) return false;
  for (const broad of alternatives) {
    if (!broad.owner || broad.kind !== "complement" || broad.daughters.length !== 1) continue;
    const generic = broad.daughters[0], nominal = generic.nominal, argument = nominal.argument;
    if (nominal.kind !== "opaque" || nominal.specificity === 4 || argument?.role !== AdviceArgumentRole.Object ||
        argument.conceptId || argument.coding || argument.codings?.length || argument.components?.length ||
        argument.quantity || nominal.adjuncts?.length) continue;
    const governor = selectedActionOrigin(broad.owner);
    for (const part of parts) {
      if (part.start !== broad.start || part.end >= broad.end || !part.owner ||
          selectedActionOrigin(part.owner) !== governor || part.representation !== "instruction" ||
          !part.daughters.every(d => d.nominal.kind !== "opaque" && d.relation === generic.relation)) continue;
      if (parts.some(time => time.start === part.end && time.end === broad.end &&
          time.representation === "schedule" && time.owner && selectedActionOrigin(time.owner) === governor &&
          time.daughters.some(d => d.recurring && d.nominal.kind === "event"))) return true;
    }
  }
  return false;
}

/** A weekday selected by the following withholding Action has an
 * explicit recipient. The same weekday on an earlier dose must
 * not win solely by contributing another schedule feature. */
function ownsFrontedCalendar(s: HpsgSynsem, other: HpsgSynsem): boolean {
  const target = s.cont.clinicalAdjunct?.conditionTarget;
  if (!target?.excludedWeekdays?.length || target.sourceActionRanges?.length !== 1 ||
      !s.head.dose || !other.head.dose || !other.head.schedule?.dayOfWeek?.length ||
      other.cont.clinicalAdjunct?.conditionTarget?.excludedWeekdays?.length) return false;
  const range = target.sourceActionRanges[0];
  for (const owner of s.valence.instructionActions ?? []) {
    if (owner.span.start !== range.start || owner.span.end !== range.end) continue;
    const head = other.valence.instructionActions?.find(value => value.span.start > range.start &&
      value.span.end === range.end && selectedActionOrigin(value) === selectedActionOrigin(owner));
    if (!head) continue;
    for (const arg of owner.args) {
      if (arg.role !== AdviceArgumentRole.Time || !arg.span || arg.span.end > head.span.start) continue;
      const time = arg.span;
      for (const old of other.valence.temporal?.constraints ?? []) {
        const owner = old.owner;
        if (old.sourceRange.end <= time.end && old.sourceRange.end > time.start &&
            (!owner || s.valence.instructionDirectives?.some(d =>
              d.pendingCalendar?.end === time.end && d.head.start === owner.span.start)) &&
            equalStructuredValues(old.value.dayOfWeek, target.excludedWeekdays)) return true;
      }
    }
  }
  return false;
}

/** The same selected weekday warning can survive either as a local
 * instruction or as an exclusion of the actual recipient. Prefer the
 * completed dependency only for the same selected target, dose and times. */
function closesCalendarTarget(s: HpsgSynsem, other: HpsgSynsem): boolean {
  const resolved = s.cont.clinicalAdjunct, pending = other.cont.clinicalAdjunct;
  if (!resolved?.excludedWeekdays?.length || pending?.excludedWeekdays?.length ||
      !pending?.conditionTarget?.excludedWeekdays?.length) return false;
  const target = resolved.conditionTarget;
  const dose = s.head.dose?.actionBinding, prior = other.head.dose?.actionBinding;
  if (!target?.sourceActionRanges?.length || target.allocationUnresolved || target.hasUnconsumedSource ||
      target.condition || target.durationBounded || resolved.unresolved || pending.unresolved ||
      !dose || !prior || dose.argument !== prior.argument || !s.head.schedule || !other.head.schedule ||
      selectedActionOrigin(dose.administration ?? dose.frame) !== selectedActionOrigin(prior.administration ?? prior.frame) ||
      !equalStructuredValues(target, pending.conditionTarget) ||
      !equalStructuredValues(resolved.excludedWeekdays, target.excludedWeekdays)) return false;
  const { dayOfWeek, ...rest } = s.head.schedule, { dayOfWeek: original, ...before } = other.head.schedule;
  return equalStructuredValues(rest, before);
}

/** A shared course can leave an earlier, separately measured Site with a
 * duration but no position in that course. Only the original Event daughter
 * can close that dependency on the common administration head. */
function partialRecipientTime(s: HpsgSynsem): boolean {
  const group = s.cont.utterance;
  if (!group || group.members.length !== 2 || group.links.length !== 1) return false;
  const first = group.members[0].synsem, second = group.members[1].synsem;
  return !!first.valence.site && !!second.valence.site && !!first.head.schedule &&
    !first.head.schedule.when?.length && !first.head.schedule.timeOfDay?.length &&
    !first.cont.eventSelections?.length && !!second.head.schedule?.when?.length;
}

function completesRecipientTime(s: HpsgSynsem, other: HpsgSynsem): boolean {
  if (!partialRecipientTime(other)) return false;
  const group = s.cont.utterance, prior = other.cont.utterance!;
  if (!group || group.members.length !== 2 || group.links.length !== 1) return false;
  const link = group.links[0], [left, right] = group.members;
  if (link.kind !== "coordination" || link.implicit || link.condition || link.phaseBoundary ||
      link.from !== 0 || link.to !== 1 || link.sourceRange !== prior.links[0].sourceRange ||
      prior.links[0].kind !== link.kind || left.choice || right.choice || left.phase !== right.phase) return false;
  const a = left.synsem, b = right.synsem, x = prior.members[0].synsem, y = prior.members[1].synsem;
  const method = a.head.method, binding = a.head.dose?.actionBinding;
  if (!method || method.headClass !== "administration" || method !== b.head.method || method !== x.head.method ||
      method !== y.head.method || !binding || binding.preparation || !b.head.dose || b.head.dose.actionBinding ||
      b.head.dose.defaulted || a.head.dose !== x.head.dose || b.head.dose !== y.head.dose ||
      a.valence.site !== x.valence.site || !equalStructuredValues(b.valence.site, y.valence.site)) return false;
  const owner = binding.administration ?? binding.frame;
  if (!a.valence.instructionActions || a.valence.instructionActions.indexOf(owner) < 0 ||
      owner.args.indexOf(binding.argument) < 0 ||
      !selectedActionOwnsMethod(owner, method) || b.valence.instructionActions?.length ||
      a.valence.prn || b.valence.prn || a.cont.condition || b.cont.condition || a.cont.guard || b.cont.guard ||
      a.cont.clinicalAdjunct || b.cont.clinicalAdjunct ||
      a.cont.scopedAdministrations?.length || b.cont.scopedAdministrations?.length) return false;
  const time = a.cont.eventSelections?.[0], schedule = a.head.schedule, tail = b.head.schedule;
  const site = b.valence.site?.range, amount = b.valence.temporal?.doseRanges;
  // Selecting the event on the overt Method may add its Action owner.
  // The complement daughters and timing must still be the very same ones.
  const event = b.cont.eventSelections?.[0];
  if (!time || !event || !event.timing || time.representation !== "schedule" || event.representation !== "schedule" ||
      event !== y.cont.eventSelections?.[0] || event.owner || time.owner && time.owner !== owner ||
      time.timing !== event.timing || time.daughters !== event.daughters || time.source !== event.source ||
      !site || amount?.length !== 1 ||
      time.source.start < site.end || time.source.start < amount[0].end ||
      !schedule?.when?.length || schedule.when !== tail?.when ||
      !equalStructuredValues(tail, y.head.schedule) || !equalStructuredValues(schedule, tail)) return false;
  const { when, sourceRanges, attachmentClass, ...shared } = schedule;
  const { sourceRanges: priorRanges, attachmentClass: priorClass, ...partial } = x.head.schedule!;
  return !!priorRanges?.length && priorRanges.every(range => sourceRanges?.some(source =>
    source.start === range.start && source.end === range.end)) && equalStructuredValues(shared, partial);
}

/** A final verbal daughter of a coordinated Activity can also head its
 * own selected Site. Keep both analyses available for event composition.
 * At equal coverage, prefer the Method which actually owns that Site. */
function ownsActivitySite(sign: HpsgSynsem, other: HpsgSynsem): boolean {
  const site = sign.valence.site, orphan = other.valence.site;
  if (!site?.actionOwner || !orphan?.range || orphan.actionOwner || orphan.administrationOwner ||
      !site.locativeGovernor || site.locativeGovernor !== orphan.locativeGovernor ||
      site.range?.start !== orphan.range.start || site.range.end !== orphan.range.end ||
      site.text !== orphan.text || !other.cont.eventSelections) return false;
  const method = sign.head.method, range = method?.sourceRange;
  if (!method || !range || !selectedActionOwnsMethod(site.actionOwner, method) ||
      site.actionOwner.span.start !== range.start || site.actionOwner.span.end < site.range.end) return false;
  for (const event of other.cont.eventSelections) {
    if (event.kind !== "coordination" || event.source.end !== range.end) continue;
    const last = event.daughters[event.daughters.length - 1];
    if (last?.bare && last.nominal.siteValence === "action" && last.nominal.specificity !== 4 &&
        last.nominal.end === event.end && (last.relation === AdviceRelation.Before ||
          last.relation === AdviceRelation.After)) return true;
  }
  return false;
}

/** An authored dose with no other carrier, beside a fragment that carries
 * no medication field at all (an independent instruction tail). */
function displacesBareTail(dosed: HpsgSign, tail: HpsgSign): boolean {
  const dose = dosed.synsem.head.dose;
  // An ungoverned temporal argument is not a competing medication clause.
  // Its lexical points stay on the modifier; the disjoint measured order wins.
  const source = tail.synsem, clocks = source.valence.temporal?.clocks;
  if (dose && !dose.defaulted && (dose.value !== undefined || dose.range) &&
      !source.head.dose && !source.head.method && !source.cont.utterance &&
      !source.valence.instructionActions?.length && source.head.schedule?.attachmentClass === "procedure" &&
      clocks?.length && clocks.every(unownedRelativeClock)) return true;
  if (!dose?.unit || dose.value === undefined && !dose.range || dose.actionBinding) return false;
  const { head, valence, cont } = source;
  if (head.dose || head.route || valence.prn || cont.utterance || cont.condition || cont.guard) return false;
  // A dose with its own recurrence also outranks a longer procedure
  // whose site and timing belong to that procedure alone.
  if ((head.schedule || head.method || valence.site || valence.temporal || cont.clinicalAdjunct) &&
      (!measuredRecurrence(dosed) || head.method?.headClass === "administration" ||
       valence.site && valence.site.attachmentClass !== "procedure" ||
       head.schedule && head.schedule.attachmentClass !== "procedure")) return false;
  // A source-bearing restriction is not a bare, independent instruction.
  // It can own a Time or warning that must reach the selected medication.
  for (const action of valence.instructionActions ?? []) {
    if (action.polarity || action.modality || action.force === AdviceForce.Warning ||
        action.force === AdviceForce.Caution) return false;
  }
  return true;
}

/** A detached warning can retain the spelling of an authored Then
 * only as boundary metadata. Where both candidates select the same
 * members, prefer the one retaining the original Action-to-Action edge. */
function retainsMeasuredProcedureSequence(direct: HpsgSign, detached: HpsgSign): boolean {
  if (direct.span.start !== detached.span.start || direct.span.end !== detached.span.end) return false;
  const closed = direct.synsem.cont.utterance, u = detached.synsem.cont.utterance;
  const primary = u?.members[0], tail = u?.adjuncts?.[0];
  const before = primary?.synsem, after = tail?.synsem;
  const complete = direct.type === "procedure-sequence-phrase" ? direct.synsem :
    closed?.members.length === 1 && !closed.links.length && !closed.pending && !closed.mealPattern &&
    !closed.adjuncts?.length && !closed.members[0].daughters?.length && !closed.members[0].allowance &&
    !closed.members[0].administrationGroup && closed.members[0].phase === primary?.phase &&
    equalStructuredValues(closed.members[0].sourceRange, primary?.sourceRange) ? closed.members[0].synsem : undefined;
  if (!complete) return false;
  const { head, valence, cont } = complete;
  if (!u || !primary || !before || !tail || !after || u.pending || u.mealPattern || u.members.length !== 1 ||
      u.links.length || u.adjuncts!.length !== 1 || primary.daughters?.length || primary.allowance ||
      primary.administrationGroup || tail.from !== 0 || tail.to !== 0 || tail.alternativeGroup ||
      tail.boundaryPending || tail.pendingPhaseQualifier || tail.recipientBoundary ||
      !head.dose?.actionBinding || !head.schedule?.frequency || !equalStructuredValues(head, before.head) ||
      after.head.dose || after.head.method || after.head.schedule || cont.clinicalAdjunct || cont.utterance) return false;
  for (const value of [complete, before, after]) {
    if (value.valence.prn || value.cont.condition || value.cont.guard || value.cont.scopedAdministrations?.length ||
        value.valence.instructionCondition || value.valence.instructionConditionAntecedents?.length) return false;
  }
  const actions = valence.instructionActions, first = before.valence.instructionActions, peer = after.valence.instructionActions;
  const links = cont.instructionRelations, own = links?.[0], then = links?.[1];
  const marker = after.cont.clinicalAdjunct?.programBoundary;
  if (actions?.length !== 2 || !first || first.length < 1 || first.length > 2 ||
      peer?.length !== 1 || !peer[0].polarity ||
      first.length === 2 && !equalStructuredValues(first[1], peer[0]) ||
      !equalStructuredValues(actions[0], first[0]) || !equalStructuredValues(actions[1], peer[0]) ||
      links?.length !== 2 || own?.kind !== AdviceRelation.After || !own.from.action || !own.to.action ||
      before.cont.instructionRelations?.length !== 1 || !equalStructuredValues(own, before.cont.instructionRelations[0]) ||
      then?.kind !== AdviceRelation.Then || then.implicit || !then.from.action || !then.to.action ||
      marker?.kind !== AdviceRelation.Then || marker.implicit ||
      !equalStructuredValues(marker.sourceRange, then.sourceRange) || tail.sourceRange.start !== marker.sourceRange.start ||
      tail.sourceRange.end !== peer[0].span.end) return false;
  const owner = selectedActionOrigin(actions[0]);
  return selectedActionOrigin(own.from.action) === owner && selectedActionOrigin(then.from.action) === owner &&
    selectedActionOrigin(then.to.action) === selectedActionOrigin(actions[1]);
}

function measuredRecurrence(sign: HpsgSign): boolean {
  const { head, valence } = sign.synsem;
  return !!head.dose && !!head.schedule && !!valence.temporal?.independentCadence;
}

function isBetterSign(
  candidate: HpsgSign, best: HpsgSign | undefined, ownedSource: (sign: HpsgSign) => number,
  featureCount: FeatureCount, limit: number, preferWholeActionProgram = false
): boolean {
  if (!best) {
    return true;
  }
  const candidateOpenEvent = openSelection(candidate), bestOpenEvent = openSelection(best);
  if (Boolean(candidateOpenEvent) !== Boolean(bestOpenEvent)) return !candidateOpenEvent;
  const candidateOpenDose = hasOpenActionDose(candidate.synsem), bestOpenDose = hasOpenActionDose(best.synsem);
  if (candidateOpenDose !== bestOpenDose) return !candidateOpenDose;
  const candidateScopes = candidate.synsem.nonlocal?.scopeRequirements?.length ?? 0;
  const bestScopes = best.synsem.nonlocal?.scopeRequirements?.length ?? 0;
  if (candidateScopes !== bestScopes) return candidateScopes < bestScopes;
  // Of two disjoint fragments, one with an authored dose and cadence is the
  // medication; a tail that only consumes more tokens cannot displace it.
  if (candidate.span.end <= best.span.start || best.span.end <= candidate.span.start) {
    if (consumedCount(candidate) < limit && consumedCount(best) < limit) {
      if (displacesBareTail(candidate, best)) return true;
      if (displacesBareTail(best, candidate)) return false;
    }
  }
  const candidateCount = consumedCount(candidate), bestCount = consumedCount(best);
  if (candidateCount !== bestCount) return candidateCount > bestCount;
  const candidateSpan = tokenSpanLength(candidate);
  const bestSpan = tokenSpanLength(best);
  if (candidateSpan !== bestSpan) {
    return candidateSpan > bestSpan;
  }
  // For equal partial coverage, rank an authored Dose with its own
  // recurrence above fragments before comparing source character counts.
  // Two measured readings compete normally, even when another qualifier
  // remains uncoded. Full roots keep their existing rank and pruning bounds.
  if (candidateCount < limit && (!candidate.synsem.head.dose || !best.synsem.head.dose)) {
    const measured = measuredRecurrence(candidate), prior = measuredRecurrence(best);
    if (measured !== prior) return measured;
  }
  if (ownsActivitySite(candidate.synsem, best.synsem)) return true;
  if (ownsActivitySite(best.synsem, candidate.synsem)) return false;
  if (ownsFrontedCalendar(candidate.synsem, best.synsem)) return true;
  if (ownsFrontedCalendar(best.synsem, candidate.synsem)) return false;
  if (selectsPreparationActivity(candidate, best.synsem)) return true;
  if (selectsPreparationActivity(best, candidate.synsem)) return false;
  if (retainsMeasuredPreparation(candidate, best)) return true;
  if (retainsMeasuredPreparation(best, candidate)) return false;
  const candidateClosesEvent = completesCompetingActivity(candidate, best);
  const bestClosesEvent = completesCompetingActivity(best, candidate);
  if (candidateClosesEvent !== bestClosesEvent) return candidateClosesEvent;
  // Equal-span constructions that retain typed clinical ownership are more
  // specific than decompositions that cover the same tokens generically.
  const candidateOwnedSource = ownedSource(candidate);
  const bestOwnedSource = ownedSource(best);
  if (candidateOwnedSource !== bestOwnedSource) {
    return candidateOwnedSource > bestOwnedSource;
  }
  if (preferWholeActionProgram) {
    if (preservesWholeActionProgram(candidate, best)) return true;
    if (preservesWholeActionProgram(best, candidate)) return false;
  }
  // A selected Event belongs to its own member after coordination. A
  // wider registered complement must retain the same local cadence.
  const members = candidate.synsem.cont.utterance?.members, prior = best.synsem.cont.utterance?.members;
  if (members && prior && members.length === prior.length) {
    let preference: boolean | undefined;
    for (let i = 0; i < members.length; i++) {
      const a = members[i], b = prior[i];
      if (a === b) continue;
      if (a.phase !== b.phase || a.sourceRange.start !== b.sourceRange.start || a.sourceRange.end !== b.sourceRange.end) {
        preference = undefined;
        break;
      }
      if (a.synsem === b.synsem || !a.synsem.cont.eventSelections || !b.synsem.cont.eventSelections) continue;
      const wider = ownsDeclaredAccompaniment(a.synsem, b.synsem);
      if (!wider && !ownsDeclaredAccompaniment(b.synsem, a.synsem)) continue;
      if (preference !== undefined && preference !== wider) {
        preference = undefined;
        break;
      }
      preference = wider;
    }
    if (preference !== undefined) return preference;
  }
  // Nominal/event specificity distinguishes competing event readings. An
  // unrelated complete clinical daughter, such as a relative interval, has no
  // event nominal and must not be ranked as an incomplete event interpretation.
  if (candidate.synsem.cont.eventSelections?.length && best.synsem.cont.eventSelections?.length) {
    const widestEvent = (sign: HpsgSign) => (sign.synsem.cont.eventSelections ?? []).reduce((length, event) =>
      Math.max(length, event.source.end - event.source.start), 0);
    const candidateWidestEvent = widestEvent(candidate), bestWidestEvent = widestEvent(best);
    if (candidateWidestEvent !== bestWidestEvent) {
      const wider = candidateWidestEvent > bestWidestEvent;
      const parts = wider ? best.synsem.cont.eventSelections : candidate.synsem.cont.eventSelections;
      const broad = wider ? candidate.synsem.cont.eventSelections : best.synsem.cont.eventSelections;
      return closesObjectAndCadence(parts, broad) ? !wider : wider;
    }
    const candidateExtent = guardedEventExtent(candidate), bestExtent = guardedEventExtent(best);
    if (candidateExtent !== bestExtent) return candidateExtent > bestExtent;
    const eventSpecificity = (sign: HpsgSign) => (sign.synsem.cont.eventSelections ?? []).reduce((total, event) =>
      total + event.daughters.reduce((value, daughter) => value + daughter.nominal.specificity, 0), 0);
    const candidateEventSpecificity = eventSpecificity(candidate), bestEventSpecificity = eventSpecificity(best);
    if (candidateEventSpecificity !== bestEventSpecificity) return candidateEventSpecificity > bestEventSpecificity;
  }
  // The selected registered compound head is more specific than a
  // decomposition into its internal lexical words. The source producer binds
  // this extent once. Specificity compares overlapping readings of that head;
  // an unrelated later multiword procedure cannot displace an administration.
  const candidateHead = candidate.synsem.head.method;
  const bestHead = best.synsem.head.method;
  const candidateHeadLength = candidateHead?.lexicalHeadLength ?? 0;
  const bestHeadLength = bestHead?.lexicalHeadLength ?? 0;
  const competingHeadReadings = candidateHead?.sourceRange && bestHead?.sourceRange &&
    candidateHead.sourceRange.start < bestHead.sourceRange.end &&
    bestHead.sourceRange.start < candidateHead.sourceRange.end;
  if (competingHeadReadings && candidateHeadLength !== bestHeadLength)
    return candidateHeadLength > bestHeadLength;
  if (retainsMeasuredTime(candidate.synsem, best.synsem)) return true;
  if (retainsMeasuredTime(best.synsem, candidate.synsem)) return false;
  if (closesCalendarTarget(candidate.synsem, best.synsem)) return true;
  if (closesCalendarTarget(best.synsem, candidate.synsem)) return false;
  if (retainsMeasuredProcedureSequence(candidate, best)) return true;
  if (retainsMeasuredProcedureSequence(best, candidate)) return false;

  const candidateFeatures = featureCount(candidate);
  const bestFeatures = featureCount(best);
  if (candidateFeatures !== bestFeatures) {
    return candidateFeatures > bestFeatures;
  }
  // Among equally complete and informative analyses, the explicitly selected
  // action/argument dose is more specific than an unbound numeric fragment.
  const candidateBoundDose = Boolean(candidate.synsem.head.dose?.actionBinding);
  const bestBoundDose = Boolean(best.synsem.head.dose?.actionBinding);
  if (candidateBoundDose !== bestBoundDose) return candidateBoundDose;
  if (candidate.synsem.head.method?.sourceRanges || best.synsem.head.method?.sourceRanges) {
    const closes = groundsCoordinatedDaughters(candidate, best);
    const otherCloses = groundsCoordinatedDaughters(best, candidate);
    if (closes !== otherCloses) return closes;
  }
  if (candidate.score !== best.score) {
    return candidate.score > best.score;
  }
  if (evidenceLength(candidate) !== evidenceLength(best)) return evidenceLength(candidate) < evidenceLength(best);
  return completesRecipientTime(candidate.synsem, best.synsem);
}

function typeMatches(actual: HpsgType, expected: HpsgType | undefined): boolean {
  return expected === undefined || HPSG_TYPE_SYSTEM.isSubtype(actual, expected);
}

export function canCombine(rule: Pick<HpsgPhraseRule<HpsgChartContext>, "left" | "right">,
  left: Pick<HpsgSign, "type">, right: Pick<HpsgSign, "type">): boolean {
  return typeMatches(left.type, rule.left) && typeMatches(right.type, rule.right);
}

function isBetterDerivation(
  type: HpsgType, synsem: HpsgSynsem, consumedTokenCount: number,
  score: number, evidenceCount: number, existing: HpsgSign | NativeUnificationSource
): boolean {
  const meaning = nativeSourceMeaning(existing);
  const candidateOpenDose = hasOpenActionDose(synsem);
  // Both retained Action and sparse Procedure publishers have no Dose or
  // nonlocal scope. Semantic-bearing sources use their actual record above.
  const existingOpenDose = "valence" in meaning && hasOpenActionDose(meaning);
  if (candidateOpenDose !== existingOpenDose) return !candidateOpenDose;
  const candidateScopes = synsem.nonlocal?.scopeRequirements?.length ?? 0;
  const existingScopes = "valence" in meaning ? meaning.nonlocal?.scopeRequirements?.length ?? 0 : 0;
  if (candidateScopes !== existingScopes) return candidateScopes < existingScopes;
  const existingCount = "synsem" in existing ? consumedCount(existing) : existing.coverage.length;
  if (consumedTokenCount !== existingCount) {
    return consumedTokenCount > existingCount;
  }
  if (score !== existing.score) {
    return score > existing.score;
  }
  const existingEvidence = "synsem" in existing ? evidenceLength(existing) : existing.history.proof.length;
  if (evidenceCount !== existingEvidence) {
    return evidenceCount < existingEvidence;
  }
  const candidateSpecific = type !== "clause-sign" && type !== "phrase-sign";
  const existingSpecific = existing.type !== "clause-sign" && existing.type !== "phrase-sign";
  return candidateSpecific && !existingSpecific;
}

function compareDerivationRank(
  type: HpsgType, openDose: boolean, scopes: number, consumed: number, score: number, evidence: number,
  existingType: HpsgType, existingOpenDose: boolean, existingScopes: number,
  existingConsumed: number, existingScore: number, existingEvidence: number
): number {
  if (openDose !== existingOpenDose) return openDose ? -1 : 1;
  if (scopes !== existingScopes) return scopes < existingScopes ? 1 : -1;
  if (consumed !== existingConsumed) return consumed > existingConsumed ? 1 : -1;
  if (score !== existingScore) return score > existingScore ? 1 : -1;
  if (evidence !== existingEvidence) return evidence < existingEvidence ? 1 : -1;
  const specific = type !== "clause-sign" && type !== "phrase-sign";
  const existingSpecific = existingType !== "clause-sign" && existingType !== "phrase-sign";
  return specific === existingSpecific ? 0 : specific ? 1 : -1;
}

/** One original comparison order for dense Signs and their certified native
 * source representation. No representative Synsem or evidence array is built. */
export const compareDerivation = Object.assign((
  type: HpsgType, synsem: HpsgSynsem, consumed: number,
  score: number, evidence: number, existing: HpsgSign
): number => compareDerivationRank(type, hasOpenActionDose(synsem), synsem.nonlocal?.scopeRequirements?.length ?? 0,
  consumed, score, evidence, existing.type, hasOpenActionDose(existing.synsem),
  existing.synsem.nonlocal?.scopeRequirements?.length ?? 0, consumedCount(existing),
  existing.score, evidenceLength(existing)), {
  native(type: HpsgType, meaning: HpsgSynsem | NativeUnificationSource, consumed: number,
    score: number, evidence: number, existing: HpsgSign | NativeUnificationSource): number {
    const source = "producing" in meaning, prior = "producing" in existing;
    const current = source
      ? meaning.nativeSign?.synsem ?? ("semantic" in meaning ? meaning.semantic : undefined) : meaning;
    const previous = prior
      ? existing.nativeSign?.synsem ?? ("semantic" in existing ? existing.semantic : undefined) : existing.synsem;
    // Real leaf/scalar records use the original rank observations. The
    // retained closed Action constructors have no Dose or nonlocal scope.
    return compareDerivationRank(type, current ? hasOpenActionDose(current) : false,
      current?.nonlocal?.scopeRequirements?.length ?? 0, consumed, score, evidence,
      existing.type, previous ? hasOpenActionDose(previous) : false,
      previous?.nonlocal?.scopeRequirements?.length ?? 0,
      prior ? existing.coverage.length : consumedCount(existing), existing.score,
      prior ? existing.history.proof.length : evidenceLength(existing));
  }
});

interface ChartEntry {
  /** Replaced entries remain lightweight index tombstones, without retaining a feature DAG. */
  sign?: HpsgSign;
  slot: number;
  agendaIndex: number;
  withdrawnAt?: number;
  leftVisitedUntil: number;
  rightVisitedUntil: number;
}

// Both ends of an adjacency use the same publication order. The first
// consumer of a rule boundary publishes its prefix, including supports
// whose own agenda turn has not yet arrived. Later reads append only.
class DaughterPublication {
  private readonly posted = new WeakMap<ChartEntry[], number>();
  private readonly states = new WeakMap<ChartEntry, DaughterFactor<ChartEntry>>();
  private readonly signs = new WeakMap<HpsgSign, ChartEntry>();
  private readonly visits = new WeakMap<DaughterFactor<ChartEntry>, {
    until: number; previous?: number
  }>();
  constructor(private readonly index: DaughterRelationIndex<ChartEntry>, private readonly left: boolean) {}

  publish(entries: ChartEntry[], eligible?: (sign: HpsgSign) => boolean): void {
    let i = this.posted.get(entries) ?? 0;
    if (i === entries.length) return;
    for (; i < entries.length; i++) {
      const entry = entries[i];
      if (entry.sign && entry.slot >= 0 && !this.states.has(entry) &&
          (!eligible || eligible(entry.sign))) this.retain(entry);
    }
    this.posted.set(entries, i);
  }

  private retain(entry: ChartEntry): DaughterFactor<ChartEntry> {
    const state = this.index.factor(entry, this.left);
    this.states.set(entry, state);
    this.signs.set(entry.sign!, entry);
    return state;
  }

  // No second visit for a different proof of the same state. If every
  // witness at the previous visit was withdrawn, a new publication owns
  // its own visit and cannot be used to discharge that earlier request.
  visit(entry: ChartEntry, until: number): boolean {
    if (!entry.sign || entry.slot < 0) return false;
    const state = this.states.get(entry) ?? this.retain(entry);
    const prior = this.visits.get(state);
    if (state.current() !== entry || prior && entry.agendaIndex < prior.until) return false;
    this.visits.set(state, { until, previous: prior?.until });
    return true;
  }

  // Another construction can withdraw a selected proof within a turn,
  // before or after this specific rule met the arriving partner.
  private served?: WeakMap<DaughterFactor<ChartEntry>, number>;
  private examined?: WeakMap<DaughterFactor<ChartEntry>, number>;
  servedThrough(entry: ChartEntry, until: number): void {
    (this.served ??= new WeakMap()).set(this.states.get(entry)!, until);
  }

  // Selection consumes only partners whose agenda turns have happened.
  // Each retired witness covers that prefix until its last live turn.
  // A queued replacement must still meet arrivals in the intervening gap.
  visitSelected(entry: ChartEntry): boolean {
    if (!this.visit(entry, entry.agendaIndex + 1)) return false;
    const state = this.states.get(entry)!;
    const visit = this.visits.get(state)!;
    const supports = state.witnesses;
    let since = this.served?.get(state) ?? 0;
    // A queued owner can already support the subscription. Its own
    // turn still determines whether it ever served a partner.
    let at = this.examined?.get(state) ?? 0;
    while (supports[at] !== entry) {
      const earlier = supports[at++];
      if (earlier.withdrawnAt !== undefined && earlier.withdrawnAt >= earlier.agendaIndex)
        since = Math.max(since, earlier.withdrawnAt);
    }
    if (at) (this.examined ??= new WeakMap()).set(state, at);
    visit.previous = since;
    return true;
  }

  // A proof that arrived too late for the outstanding prefix may have
  // already taken its own turn behind a live representative.
  waiting(entry: ChartEntry): DaughterFactor<ChartEntry> | undefined {
    const state = this.states.get(entry);
    const prior = state && this.visits.get(state);
    return prior && entry.agendaIndex >= prior.until ? state : undefined;
  }

  state(entry: ChartEntry) {
    return this.states.get(entry)!;
  }

  frontier(entry: ChartEntry) {
    return this.visits.get(this.state(entry))!;
  }

  // Agenda ordinals increase on every append, including replacements.
  // One exclusive frontier freezes every factor in a range without
  // storing a witness count for each partner of each owner.
  live(entry: ChartEntry, until: number): ChartEntry | undefined {
    const value = entry.sign && entry.slot >= 0 ? entry : this.states.get(entry)?.current();
    return value && value.agendaIndex < until ? value : undefined;
  }

  // An argument may disappear in the gap before a queued owner
  // activates. Retain only admitted bindings that never met. Either
  // daughter can discharge that obligation with its live witness.
  private missed?: WeakMap<DaughterFactor<ChartEntry>, Set<DaughterFactor<ChartEntry>>>;
  contact(argument: ChartEntry, heads: DaughterPublication, owner: ChartEntry, met: boolean): void {
    if (met && !this.missed) return;
    const key = this.states.get(argument)!, head = heads.states.get(owner)!;
    if (met) {
      this.missed!.get(key)?.delete(head);
    } else if (head.current()) {
      const pending = this.missed ??= new WeakMap();
      let row = pending.get(key);
      if (!row) pending.set(key, row = new Set());
      row.add(head);
    }
  }

  outstanding(argument: ChartEntry) {
    return this.missed?.get(this.states.get(argument)!);
  }

  private readonly releases = new WeakMap<ChartEntry[], {
    generation: number; size: number; live: ChartEntry[]; origins?: VisitOrigins;
  }>();

  // All held windows on one posting share this ordered view. Substituting
  // a later witness can move its port past another port. Project back to
  // the original publication horizon only after restoring that order.
  release(entries: ChartEntry[], limit: number, until: number, generation: number, prior?: VisitOrigins):
    { entries: ChartEntry[]; limit: number; origins?: VisitOrigins } {
    if (!generation) return { entries, limit };
    // A demand prefix may end before the publication frontier. It can
    // share the longer view only if all omitted rows were published later.
    const size = limit < entries.length && entries[limit].agendaIndex < until ? limit : entries.length;
    let row = this.releases.get(entries);
    if (!row || row.generation !== generation || row.size !== size) {
      const live: ChartEntry[] = [];
      let origins: VisitOrigins | undefined;
      for (let i = 0; i < size; i++) {
        const entry = entries[i], value = this.live(entry, Infinity);
        if (!value) continue;
        if (value !== entry) (origins ??= new WeakMap()).set(value, prior?.get(entry) ?? entry);
        else if (prior?.has(entry)) (origins ??= new WeakMap()).set(entry, prior.get(entry)!);
        live.push(value);
      }
      if (origins) live.sort((a, b) => a.agendaIndex - b.agendaIndex);
      this.releases.set(entries, row = { generation, size, live, origins });
    }
    const live = row.live;
    let lo = 0, hi = live.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (live[mid].agendaIndex < until) lo = mid + 1;
      else hi = mid;
    }
    return { entries: live, limit: lo, origins: row.origins };
  }

  nominated(sign: HpsgSign, until: number): HpsgSign | undefined {
    const entry = this.signs.get(sign);
    return entry ? this.live(entry, until)?.sign : sign;
  }
}

// A selected interval indexes the owner's subscription. Its observable
// port stays fixed while its current proof can move in the live agenda.
// Only actual matching subscriptions need to expose their FIFO positions.
class SelectedHead<Request extends { interval?: number; order: number; membership?: { requested: number } }, TContext> {
  readonly requests: Request[] = [];
  readonly requested: number;
  private slots?: Map<number, Request>;
  private arrivals?: Set<Request>;
  registered = false;
  constructor(public current: ChartEntry, readonly item: DaughterRetrieval<TContext>) {
    this.requested = current.agendaIndex;
  }

  // A queued proof cannot consume a partner yet. Keep only the
  // requested intervals that received a partner during that gap.
  defer(interval: number): void {
    if (!this.slots) {
      this.slots = new Map();
      for (const request of this.requests)
        if (request.interval !== undefined) this.slots.set(request.interval, request);
    }
    const request = this.slots.get(interval);
    if (request) (this.arrivals ??= new Set()).add(request);
  }

  // A renewed membership already participates in a new argument's
  // ordinary prefix. It must not also consume an interrupted ticket.
  issued(interval: number): number {
    return this.slots?.get(interval)?.membership?.requested ?? this.requested;
  }

  resume(): Request[] {
    const pending = this.arrivals;
    this.arrivals = undefined;
    return pending ? Array.from(pending).sort((a, b) => a.order - b.order) : [];
  }

  dormant = false;
  get settled() { return this.registered && !this.arrivals; }
  get agendaIndex() { return this.current.agendaIndex; }
}

// A withdrawn lexical neighbor can still determine when a left owner
// was first nominated. This record has no chart slot or live support.
interface EarlierNomination {
  readonly sign: HpsgSign;
  readonly position: number;
  readonly withdrawn: number;
  live: boolean;
}

interface DaughterRetrieval<TContext> {
  precedence?: () => DaughterRelationIndex<EarlierNomination>;
  lhs?: DaughterPublication;
  rhs?: DaughterPublication;
  readonly rule: HpsgPhraseRule<TContext>;
  advanced?: (left: HpsgSign, right: HpsgSign) => boolean;
  ordinal: number;
  alternatives?: ReturnType<typeof daughterAlternatives>;
  readonly leftValue?: HpsgDaughterValueKey;
  readonly rightValue?: HpsgDaughterValueKey;
  left?: (sign: HpsgSign) => boolean;
  right?: (sign: HpsgSign) => boolean;
  byStart: (ChartEntry[] | undefined)[];
  byEnd: (ChartEntry[] | undefined)[];
}

/** Compile only declared types. At runtime visit actual ancestors and the
 * wildcard posting, never the inventory of unrelated declared types.
 * Preserve declaration order when several ancestors contribute. */
class DaughterTypePostings<TContext> {
  private readonly buckets = new Map<string | undefined, DaughterRetrieval<TContext>[]>();
  private readonly cache = new Map<HpsgType, readonly DaughterRetrieval<TContext>[]>();
  private revision = HPSG_TYPE_SYSTEM.revision;

  constructor(retrievals: readonly DaughterRetrieval<TContext>[], private readonly side: "left" | "right" | "either") {
    for (let i = 0; i < retrievals.length; i++) this.register(retrievals[i]);
  }

  register(item: DaughterRetrieval<TContext>): void {
    const first = this.side === "right" ? item.rule.right : item.rule.left;
    this.add(first, item);
    if (this.side === "either" && item.rule.right !== first && first !== undefined)
      this.add(item.rule.right, item);
    if (this.cache.size) this.cache.clear();
  }

  private add(type: string | undefined, retrieval: DaughterRetrieval<TContext>): void {
    const bucket = this.buckets.get(type);
    if (bucket) bucket.push(retrieval);
    else this.buckets.set(type, [retrieval]);
  }

  matching(actual: HpsgType): readonly DaughterRetrieval<TContext>[] {
    if (this.revision !== HPSG_TYPE_SYSTEM.revision) {
      this.revision = HPSG_TYPE_SYSTEM.revision;
      this.cache.clear();
    }
    const cached = this.cache.get(actual);
    if (cached) return cached;
    const rows: DaughterRetrieval<TContext>[] = [];
    const seen = new Set<DaughterRetrieval<TContext>>();
    const add = (key: string | undefined) => {
      const bucket = this.buckets.get(key);
      if (bucket) for (const row of bucket) if (!seen.has(row)) {
        seen.add(row);
        rows.push(row);
      }
    };
    add(undefined);
    add(actual);
    for (const parent of HPSG_TYPE_SYSTEM.ancestorsOf(actual)) if (parent !== actual) add(parent);
    rows.sort((a, b) => a.ordinal - b.ordinal);
    this.cache.set(actual, rows);
    return rows;
  }
}

type MeaningIndex = Map<number, ChartEntry[]>;
type ChartIndex = Map<number, ChartEntry[] | MeaningIndex>;
type ChartCell = ChartEntry[] | ChartIndex;
const INDEX_WIDTH = 8;

interface ChartAdmission {
  phraseSpan: number;
  key: string;
  flat: boolean;
  indexed?: ChartIndex;
  refined?: MeaningIndex;
  hash: number;
  bucket?: ChartEntry[];
  slot: number;
  replacement: number;
}

function closedSelection(sign: HpsgSign): boolean {
  return !openSelection(sign) && !hasOpenActionDose(sign.synsem) && !sign.synsem.nonlocal?.scopeRequirements?.length;
}

export function closedRoot(sign: HpsgSign, limit: number, start = 0): boolean {
  return sign.span.start === start && sign.span.end === limit && sign.consumedTokenIndices.length === limit - start &&
    closedSelection(sign);
}

function hasClosedRoot(entries: ChartEntry[] | undefined, limit: number): boolean {
  for (const entry of entries ?? []) {
    const sign = entry.sign;
    if (sign && closedRoot(sign, limit)) return true;
  }
  return false;
}

/** Split one bucket without changing the positions of its live entries. */
function groupMeanings(bucket: ChartEntry[], hashes: NativePacking, deep: boolean): MeaningIndex {
  const groups: MeaningIndex = new Map();
  for (const entry of bucket) {
    const sign = entry.sign!;
    const key = deep ? hashes.packingHash(sign.synsem) ^ hashes.signSource(sign)
      : hashes.typedHash(sign.type, sign, hashes.chartPartition(sign.synsem));
    addToIndex(groups, key, entry);
  }
  return groups;
}

function promoteBucketToHash(
  bucket: ChartEntry[],
  meaningHashes: NativePacking,
  phraseSpan: number,
  flatPhraseCells: (ChartCell | undefined)[] | undefined,
  phraseCellsMap: Map<number, ChartCell> | undefined,
  cells: Map<string, ChartCell>,
  key: string
): void {
  const byMeaning: ChartIndex = groupMeanings(bucket, meaningHashes, false);
  for (const [hash, section] of byMeaning) {
    if (Array.isArray(section) && section.length > 1) {
      byMeaning.set(hash, groupMeanings(section, meaningHashes, true));
    }
  }
  if (phraseSpan >= 0) {
    if (flatPhraseCells) flatPhraseCells[phraseSpan] = byMeaning;
    else phraseCellsMap!.set(phraseSpan, byMeaning);
  } else cells.set(key, byMeaning);
}

function populateUnparsedGaps(
  lexicalCoverage: Uint8Array,
  limit: number,
  nextAfterUnparsed: Map<number, number>,
  beforeUnparsed: Map<number, number>
): void {
  for (let index = 0; index < limit;) {
    if (lexicalCoverage[index]) { index++; continue; }
    const start = index;
    while (index < limit && !lexicalCoverage[index]) index++;
    if (start > 0 && index < limit) {
      nextAfterUnparsed.set(start, index);
      beforeUnparsed.set(index, start);
    }
  }
}

interface ChartObservation {
  current(): boolean;
  run<T>(compute: () => T, acceptance: HpsgMotherAcceptance): T;
  accepted(): boolean;
  onChange(changed: () => void): () => void;
  close(): void;
}
interface ChartObservations {
  entries(entries: ChartEntry[] | undefined): ChartEntry[] | undefined;
  row(index: (ChartEntry[] | undefined)[], position: number): ChartEntry[] | undefined;
  source(entries: readonly LiveDaughter[]): readonly LiveDaughter[];
  get(key: object): ChartObservation;
}

function applyChartLexicalClosure<TContext extends HpsgChartContext>(
  context: TContext, modifiers: ChartEntry[],
  lexicalClosure: HpsgLexicalClosure<TContext>,
  daughterRetrievals: DaughterRetrieval<TContext>[],
  agenda: ChartEntry[],
  byStart: (ChartEntry[] | undefined)[],
  byEnd: (ChartEntry[] | undefined)[],
  indexFor: (item: DaughterRetrieval<TContext>) => DaughterRelationIndex<ChartEntry>,
  offer: (item: DaughterRetrieval<TContext>, left: HpsgSign, right: HpsgSign) => number | undefined,
  current: (slot: number) => HpsgSign,
  observations: ChartObservations, acceptance: HpsgMotherAcceptance
): void {
  const rule = lexicalClosure.rule;
  const retrieval = daughterRetrievals.find(item => item.rule === rule);
  if (!retrieval) return;
  const index = indexFor(retrieval);
  const visited = new WeakMap<object, number | undefined>();
  function representatives(entries: readonly LiveDaughter[], left: boolean) {
    // This consumer reads chart postings, including role-filtered views
    // of the same entries. Keep separate witness domains for each row.
    return observations.entries(index.operands(observations.source(entries) as ChartEntry[], left))!;
  }
  const issue = (left: HpsgSign, right: HpsgSign) => {
    const key = index.deduction(left, right);
    const observed = observations.get(key);
    if (visited.has(key) && observed.current()) {
      const slot = visited.get(key);
      return slot === undefined ? undefined : current(slot);
    }
    const slot = observed.run(() => offer(retrieval, left, right), acceptance);
    // A deferred request retains its nomination. A successful request
    // names the live chart slot, which can improve before another reader.
    visited.set(key, slot);
    return slot === undefined ? undefined : current(slot);
  };
  lexicalClosure.apply(representatives(modifiers, true), agenda.length,
    pos => observations.row(byStart, pos), pos => observations.row(byEnd, pos),
    Object.assign(issue, { representatives }), context);
  // A different proof of a previously issued port pair has no new
  // lexical work. A distinct observed rank or obligation still does.
  retrieval.advanced = (left, right) => {
    const key = index.deduction(left, right);
    return visited.has(key) && observations.get(key).current();
  };
}

function addToIndex(index: Map<number, ChartEntry[]>, key: number, entry: ChartEntry): void {
  const bucket = index.get(key);
  if (bucket) bucket.push(entry);
  else index.set(key, [entry]);
}

function addToSpanIndex(index: (ChartEntry[] | undefined)[], pos: number, entry: ChartEntry): void {
  const bucket = index[pos];
  if (bucket) bucket.push(entry);
  else index[pos] = [entry];
}

// A replacement supplies the live operand and its current FIFO position.
// Ownership of a previously issued visit stays with the original pair.
type VisitOrigins = WeakMap<ChartEntry, ChartEntry>;
type DaughterVisit = { issued: number; origins?: VisitOrigins };

// A suspended pair can have been issued from either side. A renewal
// must cover both directions because the old window can only use
// witnesses within its original horizon. Every agenda index is later
// than this boundary. Immediate deliveries keep their actual turn.
const RENEWED_VISIT = -1;
function ownsDaughterVisit(visit: DaughterVisit, entry: ChartEntry, onLeft: boolean): boolean {
  const source = visit.origins?.get(entry) ?? entry;
  return source.agendaIndex > visit.issued ||
    (onLeft ? source.rightVisitedUntil : source.leftVisitedUntil) <= visit.issued;
}

type DaughterCursor<TContext> = DaughterVisit & {
  retrieval: DaughterRetrieval<TContext>; entries: ChartEntry[]; index: number; limit: number;
};

function mergeDaughterPostings<TContext extends HpsgChartContext>(
  cursors: DaughterCursor<TContext>[],
  current: ChartEntry,
  currentSign: HpsgSign,
  neighborsOnLeft: boolean,
  combineRule: (rule: HpsgPhraseRule<TContext>, left: HpsgSign, right: HpsgSign) => void
): void {
  const currentAgenda = current.agendaIndex;
  // The postings are already in agenda order. Merge only their live
  // frontiers, breaking ties by the existing rule declaration order.
  type Cursor = typeof cursors[number];
  function before(a: Cursor, b: Cursor) {
    const x = a.entries[a.index], y = b.entries[b.index];
    return x.agendaIndex < y.agendaIndex || x === y && a.retrieval.ordinal < b.retrieval.ordinal;
  }
  function sink(i: number) {
    const value = cursors[i];
    for (let child = 2 * i + 1; child < cursors.length; child = 2 * i + 1) {
      if (child + 1 < cursors.length && before(cursors[child + 1], cursors[child])) child++;
      if (!before(cursors[child], value)) break;
      cursors[i] = cursors[child];
      i = child;
    }
    cursors[i] = value;
  }
  for (let i = (cursors.length >> 1) - 1; i >= 0; i--) sink(i);
  let prior: ChartEntry | undefined, neighbor: HpsgSign | undefined;
  while (cursors.length) {
    const cursor = cursors[0], retrieval = cursor.retrieval;
    const entry = cursor.entries[cursor.index];
    // The first deduction at an agenda position may retire its source.
    // All rules for that same position still see the original operand.
    if (retrieval.rule.selectedDaughters) {
      // An exact request visits the already processed agenda only.
      // Retirement cancels later requests on that same owner.
      neighbor = entry.agendaIndex < currentAgenda && entry.slot >= 0 ? entry.sign : undefined;
      if (neighbor) (neighborsOnLeft ? retrieval.lhs : retrieval.rhs)!.servedThrough(entry, currentAgenda + 1);
      if (neighborsOnLeft) retrieval.rhs!.contact(current, retrieval.lhs!, entry, !!neighbor);
      else if (neighbor) retrieval.rhs!.contact(entry, retrieval.lhs!, current, true);
    } else if (prior !== entry) {
      prior = entry;
      neighbor = entry.slot >= 0 ? entry.sign : undefined;
    }
    if (++cursor.index === cursor.limit) {
      const last = cursors.pop()!;
      if (cursors.length) cursors[0] = last;
    }
    if (cursors.length > 1) sink(0);
    if (!neighbor || !retrieval.rule.selectedDaughters && !ownsDaughterVisit(cursor, entry, neighborsOnLeft)) continue;
    const left = neighborsOnLeft ? neighbor : currentSign;
    const right = neighborsOnLeft ? currentSign : neighbor;
    if (!retrieval.advanced?.(left, right))
      combineRule(retrieval.rule, left, right);
  }
}

function acceptedFragment(best: HpsgSign | undefined, limit: number, readings: HpsgSign[],
  prefer: (sign: HpsgSign, incumbent: HpsgSign | undefined) => boolean,
  accepts?: (sign: HpsgSign) => boolean): HpsgSign | undefined {
  if (!best || !accepts || closedRoot(best, limit) || accepts(best)) return best;
  best = undefined;
  for (const sign of readings) if (prefer(sign, best) && accepts(sign)) best = sign;
  return best;
}

function selectStagedBest<TContext extends HpsgChartContext>(
  context: TContext,
  grammar: HpsgGrammar<TContext>,
  stagedRules: ReadonlySet<HpsgPhraseRule<TContext>>,
  signs: HpsgSign[],
  limit: number,
  orders: WeakMap<HpsgSign, SignAgendaOrder>,
  ownedSource: (sign: HpsgSign) => number,
  featureCount: FeatureCount,
  projectRootRanks: boolean,
  prefer: (candidate: HpsgSign, incumbent: HpsgSign | undefined) => boolean,
  sections?: Pick<LocalChartDomains, "provisional" | "owns" | "admitsStaged" | "deferred">,
  relations?: ForestDaughterRelations<TContext>,
  selectNativeOnly = false, deductions?: ForestDeductions<TContext>,
  deferred: DeferredLeaves | undefined = sections?.deferred, requireComplete = false,
  signedScope?: LocalChartDomains["admitsStaged"],
  fragmentDomain?: () => (sign: HpsgSign) => boolean,
  nativeRoots?: readonly number[],
  retain?: (winner: HpsgSign | undefined, extend: (nativeOnly?: boolean) => boolean,
    through: () => number, replaceBlocked?: DeferredLeaves["replaceBlocked"]) => void,
  currentPair?: ConstraintPairAdmission<TContext>,
  receiver?: (forest: ReturnType<typeof constraintForest<TContext>>) => void,
  dependencyCut?: ForestSpanAdmission
): HpsgChartParseResult {
  let best: HpsgSign | undefined;
  let visited: HpsgSign[] = [];
  // On a closed query a complete sign beats every shorter rival before
  // any pair-dependent tie. A full-span open reading can still win a
  // same-span comparison. If one arrives, restore the entire prefix in
  // its original order before evaluating it.
  let complete = (requireComplete || nativeRoots) && projectRootRanks ? [] as HpsgSign[] : undefined;
  let displaced = false;
  const rank = (sign: HpsgSign) => {
    if (prefer(sign, best)) best = sign;
    else if (best && compareAgendaOrder(orders.get(sign)!.first, orders.get(best)!.first) < 0) {
      // Only an earlier rival can win a tie against the incumbent.
      if (!prefer(best, sign)) best = sign;
      displaced = true;
    }
  };
  const visit = (sign: HpsgSign) => {
    visited.push(sign);
    if (complete) {
      if (sign.consumedTokenIndices.length < limit) return;
      if (!closedRoot(sign, limit)) {
        // An open staged rival restores the native prefix in slot order.
        if (nativeRoots) visited = signs.concat(visited.slice(nativeRoots.length));
        complete = undefined;
        best = undefined;
        for (const offered of visited) rank(offered);
        return;
      }
      complete.push(sign);
    }
    rank(sign);
  };
  if (nativeRoots) {
    for (const slot of nativeRoots) visit(signs[slot]);
  } else for (const sign of signs) visit(sign);
  const projection = sections?.provisional;
  let rankProducer: HpsgPhraseRule<TContext> | undefined;
  if (projection?.fixedRankProducer) for (const rule of stagedRules) {
    if (rule.id === projection.fixedRankProducer) { rankProducer = rule; break; }
  }
  const receiptOwner = rankProducer && projection!.rankReceiptOwner;
  if (rankProducer && !receiptOwner)
    throw new TypeError("Missing original native rank-receipt owner");
  const currentReceipt = receiptOwner?.provisional;
  if (rankProducer && currentReceipt !== undefined && currentReceipt !== projection)
    throw new TypeError("Missing original native rank-receipt replacement delta");
  const receipts = rankProducer && currentReceipt === projection ? projection!.signs : undefined;
  let envelope: ForestRankEnvelope<TContext> | undefined;
  if (receipts) {
    const basis = projection?.rankBasis;
    let rankData = projection!.compiledRank;
    if (!rankData) {
      const ranges: Array<{ start: number; end: number }> = [];
      let features = 0;
      if (basis) {
        for (const root of basis) {
          features = Math.max(features, featureCount(root));
          for (const range of ownedClinicalSourceRanges(root)) ranges.push(range);
        }
      } else for (const sign of receipts) {
        features += featureCount(sign);
        for (const range of ownedClinicalSourceRanges(sign)) ranges.push(range);
      }
      const starts = new Int32Array(limit + 1), ends = new Int32Array(limit + 1);
      for (let i = 0; i < receipts.length; i++) {
        const span = receipts[i].span;
        starts[span.start] = i + 1;
        if (i) starts[receipts[i - 1].span.end] = i + 1;
        ends[span.end] = i + 1;
      }
      ends[limit] = receipts.length;
      if (basis && projection?.scopeEnd !== undefined) ends[projection.scopeEnd] = receipts.length;
      const bodyEnd = receipts[receipts.length - 1].span.end;
      const bodyBasis = projection?.independentBodyRankBasis, body = bodyBasis?.[0];
      const bodyFeatures = body && featureCount(body), bodySource = body && ownedSource(body);
      const bodyRank = body && bodyBasis!.every(other => closedRoot(other, bodyEnd) &&
        featureCount(other) === bodyFeatures && ownedSource(other) === bodySource &&
        other.score === body.score && evidenceLength(other) === evidenceLength(body))
        ? { features: bodyFeatures!, ownedSource: bodySource!, score: body.score, evidence: evidenceLength(body) }
        : undefined;
      rankData = projection!.compiledRank = {
        limit, features, ownedSource: sourceLength(ranges, context.tokens), starts, ends,
        bodyEnd, body: bodyRank, fold: basis?.[0]?.synsem.cont.utterance
      };
    }
    if (rankData.limit !== limit)
      throw new TypeError("Original rank receipt belongs to a different source extent");
    const { features, starts, ends, bodyEnd, body: bodyRank } = rankData;
    const certifyBody = bodyRank
      ? (sign: HpsgSign) => closedRoot(sign, bodyEnd) && featureCount(sign) === bodyRank.features &&
          ownedSource(sign) === bodyRank.ownedSource && sign.score === bodyRank.score &&
          evidenceLength(sign) === bodyRank.evidence
      : undefined;
    const chooseObserved = certifyBody && ((sign: HpsgSign, previous: HpsgSign | undefined, body: HpsgSign,
      observe?: HpsgMotherAcceptance["observeLive"]): boolean => {
      if (!closedRoot(sign, limit) || sections?.owns(sign, observe) === false) return false;
      const before = body.synsem.cont.utterance, after = sign.synsem.cont.utterance;
      if (!before || !after || before.members.length !== after.members.length) return false;
      for (let i = 0; i < before.members.length; i++) {
        const a = before.members[i], b = after.members[i];
        if (a.sourceRange.start !== b.sourceRange.start || a.phase !== b.phase ||
            !equalStructuredValues(a.choice, b.choice)) return false;
      }
      return prefer(sign, previous);
    });
    // This native basis is a witnessed source-order fold of closed
    // daughters. It certifies the selected grouping, not the derivation
    // aliases, which need not match historical agenda order.
    const fold = rankData.fold;
    const certifyEffects = fold && ((sign: HpsgSign, observe?: HpsgMotherAcceptance["observeLive"]): boolean => {
      const selected = sign.synsem.cont.utterance;
      if (!selected || selected.members.length !== fold.members.length ||
          !equalStructuredValues(selected.links, fold.links) || sections?.owns(sign, observe) === false) return false;
      for (let i = 0; i < fold.members.length; i++) {
        const a = selected.members[i], b = fold.members[i];
        if (a.sourceRange.start !== b.sourceRange.start || a.phase !== b.phase ||
            !equalStructuredValues(a.choice, b.choice)) return false;
      }
      return true;
    });
    const scope = basis && projection?.scopeEnd !== undefined
      ? { bodyStart: projection.scopeBodyStart, bodyEnd, complete: projection.scopeEnd,
          witnesses: projection.scopeWitnesses, witnessedRoots: basis, completeScope: projection.completeScope,
          certifyEffects, certifyBody, chooseObserved } : undefined;
    envelope = { rule: rankProducer!, receipt: { original: projection!, source: receiptOwner! },
      features, ownedSource: rankData.ownedSource, scope, localRankHeads: projection?.localRankHeads, memberCount(start, end) {
      const first = starts[start], last = ends[end];
      return first && last >= first ? last - first + 1 : undefined;
    } };
  }
  const originalGate = sections?.admitsStaged ?? signedScope;
  const currentAdmits = !dependencyCut ? originalGate : originalGate
    ? Object.assign((start: number, end: number, observe?: HpsgMotherAcceptance["observeLive"]) =>
      dependencyCut(start, end, observe) && originalGate(start, end, observe), { sealed: dependencyCut.sealed })
    : dependencyCut;
  currentPair?.bindSpan?.(currentAdmits);
  let forest = deductions?.graph;
  if (forest) {
    if (!forest.reopen(context, grammar, stagedRules, signs, limit, compareDerivation, orders,
        projectRootRanks, currentAdmits, deferred, relations, envelope, currentPair))
      throw new TypeError("Original forest binding changed without its native source delta");
  } else {
    forest = constraintForest(context, grammar, stagedRules, signs, limit, compareDerivation, orders, projectRootRanks,
      currentAdmits, deferred, relations, envelope, deductions, currentPair);
    if (deductions) deductions.graph = forest;
  }
  if (receiver) {
    receiver(forest);
    return { signs };
  }
  let sourceUpper: number | undefined;
  const dominatesFrom = (best: HpsgSign | undefined, upper: HpsgUnpackBound) => {
    if (!best || !closedRoot(best, limit) || !best.synsem.cont.utterance ||
        best.synsem.cont.eventSelections?.length) return false;
    const bestOwned = ownedSource(best);
    if (envelope && upper.rule === envelope.rule &&
        (bestOwned > envelope.ownedSource || featureCount(best) > envelope.features)) return false;
    if (upper.ownedSource !== undefined) {
      if (bestOwned > upper.ownedSource) return true;
      if (bestOwned < upper.ownedSource) return false;
    } else {
      if (sourceUpper === undefined) {
        // A later native condition can own the hull of several selected daughters.
        // Unknown primitive ownership is bounded by the actual context tokens,
        // independently of which ranges are already owned before construction.
        const first = context.tokens[0], last = context.tokens[limit - 1];
        sourceUpper = first && last ? sourceLength([
          { start: first.sourceStart, end: last.sourceEnd }
        ], context.tokens) : 0;
      }
      if (bestOwned !== sourceUpper) return false;
    }
    if (best.synsem.head.method || best.synsem.head.dose) return false;
    const features = featureCount(best);
    if (features > upper.maximumFeatures) return false;
    if (features !== upper.features) return features > upper.features;
    if (best.score !== upper.score) return best.score > upper.score;
    if (evidenceLength(best) !== upper.evidence) return evidenceLength(best) < upper.evidence;
    if (partialRecipientTime(best.synsem)) return false;
    return compareAgendaOrder(orders.get(best)!.first, upper.first) <= 0;
  };
  forest.selectComplete(visit, upper => dominatesFrom(best, upper), unseenOwnedSource => {
    if (unseenOwnedSource === undefined) return false;
    // In the general family, the original-order fold must depend only on
    // retained signs that beat every unseen domain. The earlier Activity
    // exception cannot defeat a higher sign with no selected Events.
    let higher = false;
    for (const sign of visited) if (closedRoot(sign, limit) && ownedSource(sign) > unseenOwnedSource) {
      higher = true;
      if (sign.synsem.cont.eventSelections?.length) return false;
      // Packing may move an equal SYNSEM to an earlier semantic slot. Only
      // ranges present in that SYNSEM prove the equal derivation also exceeds
      // the unseen bound; private intrinsic Action heads cannot supply this proof.
      if (!(sourceLength(ownedClinicalSourceRanges(sign, false), sign.tokens) > unseenOwnedSource)) return false;
    }
    return higher;
  }, selectNativeOnly ? dominatesFrom : undefined);

  // selectComplete can stop early only with a witness for a closed root.
  // When this checkpoint consumes only complete roots, a negative result
  // is final for this inventory. Fragment competition waits for its caller.
  if (requireComplete && !visited.some(sign => closedRoot(sign, limit))) {
    if (retain && complete && forest.extendClosed) retain(undefined, forest.extendClosed, () => forest.closedThrough, forest.replaceBlocked);
    return { signs };
  }
  // Packing can change a semantic slot's first ordinal while a later
  // domain is demanded. Restore that order before deciding on fragments.
  function fold(readings: HpsgSign[]) {
    readings.sort((a, b) => compareAgendaOrder(orders.get(a)!.first, orders.get(b)!.first));
    best = undefined;
    for (const sign of readings) if (prefer(sign, best)) best = sign;
  }
  // A monotone offer sequence already performed this fold. Packing
  // can move an ordinal during selection, so verify the final order too.
  const offered = complete ?? visited;
  if (!projectRootRanks || displaced || offered.some((sign, i) => i > 0 &&
    compareAgendaOrder(orders.get(offered[i - 1])!.first, orders.get(sign)!.first) > 0)) fold(offered);
  if (!best || !closedRoot(best, limit)) {
    const accepts = fragmentDomain?.();
    let width = 0, open = 0, slot = -1;
    let witness: HpsgSign | undefined, source: HpsgSign[] | undefined;
    // A closed, accepted reading dominates every strictly shorter
    // fragment. A same-span ownership comparison can still favour an
    // open sign, so demand the entire tied width before certifying it.
    function consider(slots: HpsgSign[], index: number) {
      const sign = slots[index], count = sign.consumedTokenIndices.length;
      if (count < width) return;
      if (!closedSelection(sign)) {
        open = Math.max(open, count);
        return;
      }
      if (accepts && !accepts(sign)) return;
      width = count;
      source = slots;
      slot = index;
      witness = sign;
    }
    for (let i = 0; i < signs.length; i++) consider(signs, i);
    forest.selectFragments(upper => projectRootRanks && width > upper && width > open &&
      !!source && source[slot] === witness, consider);
    const live = signs.concat(forest.output);
    fold(live);
    best = acceptedFragment(best, limit, live, prefer, accepts);
    if (selectNativeOnly) return { signs: live, best };
  }
  if (retain && complete && best && forest.extendClosed) retain(best, forest.extendClosed, () => forest.closedThrough, forest.replaceBlocked);
  if (selectNativeOnly) return { signs, best };
  return {
    // Only an explicit exhaustive chart request can force this list.
    get signs() { forest.all(); return signs.concat(forest.output)
      .sort((a, b) => compareAgendaOrder(orders.get(a)!.first, orders.get(b)!.first)); }, best
  };
}

function coversTokens(sign: HpsgSign): boolean {
  const syntax = sign.synsem.cont.eventSyntax;
  const openCandidate = hasOpenInstructionDirective(sign.synsem) || sign.synsem.valence.site?.lateralComplementRequired || syntax?.kind === "modifier" ||
    syntax?.kind === "nominal" && syntax.nominal.kind === "opaque";
  return !openCandidate;
}

/** The ordered root and the agenda share one inventory. A failed
 * adjacency proof requests the remaining positions once, in source
 * order. Selected arguments retain their own boundaries. */
function nativeLexicon<TContext extends HpsgChartContext>(
  context: TContext, grammar: HpsgGrammar<TContext>, limit: number,
  closure: HpsgLexicalClosure<TContext>
) {
  type Entry = { sign: HpsgSign; agendaIndex: number };
  const rows: (Entry[] | undefined)[] = [];
  let ordinal = 0;
  const read = (start: number): Entry[] => {
    const prior = rows[start];
    if (prior) return prior;
    const row: Entry[] = [];
    for (const rule of grammar.lexicalRules) for (const sign of rule.match(context, start))
      row.push({ sign, agendaIndex: ordinal++ });
    rows[start] = row;
    return row;
  };
  function cover(first: HpsgSign, origins: readonly LiveDaughter[]): boolean {
    if (!closure.adjacentSpans?.(context, grammar)) return false;
    const selectedRules = grammar.phraseRules.filter(rule => rule.selectedDaughters);
    const prefix = new Uint8Array(limit + 1);
    prefix[0] = 2;
    const extend = (sign: HpsgSign, start: number): boolean => {
      const end = sign.span.end;
      if (sign.span.start !== start || !Number.isInteger(end) || end <= start || end > limit ||
          sign.selectedScheduleDaughters?.some(slot => slot.span.start !== end)) return false;
      // Actions and adjustment operators can bind an argument or a
      // connector inside their own span. Retain those starts, but do not
      // let it certify coverage of the prefix on its own.
      if (sign.synsem.valence.instructionActions?.length || sign.synsem.cont.regimenAdjustment)
        for (let i = start + 1; i < end; i++) if (!prefix[i]) prefix[i] = 1;
      for (const rule of selectedRules) if (typeMatches(sign.type, rule.left) &&
          rule.selectedDaughters!(context, sign).length) return false;
      // 1 reaches a possible boundary. 2 also witnesses lexical coverage
      // of every token, so no production across unparsed text is needed.
      if (prefix[start] === 2 && sign.consumedTokenIndices.length === end - start && coversTokens(sign))
        prefix[end] = 2;
      else if (!prefix[end]) prefix[end] = 1;
      return true;
    };
    for (const { sign } of origins)
      if (!sign || sign.span.end !== first.span.end || !extend(sign, 0)) return false;
    for (let start = first.span.end; start < limit; start++) {
      if (!prefix[start]) continue;
      for (const entry of read(start)) if (!extend(entry.sign, start)) return false;
    }
    return prefix[limit] === 2;
  }
  return { read, rows, cover };
}

export function parseHpsgChart<TContext extends HpsgChartContext>(
  context: TContext, grammar: HpsgGrammar<TContext>, options: HpsgChartOptions & { bestOnly: true },
  lexicalClosure?: HpsgLexicalClosure<TContext>, projectRootRanks?: boolean
): Pick<HpsgChartParseResult, "best">;
export function parseHpsgChart<TContext extends HpsgChartContext>(
  context: TContext, grammar: HpsgGrammar<TContext>, options?: HpsgChartOptions,
  lexicalClosure?: HpsgLexicalClosure<TContext>, projectRootRanks?: boolean
): HpsgChartParseResult;
export function parseHpsgChart<TContext extends HpsgChartContext>(
  context: TContext,
  grammar: HpsgGrammar<TContext>,
  options: HpsgChartOptions & { bestOnly?: boolean } = {},
  lexicalClosure?: HpsgLexicalClosure<TContext>,
  // Only for grammar-owned immutable leaf scores, proof lengths and
  // additive increments. Preserve eager reads on arbitrary callers.
  projectRootRanks = false
): Pick<HpsgChartParseResult, "best"> | HpsgChartParseResult {
  for (const rule of grammar.phraseRules) requireDaughterDeclaration(rule);
  const limit = options.limit ?? context.tokens.length;
  const inventory = projectRootRanks && options.bestOnly && !grammar.observedFeatureStructure && lexicalClosure?.connectedLexicon
    ? nativeLexicon(context, grammar, limit, lexicalClosure) : undefined;
  return runChartAgenda(context, grammar, options, lexicalClosure, projectRootRanks, inventory);
}

function daughterPostings<TContext extends HpsgChartContext>(
  rules: readonly HpsgPhraseRule<TContext>[], byStart: (ChartEntry[] | undefined)[],
  byEnd: (ChartEntry[] | undefined)[], projectRootRanks: boolean
) {
  const postedRules = rules.filter(rule => !rule.selectedDaughters);
  function retrievalFor(rule: HpsgPhraseRule<TContext>, ordinal: number): DaughterRetrieval<TContext> {
    const keys = rule.daughterKeys;
    const alternatives = keys && keys.length !== 1 ? daughterAlternatives(keys) : undefined;
    const key = alternatives ? undefined : keys?.[0], l = key?.leftValue, r = key?.rightValue;
    const left = alternatives ? (sign: HpsgSign) => !!alternatives.left(sign).length :
      l ? (sign: HpsgSign) => l.read(sign) === l.equals && (!key?.left || key.left(sign)) : key?.left;
    const right = alternatives ? (sign: HpsgSign) => !!alternatives.right(sign).length :
      r ? (sign: HpsgSign) => r.read(sign) === r.equals && (!key?.right || key.right(sign)) : key?.right;
    return {
      rule, ordinal, alternatives, leftValue: l, rightValue: r, left, right,
      byStart: rule.right || right ? [] : byStart, byEnd: rule.left || left ? [] : byEnd
    };
  }
  const daughterRetrievals = postedRules.map(retrievalFor);
  const initialRules: DaughterRetrieval<TContext>[] = [], typedRules: DaughterRetrieval<TContext>[] = [];
  for (const item of daughterRetrievals)
    (projectRootRanks && item.rule.left && item.rule.right ? typedRules : initialRules).push(item);
  const leftPostings = new DaughterTypePostings(initialRules, "left");
  const rightPostings = new DaughterTypePostings(initialRules, "right");
  const actualKeys = new WeakMap<HpsgSign, { left: DaughterRetrieval<TContext>[]; right: DaughterRetrieval<TContext>[] }>();
  const typeOnly: DaughterRetrieval<TContext>[] = [];
  type ValueDemand = { item: DaughterRetrieval<TContext>; side: 1 | 2 };
  type ValueHistory = { demands: ValueDemand[]; entries: ChartEntry[] };
  type ValueBucket = Map<HpsgDaughterValueKey["read"], Map<HpsgDaughterKeyValue, ValueHistory>>;
  const demandByType = new Map<string, ValueBucket>();
  const demandForType = new Map<HpsgType, ValueBucket[]>();
  const historyByType = new Map<HpsgType, ChartEntry[]>();
  const historiesForType = new Map<HpsgType, ChartEntry[][]>();
  const sources = new Map<DaughterRetrieval<TContext>, { left: ChartEntry[]; right: ChartEntry[] }>();
  function typeHistory(type: HpsgType): ChartEntry[] {
    let history = historyByType.get(type);
    if (!history) historyByType.set(type, history = []);
    return history;
  }
  function addValue(type: HpsgType, value: HpsgDaughterValueKey, item: DaughterRetrieval<TContext>, side: 1 | 2): ChartEntry[] {
    let features = demandByType.get(type);
    if (!features) demandByType.set(type, features = new Map());
    let values = features.get(value.read);
    if (!values) features.set(value.read, values = new Map());
    let group = values.get(value.equals);
    if (!group) values.set(value.equals, group = { demands: [], entries: [] });
    group.demands.push({ item, side });
    return group.entries;
  }
  for (const item of typedRules) {
    if (!item.leftValue && !item.rightValue) typeOnly.push(item);
    sources.set(item, {
      left: item.leftValue ? addValue(item.rule.left!, item.leftValue, item, 1) : typeHistory(item.rule.left!),
      right: item.rightValue ? addValue(item.rule.right!, item.rightValue, item, 2) : typeHistory(item.rule.right!)
    });
  }
  const pendingTypes = new DaughterTypePostings(typeOnly, "either");
  const typeOnlyPublication = demandByType.size === 0 ? new DaughterTypePostings(initialRules, "either") : undefined;
  const reached = new Set<string>(), observedTypes = new Set<HpsgType>();
  const activated = new Set<DaughterRetrieval<TContext>>();
  const dormant = new Set<DaughterRetrieval<TContext>>();
  const witnessedValues = new Map<DaughterRetrieval<TContext>, number>();
  const awaiting = new Map<HpsgType, DaughterRetrieval<TContext>[]>();
  function activate(item: DaughterRetrieval<TContext>): void {
    if (activated.has(item) || !sources.has(item)) return;
    activated.add(item);
    if (!item.leftValue) leftPostings.register(item);
    if (!item.rightValue) rightPostings.register(item);
    typeOnlyPublication?.register(item);
    // Restore only the actual reached type/value groups, already in
    // agenda order. An unrelated sign is not visited for late activation.
    const source = sources.get(item)!;
    for (const entry of source.left) {
      const sign = entry.sign;
      if (sign && entry.slot >= 0 && (!item.left || item.left(sign)))
        addToSpanIndex(item.byEnd, sign.span.end, entry);
    }
    for (const entry of source.right) {
      const sign = entry.sign;
      if (sign && entry.slot >= 0 && (!item.right || item.right(sign)))
        addToSpanIndex(item.byStart, sign.span.start, entry);
    }
  }
  function reach(type: HpsgType): void {
    if (reached.has(type)) return;
    reached.add(type);
    const waiting = awaiting.get(type);
    if (waiting) for (const item of waiting) if (!activated.has(item)) activate(item);
    if (waiting) awaiting.delete(type);
  }
  function publishDaughter(sign: HpsgSign, entry: ChartEntry): void {
    if (!typedRules.length) return;
    const type = sign.type;
    if (!observedTypes.has(type)) {
      observedTypes.add(type);
      reach(type);
      for (const parent of HPSG_TYPE_SYSTEM.ancestorsOf(type)) reach(parent as HpsgType);
      for (const item of pendingTypes.matching(type))
        if (!activated.has(item) && reached.has(item.rule.left!) && reached.has(item.rule.right!)) activate(item);
    }
    let histories = historiesForType.get(type);
    if (!histories) {
      histories = [];
      const exact = historyByType.get(type);
      if (exact) histories.push(exact);
      for (const parent of HPSG_TYPE_SYSTEM.ancestorsOf(type)) {
        if (parent === type) continue;
        const inherited = historyByType.get(parent as HpsgType);
        if (inherited) histories.push(inherited);
      }
      historiesForType.set(type, histories);
    }
    if (!demandByType.size) {
      for (const history of histories) history.push(entry);
      return;
    }
    let buckets = demandForType.get(type);
    if (!buckets) {
      buckets = [];
      const exact = demandByType.get(type);
      if (exact) buckets.push(exact);
      for (const parent of HPSG_TYPE_SYSTEM.ancestorsOf(type)) {
        if (parent === type) continue;
        const inherited = demandByType.get(parent);
        if (inherited) buckets.push(inherited);
      }
      demandForType.set(type, buckets);
    }
    let matched: ChartEntry[][] | undefined;
    let known: { left: DaughterRetrieval<TContext>[]; right: DaughterRetrieval<TContext>[] } | undefined;
    for (const features of buckets) for (const [read, values] of features) {
      const value = read(sign), matching = value === undefined ? undefined : values.get(value);
      if (!matching) continue;
      (matched ??= []).push(matching.entries);
      for (const { item, side } of matching.demands) {
        known ??= { left: [], right: [] };
        (side === 1 ? known.left : known.right).push(item);
        if (activated.has(item) || dormant.has(item)) continue;
        if (item.leftValue && item.rightValue) {
          const incoming = (witnessedValues.get(item) ?? 0) | side;
          if (incoming === 3) { activate(item); witnessedValues.delete(item); }
          else witnessedValues.set(item, incoming);
          continue;
        }
        const other = (side === 2 ? item.rule.left : item.rule.right)!;
        if (reached.has(other)) { activate(item); continue; }
        let wait = awaiting.get(other);
        if (!wait) awaiting.set(other, wait = []);
        wait.push(item);
        dormant.add(item);
      }
    }
    for (const history of histories) history.push(entry);
    if (matched) for (const history of matched) history.push(entry);
    if (known) {
      known.left.sort((a, b) => a.ordinal - b.ordinal);
      known.right.sort((a, b) => a.ordinal - b.ordinal);
      actualKeys.set(sign, known);
    }
  }
  // A typed value demand that activated later is visible for an earlier
  // entry, but only to the actual values that entry witnessed on admission.
  function matchingDaughterRules(sign: HpsgSign, side: "left" | "right"): readonly DaughterRetrieval<TContext>[] {
    const general = (side === "left" ? leftPostings : rightPostings).matching(sign.type);
    const keyed = actualKeys.get(sign)?.[side];
    if (!keyed?.length) return general;
    const result: DaughterRetrieval<TContext>[] = [];
    let left = 0, right = 0;
    while (left < general.length || right < keyed.length) {
      const a = general[left], b = keyed[right];
      if (a && (!b || a.ordinal < b.ordinal)) {
        result.push(a);
        left++;
      } else {
        if (activated.has(b)) result.push(b);
        right++;
      }
    }
    return result;
  }
  const selectedRules = rules.filter(rule => rule.selectedDaughters).map(retrievalFor);
  function publish(sign: HpsgSign, entry: ChartEntry): void {
    publishDaughter(sign, entry);
    // These lists index actual live daughter references, not constructed
    // meanings or semantic decisions. Replacements leave the same tombstones
    // as the ordinary boundary index. A side without a local predicate
    // reuses that index directly, including when a relation projects it.
    if (typeOnlyPublication) {
      for (const retrieval of typeOnlyPublication.matching(sign.type)) {
        if (retrieval.byEnd !== byEnd && typeMatches(sign.type, retrieval.rule.left) && (!retrieval.left || retrieval.left(sign)))
          addToSpanIndex(retrieval.byEnd, sign.span.end, entry);
        if (retrieval.byStart !== byStart && typeMatches(sign.type, retrieval.rule.right) && (!retrieval.right || retrieval.right(sign)))
          addToSpanIndex(retrieval.byStart, sign.span.start, entry);
      }
    } else {
      for (const retrieval of matchingDaughterRules(sign, "left"))
        if (retrieval.byEnd !== byEnd && typeMatches(sign.type, retrieval.rule.left) && (!retrieval.left || retrieval.left(sign)))
          addToSpanIndex(retrieval.byEnd, sign.span.end, entry);
      for (const retrieval of matchingDaughterRules(sign, "right"))
        if (retrieval.byStart !== byStart && typeMatches(sign.type, retrieval.rule.right) && (!retrieval.right || retrieval.right(sign)))
          addToSpanIndex(retrieval.byStart, sign.span.start, entry);
    }
  }
  return { postedRules, daughterRetrievals, selectedRules, matchingDaughterRules, publish, activate };
}

/** The original per-run read owner shared by Chart and direct native Work. */
export function chartObservations<TContext extends HpsgChartContext>(context: TContext) {
  const priorLivePublication = context.writeLiveProperty;
  const priorLiveQuery = context.hasLiveSign;
  type Dependency = () => unknown;
  type Grant = Map<Dependency, unknown> & { ownSlots?: Map<Signal, Set<Dependency>> };
  let reading: Grant | undefined;
  let ownReads: Grant | undefined;
  type Signal = { version: number; poll: boolean; listeners: Set<() => void> };
  const signals = new WeakMap<Dependency, Signal>();
  let observesProperties = false;
  function signal(read: Dependency): Signal {
    let value = signals.get(read);
    if (!value) signals.set(read, value = { version: 0, poll: false, listeners: new Set() });
    return value;
  }
  function changed(value: Signal) {
    value.version++;
    for (const notify of value.listeners) notify();
  }
  function changedProperty(read: Dependency | undefined, before: unknown, after: unknown) {
    if (read && !Object.is(before, after)) {
      const value = signals.get(read);
      if (value) changed(value);
    }
  }

  // Only the signed-factor input exposes live chart slots to a callback.
  // Keep the actual chart arrays and admission objects unchanged. Readers
  // retained from this input observe the exact property they later use.
  const views = new WeakMap<object, object>();
  const sources = new WeakMap<object, object>();
  type PropertyObservation = { read?: Dependency; signal: Signal };
  const properties = new WeakMap<object, Map<unknown, PropertyObservation>>();
  const presence = new WeakMap<object, Map<unknown, PropertyObservation>>();
  type Keys = { version: number; read: Dependency };
  const keySets = new WeakMap<object, Keys>();
  let observesKeys = false;
  function watchProperty(target: object, key: PropertyKey, has = false) {
    if (!reading) return;
    const index = has ? presence : properties;
    let keys = index.get(target);
    if (!keys) index.set(target, keys = new Map());
    let observed = keys.get(key);
    if (!observed) keys.set(key, observed = {
      signal: { version: 0, poll: false, listeners: new Set() }
    });
    if (!observed.read) {
      observed.read = has ? () => Reflect.has(target, key) : () => Reflect.get(target, key);
      signals.set(observed.read, observed.signal);
      observesProperties = true;
    }
    const read = observed.read;
    if (!reading.has(read)) reading.set(read, read());
  }
  function watchLiveProperty(read: Dependency, target: object, key: unknown): void {
    if (!reading) return;
    target = sources.get(target) ?? target;
    observesProperties = true;
    let keys = properties.get(target);
    if (!keys) properties.set(target, keys = new Map());
    let observed = keys.get(key);
    if (!observed) keys.set(key, observed = {
      signal: { version: 0, poll: false, listeners: new Set() }
    });
    signals.set(read, observed.signal);
    if (!reading.has(read)) reading.set(read, read());
  }
  const liveQueries = new LiveInventoryQueries<HpsgSign, { readonly sign?: HpsgSign }>(
    (query, before, after) => writeProperty(query, "value", before, after));
  context.hasLiveSign = (index, at, predicate, observe) => {
    const original = (sources.get(index) ?? index) as LiveInventoryIndex<{ readonly sign?: HpsgSign }>;
    const query = liveQueries.query(original, at, predicate);
    observe?.(() => query.value, query, "value");
    return query.value;
  };
  function factorView<T extends object>(target: T, depth = 0): T {
    const known = views.get(target);
    if (known) return known as T;
    const view = new Proxy(target, {
      get(object, key, receiver) {
        const value = Reflect.get(object, key, receiver);
        if (depth === 2) {
          if (key === "sign") watchProperty(object, key);
          return value;
        }
        const position = typeof key === "string" && /^(0|[1-9][0-9]*)$/.test(key);
        if (key === "length" || position) watchProperty(object, key);
        return position && value ? factorView(value, depth + 1) : value;
      },
      has(object, key) {
        watchProperty(object, key, true);
        return Reflect.has(object, key);
      },
      ownKeys(object) {
        if (reading) {
          let keys = keySets.get(object);
          if (!keys) {
            // Chart-owned arrays change their key set only on an append
            // or when a previously absent start/end row is published.
            keys = { version: 0, read: () => keys!.version };
            keySets.set(object, keys);
            signal(keys.read);
            observesKeys = true;
          }
          if (!reading.has(keys.read)) reading.set(keys.read, keys.version);
        }
        return Reflect.ownKeys(object);
      }
    });
    views.set(target, view);
    sources.set(view, target);
    return view;
  }

  function acknowledge(read: Dependency | undefined, before: unknown, after: unknown) {
    if (read && ownReads?.has(read) && Object.is(ownReads.get(read), before)) ownReads.set(read, after);
  }
  function acknowledgeOwnSlot(observed: PropertyObservation | undefined, before: unknown, after: unknown): void {
    if (!observed || Object.is(before, after)) return;
    const reads = ownReads?.ownSlots?.get(observed.signal);
    if (reads) for (const read of reads) {
      // The same raw value must still be the accepted grant's observation.
      // Filtered predicates keep their own result rather than the raw slot.
      if (Object.is(ownReads!.get(read), before)) ownReads!.set(read, read());
    }
  }
  function writeProperty(target: object, key: unknown, before: unknown, after: unknown,
    presentBefore = true, presentAfter = true) {
    if (key === "sign") liveQueries.publishSign(target as { readonly sign?: HpsgSign }, after as HpsgSign | undefined);
    const value = properties.get(target)?.get(key), present = presence.get(target)?.get(key);
    acknowledge(value?.read, before, after);
    acknowledge(present?.read, presentBefore, presentAfter);
    acknowledgeOwnSlot(value, before, after);
    if (value && !Object.is(before, after)) changed(value.signal);
    if (present && presentBefore !== presentAfter) changed(present.signal);
  }
  function publishRow(index: (ChartEntry[] | undefined)[], at: number, entry: ChartEntry) {
    if (!ownReads && !observesKeys && !observesProperties) {
      addToSpanIndex(index, at, entry);
      liveQueries.publishRow(index, at, entry);
      return;
    }
    const row = index[at], width = row?.length, indexWidth = index.length, target = row ?? index;
    const keys = keySets.get(target), priorKeys = keys?.version;
    addToSpanIndex(index, at, entry);
    liveQueries.publishRow(index, at, entry);
    if (keys) keys.version++;
    if (row) {
      writeProperty(row, "length", width, row.length);
      writeProperty(row, String(width), undefined, entry, false, true);
    } else {
      writeProperty(index, String(at), undefined, index[at], false, true);
      writeProperty(index, "length", indexWidth, index.length);
    }
    acknowledge(keys?.read, priorKeys, keys?.version);
    changedProperty(keys?.read, priorKeys, keys?.version);
  }

  context.writeLiveProperty = (target, key, before, after) => {
    target = sources.get(target) ?? target;
    writeProperty(target, key, before, after);
    priorLivePublication?.(target, key, before, after);
  };
  const observedRules = new WeakMap<HpsgPhraseRule<TContext>, WeakMap<object, ChartObservation>>();
  function observation(): ChartObservation {
    let reads: Grant | undefined, captured: Grant | undefined, active = false, dirty = false;
    let checked: Grant = new Map();
    const subscribed = new Map<Signal, { reads: Grant; changed: () => void }>();
    const revision = () => {
      refresh();
      return state.version;
    };
    const state = signal(revision);
    function unsubscribe() {
      for (const [source, subscription] of subscribed) source.listeners.delete(subscription.changed);
      subscribed.clear();
    }
    function invalidate() {
      if (!dirty) {
        dirty = true;
        // A dirty grant cannot become current without executing and
        // installing new reads. Later publications cannot invalidate it again.
        unsubscribe();
        changed(state);
      }
    }
    function acceptPublication(): boolean {
      if (!active || !captured || ownReads === captured) return !dirty;
      // A guard changed before this actual acceptance cannot be discharged by
      // the mother's later bookkeeping writes.
      for (const [read, before] of captured) if (!Object.is(read(), before)) {
        invalidate();
        return false;
      }
      ownReads = captured;
      reading = undefined;
      const slots = captured.ownSlots = new Map<Signal, Set<Dependency>>();
      for (const read of captured.keys()) {
        const source = signals.get(read);
        if (!source) continue;
        let group = slots.get(source);
        if (!group) slots.set(source, group = new Set());
        group.add(read);
      }
      return !dirty;
    }
    function refresh() {
      if (active || dirty || !reads) return;
      for (const [read, before] of checked) if (!Object.is(read(), before)) {
        invalidate();
        return;
      }
    }
    function install(next: Grant | undefined) {
      reads = next;
      checked = new Map();
      dirty = false;
      if (next) for (const [read, before] of next) {
        const source = signals.get(read);
        if (source) {
          if (source === state) continue;
          let subscription = subscribed.get(source);
          if (!subscription) {
            const sourceReads: Grant = new Map();
            subscription = { reads: sourceReads, changed() {
              for (const [current, value] of sourceReads) if (!Object.is(current(), value)) {
                invalidate();
                return;
              }
            } };
            subscribed.set(source, subscription);
            source.listeners.add(subscription.changed);
          }
          subscription.reads.set(read, before);
          if (source.poll) checked.set(read, before);
        } else checked.set(read, before);
        if (!Object.is(read(), before)) dirty = true;
      }
      // Explicit native readers are scalar/key queries. They can be
      // checked lazily through a dependent record without copying all
      // of that record's property subscriptions into its consumer.
      state.poll = checked.size > 0;
      if (dirty) unsubscribe();
      changed(state);
    }
    return {
      current() {
        if (!reads) return false;
        const now = revision();
        if (reading && !reading.has(revision)) reading.set(revision, now);
        return !dirty;
      },
      accepted: acceptPublication,
      onChange(notify) {
        const listener = () => { if (dirty) notify(); };
        state.listeners.add(listener);
        return () => state.listeners.delete(listener);
      },
      close() {
        unsubscribe();
        reads = undefined;
        checked.clear();
      },
      run<T>(compute: () => T, acceptance: HpsgMotherAcceptance): T {
        if (active) return compute();
        const previous = reading, previousOwn = ownReads, previousObserve = acceptance.observeLive;
        const before = state.version, next: Grant = new Map();
        let succeeded = false;
        unsubscribe();
        active = true;
        dirty = false;
        captured = next;
        reading = next;
        ownReads = undefined;
        Object.assign(acceptance, { observeLive(read: () => unknown, target?: object, key?: unknown) {
          if (target !== undefined) watchLiveProperty(read, target, key);
          else if (reading && !reading.has(read)) reading.set(read, read());
        } });
        try {
          const result = compute();
          succeeded = true;
          return result;
        } finally {
          reading = undefined;
          active = false;
          install(succeeded ? next : undefined);
          if (previous && (!previous.has(revision) || Object.is(previous.get(revision), before)))
            previous.set(revision, state.version);
          reading = previous;
          ownReads = previousOwn;
          captured = undefined;
          Object.assign(acceptance, { observeLive: previousObserve });
        }
      }
    };
  }
  function observeRule(rule: HpsgPhraseRule<TContext>, key: object): ChartObservation {
    let records = observedRules.get(rule);
    if (!records) observedRules.set(rule, records = new WeakMap());
    let record = records.get(key);
    if (!record) records.set(key, record = observation());
    return record;
  }
  function originalEntries(entries: readonly LiveDaughter[]): readonly LiveDaughter[] {
    const source = sources.get(entries);
    if (source) return source as readonly LiveDaughter[];
    let result: LiveDaughter[] | undefined;
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i], original = sources.get(entry);
      if (original) (result ??= entries.slice())[i] = original as LiveDaughter;
    }
    return result ?? entries;
  }

  function observeWork(rule: HpsgPhraseRule<TContext>, work: object, changedWork: () => void) {
    const record = observeRule(rule, work);
    const unsubscribe = record.onChange(changedWork);
    return {
      current: () => record.current(),
      run<T>(compute: () => T, acceptance: HpsgMotherAcceptance) { return record.run(compute, acceptance); },
      accepted: () => record.accepted(),
      close() { unsubscribe(); record.close(); }
    };
  }
  return { observedRules, observation, observeRule, observeWork, factorView, originalEntries,
    watchProperty, publishRow, writeProperty,
    needsPropertyPublication() { return !!ownReads || observesProperties; },
    beginPublication() { ownReads = reading; reading = undefined; },
    close() {
      context.writeLiveProperty = priorLivePublication;
      context.hasLiveSign = priorLiveQuery;
    }
  };
}

function runChartAgenda<TContext extends HpsgChartContext>(
  context: TContext, grammar: HpsgGrammar<TContext>, options: HpsgChartOptions & { bestOnly?: boolean },
  lexicalClosure: HpsgLexicalClosure<TContext> | undefined, projectRootRanks: boolean,
  inventory: ReturnType<typeof nativeLexicon<TContext>> | undefined
): Pick<HpsgChartParseResult, "best"> | HpsgChartParseResult {
  let closeObservations: (() => void) | undefined;
  try {
  const observe = grammar.observedFeatureStructure;
  let projectedFeatures: ((sign: HpsgSign) => HpsgFeatureValue | undefined) | undefined;
  if (observe) {
    // The declared projection is only available on a materialized sign.
    // Do not run native-only early closure or restricted-forest ranking.
    lexicalClosure = undefined;
    projectRootRanks = false;
    const projections = new WeakMap<HpsgSign, HpsgFeatureValue | undefined>();
    projectedFeatures = sign => {
      const cached = projections.get(sign);
      if (cached !== undefined || projections.has(sign)) return cached;
      const projected = observe(sign);
      projections.set(sign, projected);
      return projected;
    };
  }
  const limit = options.limit ?? context.tokens.length;
  const signs: HpsgSign[] = [];
  let deductions: ForestDeductions<TContext> | undefined;
  // Index the slots, not derivations. A replacement can change coverage
  // without changing the slot or its original position in the rank fold.
  const fullSlots = projectRootRanks ? new Set<number>() : undefined;
  let orderedFull: number[] | undefined, openFull = 0;
  let closed: {
    sections?: typeof domains; best?: HpsgSign; ranked: number; cut: boolean;
    observedOwner: boolean;
    fixed: HpsgLexicalClosure<TContext>["fixedOwnedRoots"];
    domain: boolean | string;
    neutral: HpsgLexicalClosure<TContext>["neutralOwnedRoots"];
    extend: (nativeOnly?: boolean) => boolean; through: () => number;
    replaceBlocked?: DeferredLeaves["replaceBlocked"];
  } | undefined;
  const orders = new WeakMap<HpsgSign, SignAgendaOrder>();
  const rulePositions = new Map<HpsgPhraseRule<TContext>, number>();
  const stagedRules = new Set<HpsgPhraseRule<TContext>>();
  const rankedRules = new Set<HpsgPhraseRule<TContext>>();
  let rankedStaging = false;
  let recordingOrder = true;
  let lexicalOrder = 0, processing: HpsgSign | undefined, processingPhase = 0, processingSerial = 0;
  let lastOrder: AgendaOrder | undefined, releasedAfter: AgendaOrder | undefined;
  const spanStride = limit + 1;
  const flatPhraseCells: (ChartCell | undefined)[] | undefined =
    limit <= 256 ? new Array<ChartCell | undefined>(spanStride * spanStride) : undefined;
  const phraseCellsMap = flatPhraseCells ? undefined : new Map<number, ChartCell>();
  const cells = new Map<string, ChartCell>();
  // Selected typed daughters are immutable; their hashes live only for this parse.
  const meaningHashes = new NativePacking();
  const agenda: ChartEntry[] = [];
  let agendaCursor = 0;
  let modifiers: ChartEntry[] | undefined;
  let argumentsToBind: ChartEntry[] | undefined;
  const byStart: (ChartEntry[] | undefined)[] = new Array<ChartEntry[] | undefined>(spanStride);
  const byEnd: (ChartEntry[] | undefined)[] = new Array<ChartEntry[] | undefined>(spanStride);
  const liveObservations = chartObservations(context);
  closeObservations = liveObservations.close;
  const { observedRules, observation, observeRule, observeWork, factorView, originalEntries,
    watchProperty, publishRow, writeProperty } = liveObservations;

  // Lexical packing, selected arguments and local proofs only read
  // the span inventory. Allocate rule postings when a chart consumer
  // actually needs them. Observed grammars retain publication order.
  const deferPostings = inventory || !observe && grammar.phraseRules.some(rule =>
    rule.restricted?.ranking && !rule.restricted.seed);
  let exposedDaughter: ((start: number, end: number) => boolean) | undefined;
  let postings = deferPostings ? undefined : daughterPostings(grammar.phraseRules, byStart, byEnd, projectRootRanks);
  const lexicalCoverage = grammar.phraseRules.some(rule => !rule.selectedDaughters && rule.acrossUnparsed) ? new Uint8Array(limit) : undefined;
  const nextAfterUnparsed = new Map<number, number>();
  const beforeUnparsed = new Map<number, number>();
  // The port owns the set of requested intervals. Changing its live
  // representative transfers one subscription, independent of the
  // number of intervals requested and the number of packed proofs.
  type Head = SelectedHead<Request, TContext>;
  type Request = ObligationLink<Request> & {
    start: number; end: number; owner: Head; membership?: Membership;
    startOrder: number; order: number; lo: number; hi: number; interval?: number;
  };
  // Read a start boundary only when requested. Subsequent requests
  // consume only its new entries, preserving exact span and rule type.
  type Retrieval = DaughterRetrieval<TContext>;
  type OrdinaryRequest = ForestOrdinaryRequest<TContext> & { readonly retrieval: Retrieval };
  let ordinaryRequests: OrdinaryRequest[] | undefined;
  let ordinaryRequested: WeakMap<ChartEntry, Map<Retrieval, Set<number>>> | undefined;
  let ordinaryReader: ForestSourceReader | undefined;
  let ordinaryForest: ReturnType<typeof constraintForest<TContext>> | undefined;
  let ordinarySourceThrough = -1, ordinaryRequestThrough = 0;
  let ordinaryIssuance: ResolverIssuance | undefined, ordinaryTurn = -1;

  type Selection = { through: number; ends: Map<number, ChartEntry[]> };
  const selectedPostings = new Map<Retrieval, Map<number, Selection>>();
  function earlierDaughters(item: Retrieval, start: number, end: number, before: number) {
    const entries = byStart[start];
    if (!entries?.length) return;
    let starts = selectedPostings.get(item);
    if (!starts) selectedPostings.set(item, starts = new Map());
    let row = starts.get(start);
    if (!row) starts.set(start, row = { through: 0, ends: new Map() });
    while (row.through < entries.length && entries[row.through].agendaIndex < before) {
      const entry = entries[row.through++], sign = entry.sign;
      if (sign && typeMatches(sign.type, item.rule.right) && (!item.right || item.right(sign)))
        addToIndex(row.ends, sign.span.end, entry);
    }
    return row.ends.get(end);
  }
  // An index can advance past a temporarily unsupported owner. Only
  // the membership read in that interval needs a new posting on return.
  class Membership implements ChartEntry {
    readonly requested: number;
    expired = false;
    constructor(readonly owner: Head, readonly interval: number) {
      this.requested = owner.agendaIndex;
    }
    get sign() {
      if (this.expired) return;
      if (this.owner.dormant) {
        this.expired = true;
        this.owner.defer(this.interval);
        return;
      }
      return this.owner.current.sign;
    }
    get slot() { return this.owner.current.slot; }
    get agendaIndex() { return this.owner.agendaIndex; }
    get leftVisitedUntil() { return this.owner.current.leftVisitedUntil; }
    get rightVisitedUntil() { return this.owner.current.rightVisitedUntil; }
  }
  // A transferred head retains the ordinal of its subscription. Positions
  // inside the selected result are still ordered by the current proof.
  function selectedOrder(entry: ChartEntry): number {
    return entry instanceof Membership ? entry.requested : entry.agendaIndex;
  }
  const requestedDaughters = new Map<number, { order: number; entries: Set<Request> }>();
  // A complete exterior head has already supplied everything but
  // its declared interior Schedule. Only the missing interval can
  // still need local constituents. Other requests include the gap
  // and both endpoints. Recheck the live owner after a transfer.
  let interiors: WeakMap<HpsgSign, boolean> | undefined;
  function coveredRequest(sections: LocalChartDomains, r: Request, head: HpsgSign) {
    const { start, end } = r, { span, selectedScheduleDaughters: slots } = head;
    const lo = Math.min(span.start, start), hi = Math.max(span.end, end);
    if (sections.unrestricted!(lo, hi)) return true;
    if (slots?.length !== 1 || start <= span.start || end >= span.end || start >= end ||
        slots[0].role !== "administration-schedule" || slots[0].span.start !== start ||
        slots[0].span.end !== end || !sections.unrestricted!(start, end)) return false;
    const known = interiors?.get(head);
    if (known !== undefined) return known;
    const width = end - start, tokens = slots[0].tokenIndices;
    const consumed = head.consumedTokenIndices;
    let exact = tokens.length === width && consumed.length + width === span.end - span.start &&
      head.tokens.length === consumed.length;
    for (let i = 0; exact && i < width; i++) exact = tokens[i] === start + i;
    for (let i = 0; exact && i < consumed.length; i++) {
      const at = span.start + i;
      exact = consumed[i] === (at < start ? at : at + width) && head.tokens[i].index === consumed[i];
    }
    (interiors ??= new WeakMap()).set(head, exact);
    return exact;
  }
  class SelectedInterval extends ObligationBucket<Request> {
    readonly owners = new Map<Retrieval, Membership[]>();
    subscribe(request: Request): void {
      const { owner } = request;
      const membership = request.membership = new Membership(owner, request.interval!);
      const row = this.owners.get(owner.item);
      if (row) row.push(membership);
      else this.owners.set(owner.item, [membership]);
    }
  }
  const requestsByInterval = new Map<number, SelectedInterval>();
  const headsByEntry = new WeakMap<ChartEntry, Head[]>();
  type Renewal = { state: DaughterFactor<ChartEntry>; side: DaughterPublication; item: Retrieval;
    onLeft: boolean; entries?: ChartEntry[]; boundary: number; ordinary?: boolean };
  const subscriptions = new WeakMap<DaughterFactor<ChartEntry>, Renewal>();
  const affected = new WeakMap<ChartEntry, Renewal[]>();
  let renewals: Set<Renewal> | undefined;

  function monitor(entry: ChartEntry, request: Renewal): void {
    const rows = affected.get(entry);
    if (rows) rows.push(request);
    else affected.set(entry, [request]);
  }

  function withdrawOffers(entry: ChartEntry): void {
    const rows = affected.get(entry);
    if (!rows) return;
    affected.delete(entry);
    for (const request of rows) {
      const next = request.state.current();
      if (!next || next.agendaIndex >= agendaCursor) subscriptions.delete(request.state);
      else if (!request.ordinary && !request.side.waiting(next)) monitor(next, request);
      else (renewals ??= new Set()).add(request);
    }
  }

  function attach(head: Head): void {
    const heads = headsByEntry.get(head.current);
    if (heads) heads.push(head);
    else headsByEntry.set(head.current, [head]);
  }
  const retiredRequests: Request[] = [];
  // A completed subscription with no current proof can regain support
  // in the same round. It has no live operands until reactivation.
  // At the round boundary remove it before evaluating demand.
  const dormantHeads = new Map<DaughterFactor<ChartEntry>, Head>();
  function discard(head: Head): void {
    head.dormant = false;
    for (const request of head.requests) {
      if (request.membership) retireDaughter(request.membership);
      retiredRequests.push(request);
    }
  }

  function reactivate(item: Retrieval, entry: ChartEntry) {
    if (!dormantHeads.size) return;
    const state = item.lhs!.state(entry), head = dormantHeads.get(state);
    if (!head) return;
    dormantHeads.delete(state);
    head.dormant = false;
    head.current = entry;
    attach(head);
    return head;
  }
  let nextRequest = 0;

  let paths: ReturnType<typeof completeSpanPaths> | undefined;
  let excludedEnd: number[] | undefined;
  let coverage: ObligationCoverage<Request> | undefined;
  let domains: ReturnType<NonNullable<HpsgLexicalClosure<TContext>["directiveDomains"]>>;
  let verifiedDomains: typeof domains;
  let outside: Map<HpsgPhraseRule<TContext>, HpsgOutsideDaughters> | undefined;
  // Only projections selected by the native join can reach an interval.
  // The prefix is immutable even though its backing posting can grow.
  type Rule = HpsgPhraseRule<TContext>;
  type Window = DaughterVisit & { until: number; fixed: ChartEntry; onLeft: boolean; entries: ChartEntry[]; limit: number; first: number };
  type Nomination = { left: HpsgSign; right: HpsgSign; until: number; key: object };
  type RequestRow = Window | Nomination;
  let nominations: WeakMap<object, Nomination> | undefined;
  type Interval = ObligationLink<Interval> & { start: number; end: number; rules: Map<Retrieval, RequestRow[]> };
  const held = new Map<number, Interval>();
  let requestedInterval: Interval | undefined, delayedMother = false;
  function publishAdmission<T>(key: "requestedInterval" | "issuing" | "domains" | "paths" | "outside",
    before: unknown, after: T): T {
    context.writeLiveProperty?.(currentPair, key, before, after);
    return after;
  }
  // A delayed join belongs to its actual daughters. Packing a preferred
  // derivation into a slot cannot transfer the displaced sign's requests.
  let retired: WeakSet<HpsgSign> | undefined, generation = 0;
  const widthLayers = new Map<number, ObligationBucket<Interval>>();
  const widths = new ObligationAgenda<number, number>((left, right) => left < right);
  const demanded = new ObligationAgenda<number, { key: number; request: Request }>((left, right) =>
    left.request.startOrder < right.request.startOrder ||
    left.request.startOrder === right.request.startOrder && left.request.order < right.request.order);

  function refreshDemand(key: number): void {
    if (held.has(key)) {
      let request = requestsByInterval.get(key)?.first;
      while (request && !request.owner.current.sign && !request.owner.dormant) request = request.next;
      if (request) {
        demanded.set(key, { key, request });
        return;
      }
    }
    demanded.delete(key);
  }

  function requestDaughter(start: number, end: number, owner: Head, ownerSign: HpsgSign): void {
    let siblings = requestedDaughters.get(start);
    const order = nextRequest++;
    const startOrder = siblings?.order ?? order;
    const lo = Math.max(0, Math.min(start, ownerSign.span.start)), hi = Math.max(end, ownerSign.span.end);
    const interval = start >= 0 && start < end && end <= limit ? start * spanStride + end : undefined;
    const request = { start, end, owner, startOrder, order, lo, hi, interval };
    coverage?.request(lo, request, hi);
    if (!siblings) requestedDaughters.set(start, siblings = { order, entries: new Set() });
    siblings.entries.add(request);
    if (!owner.requests.length) attach(owner);
    owner.requests.push(request);
    if (interval === undefined) return;
    let byInterval = requestsByInterval.get(interval);
    if (!byInterval) requestsByInterval.set(interval, byInterval = new SelectedInterval());
    byInterval.subscribe(request);
    byInterval.add(request);
    if (byInterval.first === request) refreshDemand(interval);
  }

  // The active member partition and the ordinary span constraints use
  // the same endpoint index. Each append is classified once per signed
  // posting and direction, never once per inquiring daughter.
  type Endpoint = { entries: ChartEntry[]; positions: number[]; first: number };
  type Posting = { through: number; endpoints: Map<number, Endpoint> };
  const startGroups = new WeakMap<ChartEntry[], Posting>(), endGroups = new WeakMap<ChartEntry[], Posting>();
  let memberEnds: Int32Array | undefined;
  // A complete member can consume no exterior argument until its
  // owning product is challenged. Keep one request on the unsplit
  // rule posting, before projecting its (possibly many) bindings.
  type Border = { through: number; local: ChartEntry[]; exterior: ChartEntry[] };
  type Cut = { until: number; fixed: ChartEntry; onLeft: boolean; entries: ChartEntry[]; limit: number; retrieval: Retrieval };
  const borders = new WeakMap<ChartEntry[], Border>();
  let cuts: Cut[] | undefined;
  // A nonlocal sign has no local adjacency on either side. Its original
  // two visit frontiers are sufficient. Index the start only once, even
  // when many lexical alternatives cross the same member.
  let exteriorStarts: Set<number> | undefined;
  let earlier: WeakMap<ChartEntry, EarlierNomination> | undefined;
  function memberPosting(current: ChartEntry, sign: HpsgSign, onLeft: boolean,
    retrieval: Retrieval, entries: ChartEntry[]): ChartEntry[] | undefined {
    const ends = memberEnds!, { start, end } = sign.span;
    let allowed: ChartEntry[] | undefined;
    if (end <= ends[start] && (onLeft ? start > 0 && ends[start - 1] > start : end < ends[start])) {
      let border = borders.get(entries);
      if (!border) borders.set(entries, border = { through: 0, local: [], exterior: [] });
      while (border.through < entries.length) {
        const entry = entries[border.through++], part = entry.sign?.span;
        if (!part) continue;
        (part.end <= ends[part.start] ? border.local : border.exterior).push(entry);
      }
      allowed = border.local;
      entries = border.exterior;
    }
    if (entries.length) (cuts ??= []).push({ until: agenda.length, fixed: current, onLeft, entries, limit: entries.length, retrieval });
    return allowed;
  }

  // Resolve a challenged boundary through the same compiled relation
  // and signed demand as local joins. A displaced proof never becomes
  // a synthetic live posting or obscures a later surviving witness.
  function demandExterior(): void {
    if (exteriorStarts) {
      for (const start of exteriorStarts) for (const fixed of byStart[start] ?? []) {
        const sign = fixed.sign;
        if (!sign || sign.span.end <= memberEnds![start]) continue;
        for (const onLeft of [true, false]) {
          const before = onLeft ? fixed.leftVisitedUntil : fixed.rightVisitedUntil;
          if (!before) continue;
          for (const retrieval of matchingDaughterRules(sign, onLeft ? "right" : "left")) {
            const rule = retrieval.rule;
            if (rule.acrossUnparsed || !typeMatches(sign.type, onLeft ? rule.right : rule.left) ||
                (onLeft ? retrieval.right : retrieval.left)?.(sign) === false) continue;
            const entries = onLeft ? retrieval.byEnd[start] : retrieval.byStart[sign.span.end];
            if (!entries?.length) continue;
            let size = 0, high = entries.length;
            while (size < high) {
              const mid = (size + high) >>> 1;
              if (entries[mid].agendaIndex < before) size = mid + 1;
              else high = mid;
            }
            if (!size || !fixed.sign) continue;
            indexFor(retrieval);
            const side = (onLeft ? retrieval.rhs : retrieval.lhs)!;
            side.publish((onLeft ? retrieval.byStart[start] : retrieval.byEnd[sign.span.end])!);
            if (side.visit(fixed, before)) (cuts ??= []).push({ fixed, onLeft, entries, limit: size, until: before, retrieval });
          }
        }
      }
      cuts?.sort((a, b) => a.fixed.agendaIndex - b.fixed.agendaIndex ||
        Number(b.onLeft) - Number(a.onLeft) || a.retrieval.ordinal - b.retrieval.ordinal);
      exteriorStarts = undefined;
    }
    if (cuts) {
      const prefixes = new WeakMap<ChartEntry[], {
        through: number; entries: ChartEntry[]; earlier?: EarlierNomination[];
      }>();
      // In cut order a prior witness stops conferring precedence at
      // its own visit or withdrawal, whichever comes first. Retire it
      // on that frontier so its port can expose a later eligible proof.
      const expires = (prior: EarlierNomination) => Math.min(prior.position, prior.withdrawn);
      const priorVisits = new ObligationAgenda<EarlierNomination, EarlierNomination>(
        (a, b) => expires(a) < expires(b));
      const ranks = new WeakMap<EarlierNomination[], {
        through: number; ends: Map<number, { terms: EarlierNomination[]; first: number }>;
      }>();
      const live: DaughterCursor<TContext>[] = [];
      for (let order = 0; order < cuts.length; ++order) {
        const { fixed: original, onLeft, entries, limit, retrieval, until } = cuts[order];
        const fixed = (onLeft ? retrieval.rhs : retrieval.lhs)!.live(original, until);
        if (!fixed?.sign) continue;
        let prefix = prefixes.get(entries);
        if (!prefix) prefixes.set(entries, prefix = { through: 0, entries: [] });
        while (prefix.through < limit) {
          const entry = entries[prefix.through++];
          if (entry.sign) prefix.entries.push(entry);
          else {
            const prior = earlier?.get(entry);
            if (prior && expires(prior) > original.agendaIndex) {
              (prefix.earlier ??= []).push(prior);
              priorVisits.set(prior, prior);
            }
          }
        }
        // Preserve the owner's first compatible interval even if every
        // partner in this prefix has since been withdrawn. Resolve only
        // observation classes, separately from any live partner posting.
        if (!onLeft && prefix.earlier) {
          const issued = original.agendaIndex, start = fixed.sign.span.start;
          for (let old = priorVisits.first(); old && expires(old) <= issued; old = priorVisits.first()) {
            priorVisits.delete(old);
            old.live = false;
            retireDaughter(old);
          }
          retrieval.precedence!().select(fixed.sign, false, prefix.earlier, group => {
            let rank = ranks.get(group);
            if (!rank) ranks.set(group, rank = { through: 0, ends: new Map() });
            while (rank.through < group.length) {
              const term = group[rank.through++], end = term.sign.span.end;
              let row = rank.ends.get(end);
              if (!row) rank.ends.set(end, row = { terms: [], first: 0 });
              row.terms.push(term);
            }
            for (const [end, row] of rank.ends) {
              while (row.first < row.terms.length && (row.terms[row.first].withdrawn <= issued ||
                  row.terms[row.first].position <= issued)) row.first++;
              if (row.first < row.terms.length) suspend(start, end, retrieval, {
                fixed, issued, until, onLeft: false, entries: [], limit: 0, first: row.terms[row.first].position
              });
            }
          });
        }
        if (prefix.entries.length) {
          collect(live, retrieval, fixed, fixed.sign, onLeft, prefix.entries, until, original.agendaIndex);
          if (live.length) {
            processing = fixed.sign;
            mergeDaughterPostings(live, fixed, fixed.sign, onLeft, combineRule);
          }
        }
      }
    }
    cuts = undefined;
    earlier = undefined;
    memberEnds = undefined;
  }

  function projectWindow(cursors: DaughterCursor<TContext>[], fixed: ChartEntry, sign: HpsgSign, onLeft: boolean,
    retrieval: Retrieval, entries: ChartEntry[], through: number, until: number, issued: number, origins?: VisitOrigins): void {
    if (!through) return;
    if (retrieval.rule.selectedDaughters || !domains && !paths && !memberEnds) {
      cursors.push({ retrieval, entries, index: 0, limit: through, issued, origins });
      return;
    }
    const index = onLeft ? startGroups : endGroups;
    let posting = index.get(entries);
    if (!posting) index.set(entries, posting = { through: 0, endpoints: new Map() });
    while (posting.through < through) {
      const entry = entries[posting.through++], span = entry.sign?.span;
      if (!span) continue;
      const outer = onLeft ? span.start : span.end;
      let endpoint = posting.endpoints.get(outer);
      if (!endpoint) posting.endpoints.set(outer, endpoint = { entries: [], positions: [], first: 0 });
      endpoint.entries.push(entry);
      endpoint.positions.push(posting.through);
    }
    for (const [outer, row] of posting.endpoints) {
      if (row.positions[0] > through) break;
      const group = row.entries;
      // Released argument demand can refer to a previous prefix.
      let size = group.length;
      if (row.positions[size - 1] > through) {
        let lo = 0;
        while (lo < size) {
          const mid = (lo + size) >>> 1;
          if (row.positions[mid] <= through) lo = mid + 1;
          else size = mid;
        }
      }
      while (row.first < size && !group[row.first].sign) row.first++;
      if (row.first >= size) continue;
      const first = group[row.first], current = issued;
      if (!origins && group[size - 1].agendaIndex < current &&
          (onLeft ? first.rightVisitedUntil : first.leftVisitedUntil) > current) continue;
      const start = onLeft ? outer : sign.span.start, end = onLeft ? sign.span.end : outer;
      if (memberEnds && end > memberEnds[start] ||
          domains && !retrieval.rule.acrossUnparsed && !domains.admits(start, end) ||
          paths && (!paths.prefix[start] || !paths.suffix[end])) {
        let at = row.first;
        if (!origins && first.agendaIndex < current && (onLeft ? first.rightVisitedUntil : first.leftVisitedUntil) > current) {
          // All previously visited entries have seen this owner.
          let high = size;
          while (at < high) {
            const mid = (at + high) >>> 1;
            if (group[mid].agendaIndex < current) at = mid + 1;
            else high = mid;
          }
          while (at < size && !group[at].sign) at++;
          if (at === size) continue;
        }
        suspend(start, end, retrieval, { fixed, until, issued, origins, onLeft, entries: group, limit: size, first: group[at].agendaIndex });
      } else cursors.push({ retrieval, entries: group, index: row.first, limit: size, issued, origins });
    }
  }

  // Restrictions on an actual selected binding or its already unified
  // mother nominate just that binding. They never reopen its parent cell.
  function postpone(rule: Rule, left: HpsgSign, right: HpsgSign): void {
    const item = (rule.selectedDaughters ? selectedRules : daughterRetrievals).find(entry => entry.rule === rule)!;
    const key = indexFor(item).deduction(left, right);
    const request = { left, right, until: agenda.length, key };
    (nominations ??= new WeakMap()).set(key, request);
    suspend(Math.min(left.span.start, right.span.start), Math.max(left.span.end, right.span.end), item, request);
  }

  // Keep the original position of every unrelated ticket while a
  // fixed port can still be superseded. No held interval runs until
  // the current ordinary queue has published its surviving requests.
  let pendingSupport: Map<object, () => void> | undefined;
  function publishSupport(): void {
    const queue = pendingSupport!;
    pendingSupport = undefined;
    for (const publish of queue.values()) publish();
  }
  function suspend(start: number, end: number, retrieval: Retrieval, request: RequestRow): void {
    if (pendingSupport) {
      pendingSupport.set(request, () => suspend(start, end, retrieval, request));
      return;
    }
    const key = start * spanStride + end;
    let interval = held.get(key);
    if (!interval) {
      held.set(key, interval = { start, end, rules: new Map() });
      const width = end - start;
      let layer = widthLayers.get(width);
      if (!layer) {
        widthLayers.set(width, layer = new ObligationBucket());
        widths.set(width, width);
      }
      layer.add(interval);
      refreshDemand(key);
    }
    let row = interval.rules.get(retrieval);
    if (!row) interval.rules.set(retrieval, row = []);
    const prior = row[0];
    if (prior && "fixed" in prior && "fixed" in request && prior.fixed === request.fixed &&
        prior.onLeft === request.onLeft && request.first < prior.first) prior.first = request.first;
    row.push(request);
  }

  // A right-hand visit can nominate a prefix of left owners. Transpose
  // prefixes into aligned blocks only when this interval is demanded.
  // One ticket appears in at most log(width)+1 blocks. Each point reads
  // just its covering blocks. No table of owner/partner pairs is built.
  function resume(retrieval: Retrieval, rows: RequestRow[]): void {
    type Ticket = { order: number; row: RequestRow };
    type Owner = { left: HpsgSign; order: number; position: number; direct: Ticket[];
      inverse?: { entry: ChartEntry; tickets: Ticket[] }[] };
    const owners = new Map<HpsgSign, Owner>();
    const blocks = new Map<ChartEntry[], Map<number, Ticket[]>>();
    function owner(left: HpsgSign, order: number, position: number): Owner {
      let current = owners.get(left);
      if (!current) owners.set(left, current = { left, order, position, direct: [] });
      else if (order < current.order) { current.order = order; current.position = position; }
      return current;
    }
    const { lhs, rhs } = retrieval;
    for (let order = 0; order < rows.length; ++order) {
      let row = rows[order];
      if ("left" in row) {
        // A fresh visit may already have discharged or reissued this binding.
        if (nominations!.get(row.key) !== row) continue;
        nominations!.delete(row.key);
      }
      if (generation) {
        if ("left" in row) {
          const left = lhs ? lhs.nominated(row.left, row.until) : row.left;
          const right = rhs ? rhs.nominated(row.right, row.until) : row.right;
          if (!left || !right) {
            // The original horizon is closed. A later witness of the
            // same binding may already have taken its turn. Deliver that
            // nomination after the frozen requests, never at their rank.
            if (row.until < agendaCursor) {
              const a = lhs!.nominated(row.left, agendaCursor);
              const b = rhs!.nominated(row.right, agendaCursor);
              if (a && b) {
                const next = { left: a, right: b, until: agendaCursor, key: row.key };
                nominations!.set(row.key, next);
                rows.push(next);
              }
            }
            continue;
          }
          row = { left, right, until: row.until, key: row.key };
        } else {
          const { onLeft, until } = row;
          const fixed = (onLeft ? rhs : lhs)!.live(row.fixed, until);
          if (!fixed) continue;
          const live = (onLeft ? lhs : rhs)!.release(row.entries, row.limit, until, generation, row.origins);
          if (!live.limit) {
            // A subsequent inverse offer can still supply a partner at
            // this same interval. Only the live left owner's rank survives.
            if (!onLeft && fixed.sign) owner(fixed.sign, order, 0);
            continue;
          }
          row = { ...row, ...live, fixed };
        }
      }
      const ticket = { order, row };
      if ("left" in row) owner(row.left, order, 0).direct.push(ticket);
      else if (!row.onLeft) {
        const left = row.fixed.sign;
        if (left) owner(left, order, 0).direct.push(ticket);
      } else {
        let index = blocks.get(row.entries);
        if (!index) blocks.set(row.entries, index = new Map());
        for (let end = row.limit; end > 0; end -= end & -end) {
          const bucket = index.get(end);
          if (bucket) bucket.push(ticket);
          else index.set(end, [ticket]);
        }
      }
    }
    const newVisit = (ticket: Ticket, entry: ChartEntry) => ownsDaughterVisit(ticket.row as Window, entry, true);
    for (const [entries, index] of blocks) for (const [end, tickets] of index) {
      for (let i = end - (end & -end); i < end; ++i) {
        const entry = entries[i], left = entry.sign;
        if (!left) continue;
        const first = tickets.find(ticket => newVisit(ticket, entry));
        if (!first) continue;
        (owner(left, first.order, entry.agendaIndex).inverse ??= []).push({ entry, tickets });
      }
    }
    // Earlier support determines the owner's FIFO place even when its
    // original partner was displaced. Consider only live partners, in
    // offer order, and stop as soon as this owner itself is replaced.
    const ordered = Array.from(owners.values()).sort((a, b) => a.order - b.order || a.position - b.position);
    for (const { left, direct, inverse } of ordered) {
      if (retired?.has(left)) continue;
      processing = left;
      if (inverse) {
        for (const { entry, tickets } of inverse) for (const ticket of tickets)
          if (newVisit(ticket, entry) && (ticket.row as Window).fixed.sign) direct.push(ticket);
        direct.sort((a, b) => a.order - b.order);
      }
      const seen = new Set<HpsgSign>();
      const issue = (right: HpsgSign, nominated = false) => {
        if (!retired?.has(left) && !retired?.has(right) && !seen.has(right) &&
            (nominated || !retrieval.advanced?.(left, right))) {
          seen.add(right);
          offer(retrieval, left, right);
        }
      };
      for (let i = 0; i < direct.length && !retired?.has(left); i++) {
        const row = direct[i].row;
        // A window discovers candidate pairs. A nomination already owns
        // this specific request, including one deferred by lexical closure.
        if ("right" in row) issue(row.right, true);
        else if (row.onLeft) {
          if (row.fixed.sign) issue(row.fixed.sign);
        } else {
          const cursors: DaughterCursor<TContext>[] = [];
          for (;;) {
            const part = direct[i].row;
            if (!("fixed" in part) || part.onLeft || part.fixed !== row.fixed) break;
            cursors.push({ retrieval, entries: part.entries, index: 0, limit: part.limit,
              issued: part.issued, origins: part.origins });
            if (++i === direct.length) break;
          }
          i--;
          mergeDaughterPostings(cursors, row.fixed, left, false, (_rule, _left, right) => issue(right));
        }
      }
    }
  }

  // A selected daughter has an explicit consumer. Resolve that request
  // before extending any unrelated interval. Otherwise support the shortest
  // unfinished layer together. Its equal-width spans cannot be proper
  // daughters of one another. Every new parent returns to the live agenda.
  function continueInterval(): void {
    for (let next = demanded.first(); next; next = demanded.first()) {
      if (next.request.owner.current.sign) {
        supportInterval(held.get(next.key)!);
        return;
      }
      refreshDemand(next.key);
    }
    const width = widths.first();
    if (width === undefined) return;
    do {
      const next = widthLayers.get(width)?.first;
      if (!next) return;
      supportInterval(next);
    } while (recordingOrder);
  }

  function supportInterval(next: Interval): void {
    const key = next.start * spanStride + next.end;
    held.delete(key);
    demanded.delete(key);
    const width = next.end - next.start;
    const layer = widthLayers.get(width)!;
    layer.delete(next);
    if (!layer.first) {
      widthLayers.delete(width);
      widths.delete(width);
    }
    publishAdmission("requestedInterval", requestedInterval, requestedInterval = next);
    // Production order at one visit is determined first by its earliest
    // eligible partner, then by declaration. The first partner can have
    // been replaced since this prefix was issued.
    const rows = Array.from(next.rules);
    if (rows.length > 1) rows.sort(([a, x], [b, y]) => {
      const left = x[0], right = y[0];
      if (!("fixed" in left) || !("fixed" in right) ||
          left.fixed !== right.fixed || left.onLeft !== right.onLeft) return 0;
      return left.first - right.first || a.ordinal - b.ordinal;
    });
    for (const [retrieval, requests] of rows) resume(retrieval, requests);
    publishAdmission("requestedInterval", requestedInterval, requestedInterval = undefined);
  }

  // A request can encounter an already retained equivalent. Its actual
  // result is that chart slot even when no new agenda entry is appended.
  let lexicalSlot: number | undefined;
  const prepareEnqueue = (
    type: HpsgType, start: number, end: number, synsem: HpsgSynsem,
    consumedTokenCount: number, score: number, evidenceCount: number,
    traits: HpsgMotherTraits, nativeRelations?: HpsgInstructionRelationView,
    observed?: HpsgFeatureValue, source = 0
  ): ChartAdmission | undefined => {
    if (end > limit || start < 0 || end <= start) return undefined;
    const isPhrase = type === "phrase-sign" || HPSG_TYPE_SYSTEM.isSubtype(type, "phrase-sign");
    const phraseSpan = isPhrase ? start * spanStride + end : -1;
    const key = isPhrase ? "" : `${type}|${start}|${end}`;
    const cell = isPhrase
      ? (flatPhraseCells ? flatPhraseCells[phraseSpan] : phraseCellsMap!.get(phraseSpan))
      : cells.get(key);
    const flat = Array.isArray(cell);
    const indexed = flat ? undefined : cell;
    let hash = indexed ? meaningHashes.typedHash(type, traits, meaningHashes.chartPartition(synsem)) : 0;
    const section = indexed?.get(hash);
    const refined = Array.isArray(section) ? undefined : section;
    if (refined) hash = meaningHashes.packingHash(synsem, nativeRelations) ^ source;
    const bucket = flat ? cell : Array.isArray(section) ? section : refined?.get(hash);
    let slot = signs.length;
    let replacement = -1;
    if (bucket) {
      // Only equal typed meanings can replace one another, including in
      // indexed cells where different meanings may have the same hash.
      for (let index = 0; index < bucket.length; index++) {
        const existing = bucket[index], existingSign = existing.sign;
        if (!existingSign || !meaningHashes.sameTraits(existingSign, type, traits) ||
            projectedFeatures && !equalFeatureGraphs(projectedFeatures(existingSign), observed) ||
            !meaningHashes.equal(existingSign.synsem, synsem, nativeRelations) ||
            meaningHashes.signSource(existingSign) !== source) continue;
        if (!isBetterDerivation(type, synsem, consumedTokenCount, score, evidenceCount, existingSign)) {
          lexicalSlot = existing.slot;
          return undefined;
        }
        slot = existing.slot;
        replacement = index;
        break;
      }
    }

    return { phraseSpan, key, flat, indexed, refined, hash, bucket, slot, replacement };
  };

  let lexicalCuts: Pick<DaughterDemand<ChartEntry, unknown>, "replaceLeaf"> | undefined;
  const enqueue = (sign: HpsgSign, prepared?: ChartAdmission, created?: AgendaOrder): void => {
    const admission = prepared ?? prepareEnqueue(sign.type, sign.span.start, sign.span.end, sign.synsem,
      consumedCount(sign), sign.score, evidenceLength(sign), sign, undefined, projectedFeatures?.(sign),
      meaningHashes.signSource(sign));
    if (!admission) return;
    const { phraseSpan, key, flat, indexed, refined, hash, bucket, slot, replacement } = admission;
    if (recordingOrder) {
      created ??= { kind: "lexical", index: lexicalOrder++ };
      if (lastOrder && compareAgendaOrder(created, lastOrder) < 0)
        throw new Error("Declared derivation order disagrees with the native agenda");
      lastOrder = created;
      orders.set(sign, { created, first: replacement >= 0 ? orders.get(signs[slot])!.first : created });
    }
    // A preferred duplicate replaces the incumbent only after its feature
    // structure and complete derivation have actually been materialized.
    const existing = replacement >= 0 ? bucket![replacement] : undefined;
    if (existing) {
      if (cuts || exteriorStarts) (earlier ??= new WeakMap()).set(existing, {
        sign: signs[slot], position: existing.agendaIndex, withdrawn: agendaCursor, live: true
      });
      if (held.size || pendingSupport || cuts || exteriorStarts) (retired ??= new WeakSet()).add(signs[slot]);
      // Only preceding turns have finished for every selected rule.
      if (agendaCursor) existing.withdrawnAt = agendaCursor - 1;
      existing.slot = -1;
      const retiredSign = existing.sign;
      existing.sign = undefined;
      if (liveObservations.needsPropertyPublication()) writeProperty(existing, "sign", retiredSign, undefined);
      retireDaughter(existing);
      withdrawOffers(existing);
      generation++;
    }
    const entry: ChartEntry = {
      sign, slot, agendaIndex: agenda.length, leftVisitedUntil: 0, rightVisitedUntil: 0
    };
    let transferred = false;
    if (fullSlots) {
      const before = replacement >= 0 && consumedCount(signs[slot]) >= limit;
      const after = consumedCount(sign) >= limit;
      // Even a blocked full sign participates in native competition.
      // A shorter leaf can move under an unchanged cut and rank proof.
      if (closed && slot < closed.through()) {
        transferred = !before && !after && closed.replaceBlocked?.(signs[slot], sign) === true;
        if (!transferred) closed = undefined;
      }
      if (before && !closedRoot(signs[slot], limit)) openFull--;
      if (after && !closedRoot(sign, limit)) openFull++;
      if (before !== after) {
        if (after) fullSlots.add(slot);
        else fullSlots.delete(slot);
        if (after && slot === signs.length) orderedFull?.push(slot);
        else orderedFull = undefined;
      }
    }
    if (replacement >= 0 && !transferred) lexicalCuts?.replaceLeaf(signs[slot], sign);
    const previous = signs[slot];
    signs[slot] = sign;
    // The chart owns this exact publication. Queue its source mutation before
    // the next forest read; no source-prefix comparison reconstructs it.
    if (deductions?.graph) {
      demand?.publishNative(previous, sign, slot);
      deductions.graph.nativeChanged(previous, sign, slot);
    }
    lexicalSlot = slot;
    if (!bucket) {
      if (refined) refined.set(hash, [entry]);
      else if (indexed) indexed.set(hash, [entry]);
      else if (phraseSpan >= 0) {
        if (flatPhraseCells) flatPhraseCells[phraseSpan] = [entry];
        else phraseCellsMap!.set(phraseSpan, [entry]);
      } else cells.set(key, [entry]);
    } else if (replacement >= 0) {
      bucket[replacement] = entry;
    } else {
      bucket.push(entry);
      // Lists can have independent width even in a small cell. Route
      // competing list support as soon as it appears.
      if (flat && (bucket.length === INDEX_WIDTH || sign.siteTokenIndices || sign.warnings)) {
        promoteBucketToHash(bucket, meaningHashes, phraseSpan, flatPhraseCells, phraseCellsMap, cells, key);
      } else if (indexed && !refined) {
        // The section now has two distinct readings. Further lookups
        // discriminate by the full native hash within that section.
        indexed.set(hash, groupMeanings(bucket, meaningHashes, true));
      }
    }
    if (!exposedDaughter || exposedDaughter(sign.span.start, sign.span.end)) postings?.publish(sign, entry);
    agenda.push(entry);
    publishRow(byStart, sign.span.start, entry);
    publishRow(byEnd, sign.span.end, entry);
    if (existing) {
      const heads = headsByEntry.get(existing);
      if (heads) {
        headsByEntry.delete(existing);
        for (const head of heads) {
          const item = head.item, side = item.lhs!;
          let next = side.live(existing, agendaCursor);
          if (!next && head.registered) {
            // The new entry itself may support the same port. Publish
            // in FIFO order before deciding to withdraw its requests.
            side.publish(byStart[sign.span.start]!, candidate =>
              typeMatches(candidate.type, item.rule.left) && (!item.left || item.left(candidate)));
            next = side.live(existing, agenda.length);
          }
          if (next) {
            head.current = next;
            // This turn may already have collected the old owner.
            if (next.agendaIndex >= agendaCursor && processing && !processingPhase)
              head.defer(processing.span.start * spanStride + processing.span.end);
            attach(head);
          } else if (processingPhase && head.settled && existing.agendaIndex < agendaCursor - 1) {
            head.dormant = true;
            dormantHeads.set(side.state(existing), head);
          } else discard(head);
        }
      }
    }
  };

  const admitLexeme = (sign: HpsgSign): void => {
    enqueue(sign);
    if (lexicalClosure?.bindArguments &&
        lexicalClosure.requestsArgumentBinding?.(sign, byEnd[sign.span.start]?.[0].sign?.type) &&
        agenda[agenda.length - 1]?.sign === sign)
      (argumentsToBind ??= []).push(agenda[agenda.length - 1]);
    const syntax = sign.synsem.cont.eventSyntax;
    if (syntax?.kind === "modifier" && !syntax.article && lexicalClosure &&
        agenda.length && agenda[agenda.length - 1].sign === sign)
      (modifiers ??= []).push(agenda[agenda.length - 1]);
    if (lexicalCoverage && coversTokens(sign))
      for (const token of sign.consumedTokenIndices) lexicalCoverage[token] = 1;
  };

  // Signed lexical coverage limits the rows this agenda has to publish.
  // It is a property of this inventory, not an alternate root executor.
  if (inventory) {
    const origins = limit ? inventory.read(0) : [];
    const first = origins[0]?.sign;
    if (first && (first.synsem.head.method || first.synsem.head.dose) && inventory.cover(first, origins)) {
      for (let i = 1; i < limit; i++) inventory.rows[i] ??= [];
    }
  }
  const competingGrammar = options.bestOnly && projectRootRanks ? lexicalClosure?.competingGrammar?.(context, grammar) : undefined;
  let connected: LocalChartDomains | undefined;
  for (let index = 0; index < limit; index++) {
    const existing = connected ? inventory?.rows[index] : inventory?.read(index);
    if (existing) {
      for (const entry of existing) admitLexeme(entry.sign);
    } else if (!connected) {
      for (const rule of grammar.lexicalRules)
        for (const sign of rule.match(context, index)) admitLexeme(sign);
    }
    if (!index && !competingGrammar && inventory && lexicalClosure?.connectedLexicon && byStart[0]?.[0].sign) {
      const first = byStart[0][0].sign;
      connected = lexicalClosure.connectedLexicon(context, first, () => {
        const origins = byStart[0]!;
        if (!inventory.cover(first, origins)) return;
        const starts = inventory.rows.slice();
        starts[0] = origins.map(entry => ({ sign: entry.sign!, agendaIndex: entry.agendaIndex }));
        return starts;
      });
    }
  }
  lexicalClosure?.observeLexicalInventory?.(context, byStart);
  const argumentsBound = argumentsToBind && lexicalClosure!.bindArguments!(context,
    argumentsToBind, byStart, byEnd, grammar, () => generation);
  // Native constraint edges retain correlated support independently of
  // a rank bound. Rank eligibility only selects the stopping strategy;
  // a declined bound must not restore concrete history multiplication.
  for (const rule of grammar.phraseRules) {
    if (rule.restricted?.nativeConstraintEdges?.(context)) stagedRules.add(rule);
    if (!observe && !argumentsBound?.domains && !argumentsBound?.observed && rule.restricted?.ranking &&
        rule.restricted.ranking.memberFeatures(context, signs) !== undefined) {
      rankedRules.add(rule);
      stagedRules.add(rule);
    }
  }
  rankedStaging = rankedRules.size > 0;
  recordingOrder = stagedRules.size > 0;
  if (recordingOrder) for (let index = 0; index < grammar.phraseRules.length; index++)
    rulePositions.set(grammar.phraseRules[index], index);

  // An open directive or opaque nominal/modifier has no selected governor yet
  // and does not close its source. The partial construction may retain that
  // source as unconsumed evidence; a closed lexical daughter prevents a gap.
  if (lexicalCoverage) {
    lexicalClosure?.closedCoverage?.(context, byStart, lexicalCoverage);
    populateUnparsedGaps(lexicalCoverage, limit, nextAfterUnparsed, beforeUnparsed);
  }

  // One synchronous pending insertion reuses the exact packing decision. It
  // holds no second meaning index and is discarded if materialization fails.
  let pendingAdmission: ChartAdmission | undefined;
  const contiguousSource = options.bestOnly && projectRootRanks && !beforeUnparsed.size && !nextAfterUnparsed.size;
  const proposal = options.bestOnly && projectRootRanks && lexicalClosure?.resolve
    ? connected ?? (contiguousSource && argumentsBound?.domains?.closedReadings ? argumentsBound.domains :
        lexicalClosure.independentMembers?.(context, byStart, competingGrammar ?? grammar, !contiguousSource,
          sign => { if (closedRoot(sign, limit)) enqueue(sign); })) : undefined;
  const prepared = competingGrammar ? undefined : proposal;
  if (competingGrammar && proposal) {
    // Positive native deductions remain candidates, not proof of a winner
    // against added productions. Keep every ordinary daughter in play.
    if ("span" in proposal) {
      if (closedRoot(proposal, limit)) enqueue(proposal);
    } else if (!("observed" in proposal)) {
      const readings = proposal.provisional?.independentReadings ?? proposal.closedReadings;
      if (readings) for (const sign of readings)
        if (closedRoot(sign, limit) && proposal.owns(sign)) enqueue(sign);
    }
  }
  if (prepared && "span" in prepared && closedRoot(prepared, limit)) return { best: prepared };
  // Unrecognized exterior tokens cannot supply a daughter. When the
  // ordinary closed production exhausts all lexical positions, retain
  // its original span and leave those tokens unconsumed. Any candidate
  // starting earlier or ending later still requires the ranked agenda.
  if (prepared && "provisional" in prepared && prepared.provisional?.closedInterval) {
    const root = prepared.provisional.signs[0];
    let first = 0, last = limit;
    while (first < root.span.start && !byStart[first]?.length) first++;
    while (last > root.span.end && !byEnd[last]?.length) last--;
    if (first === root.span.start && last === root.span.end &&
        closedSelection(root) && completeCoverage(root) && prepared.owns(root)) return { best: root };
  }
  // A resumed selection can change its competitors and ownership rules.
  // Only the native signs' intrinsic rank inputs survive those changes.
  const intrinsicRanks = projectRootRanks && !observe;
  const featureCount = intrinsicRanks ? selectionFeatures() : countSynsemFeatures;
  const nativeCoverage = intrinsicRanks ? new WeakMap<HpsgSign, number>() : undefined;
  let projectedSource: ReturnType<typeof clinicalSourceProjection> | undefined;
  if (prepared && "closedReadings" in prepared && prepared.closedReadings) {
    const result = selectBest(prepared, true, prepared.closedReadings);
    if (result.best && prepared.owns(result.best)) return result;
  }
  // A selected weekday partition owns the full ordered Time list and
  // verifies its signed Method and Amount. Its first position alone
  // cannot substitute for that shared measured argument.
  const rankedPartition = prepared && "rankedPartition" in prepared && prepared.rankedPartition;
  // A native root cannot settle the daughter requests of another reachable
  // production. It may only hide source rows under the registered grammar
  // whose full dependency inventory its closure proves.
  const retainsDeductions = options.bestOnly && projectRootRanks
    ? lexicalClosure?.retainsDeductions?.(context, grammar) : undefined;
  const factors = !rankedPartition && options.bestOnly && projectRootRanks && retainsDeductions !== false ? lexicalClosure?.daughterFactors?.(context, factorView(byStart),
    prepared && "partition" in prepared ? prepared.partition : undefined) : undefined;
  // The native grammar may already have joined these exact daughters.
  // Keep their local domain and its ownership check instead of requesting
  // them again after projection has split a recipient into separate views.
  const operands = prepared && "provisional" in prepared ? prepared.provisional : undefined;
  // A ranked scope supplies its own operands only when its actual
  // roots witness the complete attachment. A rank bound alone still
  // needs ordinary daughter selection.
  const supplied = operands && (!operands.fixedRankProducer || operands.rankBasis && !operands.boundsOnly) &&
    factors?.suppliedBy?.(operands.signs);
  if (supplied && operands.independentReadings && prepared && "provisional" in prepared) {
    const readings = operands.independentReadings;
    const selected = readings.length === 1 ? readings[0] : uniqueIndependentMaximum(readings, limit);
    if (selected && closedRoot(selected, limit) && prepared.owns(selected)) return { best: selected };
  }
  const demand = !supplied && factors?.dependencies.length
    ? new DaughterDemand<ChartEntry, { retrieval: Retrieval; until: number; issued: number }>(factors,
      (target, key, before, after) => context.writeLiveProperty?.(target, key, before, after)) : undefined;
  if (factors?.lexical?.length) lexicalCuts = demand;
  // An independent product gates intervals within its own operands.
  // Signed arguments still decide which daughter projections are live.
  const localProduct = prepared && "completeProduct" in prepared && prepared.completeProduct && !prepared.provisional;
  const scopedDemand = demand && !factors?.localArguments && !localProduct;
  const localMembers = !scopedDemand && prepared && !("span" in prepared) ? prepared : undefined;
  const independent = localMembers && !("observed" in localMembers) ? localMembers : undefined;
  const observer = localMembers && "observed" in localMembers ? localMembers.observed : undefined;
  const stagedScope: LocalChartDomains | undefined = !scopedDemand && !observer && contiguousSource && (rankedStaging && !independent || !lexicalClosure?.resolve)
    ? lexicalClosure?.stagedDirectiveDomains?.(context, byStart) : undefined;
  // When the grammar already requires a local Action and its selected
  // complement, let the ordinary agenda validate both before widening.
  // A staged consumer retains its forest unless the grammar proves
  // a shared argument requiring ordinary daughter selection.
  const nativeDomains = !scopedDemand && contiguousSource && lexicalClosure?.resolve && retainsDeductions;
  const stagedArguments = nativeDomains && rankedStaging && !independent;
  let incident = stagedArguments
    ? lexicalClosure?.incidentDomains?.(context, byStart, stagedScope ? "staged" : undefined) : undefined;
  // The signed postings take over daughter admission. A complete rank
  // witness still belongs to the staged producer, even when that producer
  // no longer controls the chart. Keep its actual recipient check only.
  const evidence = scopedDemand && prepared && "provisional" in prepared && prepared.provisional?.fixedRankProducer
    ? { provisional: prepared.provisional, owns: (root: HpsgSign, observe?: HpsgMotherAcceptance["observeLive"]) => prepared.owns(root, observe) } : undefined;
  const projection = (independent ?? evidence)?.provisional;
  const fixedProducer = projection?.fixedRankProducer;
  const localRankHeads = projection?.localRankHeads;
  if (!rankedStaging && fixedProducer && !observe && !observer && !incident && localRankHeads?.size) {
    // This inventory only licenses ranking. The ordinary chart and the
    // staged producer still see every actual lexical and native sign.
    const rankInventory = signs.filter(sign => !localRankHeads.has(sign));
    const producer = grammar.phraseRules.find(rule => rule.id === fixedProducer);
    if (producer && producer.restricted?.ranking?.memberFeatures(context, rankInventory) !== undefined) {
      rankedRules.add(producer);
      stagedRules.add(producer);
      rankedStaging = true;
      recordingOrder = true;
      for (let i = 0; i < grammar.phraseRules.length; i++) rulePositions.set(grammar.phraseRules[i], i);
    }
  }
  const hasFixedRank = rankedRules.size === 1 && !!fixedProducer &&
    rankedRules.values().next().value!.id === fixedProducer;
  if (independent && !hasFixedRank || observer || incident) {
    rankedRules.clear();
    rankedStaging = false;
    // A local ownership proof may decline the rank strategy. Its native
    // family still owns every correlated edge and actual support.
    for (const rule of stagedRules)
      if (!rule.restricted?.nativeConstraintEdges?.(context)) stagedRules.delete(rule);
    recordingOrder = stagedRules.size > 0;
  }
  const resolve = !rankedStaging && !beforeUnparsed.size && !nextAfterUnparsed.size ? lexicalClosure?.resolve : undefined;
  const lexicalDomains: LocalChartDomains | undefined = independent ?? (!scopedDemand && contiguousSource
    ? resolve ? argumentsBound?.domains ?? lexicalClosure?.directiveDomains?.(context, byStart) ??
      // An incident dependency can move the producer to the ordinary
      // agenda. Keep the local ownership proof with its actual operands.
      (incident && stagedScope?.admitsStaged && !stagedScope.provisional && !stagedScope.completeProduct
        ? stagedScope : undefined) : stagedScope
    : undefined);
  const nativeScope = nativeDomains && resolve && !lexicalDomains?.provisional &&
    !lexicalDomains?.completeProduct && !lexicalDomains?.broaden && !lexicalDomains?.fragmentEnd;
  if (!nativeScope) incident = undefined;
  else if (!stagedArguments) incident = lexicalClosure?.incidentDomains?.(context, byStart);
  const goal = nativeScope && argumentsToBind
    ? lexicalClosure?.rankGoal?.(argumentsToBind, byStart, byEnd, limit, context) : undefined;
  // An open modifier cannot certify coverage alone, but may still
  // occur on a complete lexical path. Keep the partial rules and their
  // original gap indices. Only a fully consumed, owned root can close
  // the observed agenda without reopening those deductions.
  const observed = observer ?? (!scopedDemand && !nativeScope && !lexicalDomains && argumentsToBind && options.bestOnly && projectRootRanks &&
    !rankedStaging && lexicalClosure?.resolve && (resolve || completeSpanPaths(limit, byStart, byEnd, ({ sign }) =>
      sign && sign.consumedTokenIndices.length === sign.span.end - sign.span.start ? sign.span : undefined
    ).prefix[limit])
    ? (resolve ? argumentsBound?.observed : undefined) ??
      lexicalClosure.observedGoal?.(context, grammar, argumentsToBind, byStart, byEnd)
    : undefined);
  let issuing = observed;
  let observerScope: LocalChartDomains | undefined;
  // Complete terminal mothers cannot become adjacent operands. Compare
  // the grammar's certified clinical rank first, as in root selection.
  // Source coverage and feature count discriminate only within a rank.
  // Keep all ties, including inferior derivations of an equal meaning
  // whose first slot could still decide the eventual winner.
  const terminalRank = !argumentsBound?.compareRoots && observed?.terminalRank;
  let bestRank = -1, bestOwned = -1, bestFeatures = 0;
  let rank = -1, owned = -1, features = 0;
  const retainOrdinaryDaughters = lexicalDomains?.provisional?.boundsOnly === true;
  let validating = !!lexicalDomains?.provisional && !retainOrdinaryDaughters;
  if (!retainOrdinaryDaughters && lexicalDomains?.provisional)
    for (const sign of lexicalDomains.provisional.signs) enqueue(sign);
  lexicalClosure?.prepare?.(context, agenda.length, start => byStart[start]);
  const dependencyCut = options.bestOnly && !grammar.observedFeatureStructure
    ? lexicalClosure?.nativeDependencyCut?.(context, grammar, byStart) : undefined;
  if (dependencyCut?.sealed?.constituents) {
    // Only a fully discharged argument has no remaining ordinary daughter
    // interface inside it. Keep all lexical evidence and agenda positions.
    exposedDaughter = dependencyCut.sealed.admits;
    for (const sign of dependencyCut.sealed.constituents) enqueue(sign);
  }

  let forestRelations: ForestDaughterRelations<TContext> | undefined;
  if (!postings) {
    // A native family can classify only completed local daughters.
    // Keep its ordinary postings until those actual operands are known;
    // unclassified local deductions still build their native supports.
    // A legacy terminal family without a seed needs only its forest plan.
    const active = !stagedRules.size ? grammar.phraseRules : grammar.phraseRules.filter(rule => {
      if (!stagedRules.has(rule) || rule.restricted!.seed ||
          rule.restricted!.nativeConstraintEdges?.(context)) return true;
      (forestRelations ??= new Map()).set(rule,
        compileDaughterPlan(rule, context, rule.acrossUnparsed ? nextAfterUnparsed : undefined));
      return false;
    });
    postings = daughterPostings(active, byStart, byEnd, projectRootRanks);
    // A replacement retired during packing has no remaining incidence.
    for (const entry of agenda) if (entry.sign && (!exposedDaughter ||
        exposedDaughter(entry.sign.span.start, entry.sign.span.end))) postings.publish(entry.sign, entry);
  }
  const { postedRules, daughterRetrievals, selectedRules, matchingDaughterRules, activate: activateDaughter } = postings;
  // Compile after lexical coverage has fixed the gap relation. Selected
  // requests, local nominations and ordinary neighbors share one binding.
  const joins = new Map<HpsgPhraseRule<TContext>, DaughterRelationIndex<ChartEntry>>();
  const completed = new WeakSet<object>();
  function indexFor(item: Retrieval): DaughterRelationIndex<ChartEntry> {
    const existing = joins.get(item.rule);
    if (existing) return existing;
    const rule = item.rule;
    let plan = compileDaughterPlan(rule, context, rule.acrossUnparsed ? nextAfterUnparsed : undefined, item.alternatives);
    // A signed lexical obligation distinguishes otherwise equal ports.
    // Include it before either side is packed, even while it is dormant.
    if (demand && !rule.selectedDaughters && plan.ports) {
      const ports = plan.ports;
      const terms = new WeakMap<object, WeakMap<object, object>>();
      // Activation gates constrain support. Only the grammar can
      // certify a smaller observation for a pure semantic deduction.
      const meaning = ports.meaning;
      const original = meaning && new WeakMap<object, object>();
      const refine = (port: object, term?: object): object => {
        if (!term) return port;
        let row = terms.get(port);
        if (!row) terms.set(port, row = new WeakMap());
        let key = row.get(term);
        if (!key) {
          row.set(term, key = {});
          original?.set(key, port);
        }
        return key;
      };
      // Native values must see this receiving plan's same signed refinement.
      // Bind both observers before any source can enter its semantic cache.
      const sourcePort = ports.source, sourceFactor = factors!.source;
      if (sourcePort && !sourceFactor)
        throw new TypeError("Missing native signed-factor observer");
      plan = { ...plan, ports: {
        meaning: meaning && (port => meaning(original!.get(port) ?? port)),
        left: sign => refine(ports.left(sign), factors!.project(sign)?.left),
        right: sign => refine(ports.right(sign), factors!.project(sign)?.right),
        source: sourcePort && ((payload, left) => {
          const port = ports.source!(payload, left);
          const position = factors!.source!(payload);
          return refine(port, left ? position?.left : position?.right);
        })
      } };
    }
    // Ordinary current-query receivers use this same bound relation.
    // They do not become restricted source families merely by observing one.
    if (stagedRules.has(rule) || plan.currentQuery) (forestRelations ??= new Map()).set(rule, plan);
    const index = new DaughterRelationIndex<ChartEntry>(plan);
    let priorities: DaughterRelationIndex<EarlierNomination> | undefined;
    item.precedence = () => priorities ??= new DaughterRelationIndex<EarlierNomination>(plan);
    item.lhs = new DaughterPublication(index, true);
    item.rhs = new DaughterPublication(index, false);
    joins.set(rule, index);
    return index;
  }
  // A forest may have its first actual pair before any ordinary neighbor.
  // Bind its declared ordinary receivers before those source cells arrive.
  if (stagedRules.size) for (const item of daughterRetrievals.concat(selectedRules))
    if (stagedRules.has(item.rule) || item.rule.currentQuery) indexFor(item);
  let offeredMother = false;
  const makeAcceptance = (): HpsgMotherAcceptance => {
    if (observe) return () => true;
    const accept: HpsgMotherAcceptance = (type, start, end, synsem, consumed, score, evidence, relations, support, traits) => {
      offeredMother = true;
      accept.observeLive?.(() => requestedInterval, currentPair, "requestedInterval");
      if (!requestedInterval) {
        accept.observeLive?.(() => domains, currentPair, "domains");
        if (domains?.admitsMother && consumed === end - start &&
            !domains.admitsMother(type, start, end, synsem, score, evidence)) {
          delayedMother = true;
          return false;
        }
      }
      if (terminalRank) accept.observeLive?.(() => issuing, currentPair, "issuing");
      if (terminalRank && issuing && !start && end === limit && consumed === limit && type === "utterance-phrase") {
        const value = terminalRank(synsem);
        if (value !== undefined) {
          if (value < bestRank) return false;
          rank = value;
          const candidate = { synsem };
          owned = sourceLength(ownedClinicalSourceRanges(candidate), context.tokens);
          if (rank === bestRank && owned < bestOwned) return false;
          features = countSynsemFeatures(candidate);
          if (rank === bestRank && owned === bestOwned && features < bestFeatures) return false;
        }
      }
      // External rules may leave observations to their returned sign.
      if (!traits || !support && consumed !== end - start) return true;
      pendingAdmission = prepareEnqueue(type, start, end, synsem, consumed, score, evidence, traits, relations,
        undefined, meaningHashes.source(start, end, support));
      return pendingAdmission !== undefined;
    };
    return Object.assign(accept, { nativeInstructionRelations: true as const, improvesKnown: isBetterDerivation,
      resolvesLocalJoins: resolve ? true as const : undefined });
  };
  const acceptMother = Object.assign(makeAcceptance(), {
    observeLive: undefined as HpsgMotherAcceptance["observeLive"]
  });
  // An exhaustive caller observes insertion order, including an earlier
  // weak occupant of a slot later won by a stronger derivation. An
  // exterior check can leave a hole in that order. Settle the preceding
  // interval before publishing the next productive deduction. If the
  // chart changed, only this in-flight admission needs a new comparison.
  // Native selection has no such observation and keeps its demand order.
  function settleEarlier(): boolean {
    if (pendingSupport) publishSupport();
    const before = agenda.length, owner = processing;
    for (const interval of held.values()) {
      supportInterval(interval);
      if (agenda.length !== before) break;
    }
    processing = owner;
    return agenda.length !== before;
  }
  // Both ordinary seed delivery and selected edge realization need this
  // current chart predicate. Its result is never an immutable deduction.
  const stagedSpan = { source: undefined as ForestSpanAdmission | undefined };
  function bindStagedSpan(source: ForestSpanAdmission | undefined): void {
    const previous = stagedSpan.source;
    stagedSpan.source = source;
    writeProperty(stagedSpan, "source", previous, source);
  }
  function admitsStagedSpan(start: number, end: number, observe?: HpsgMotherAcceptance["observeLive"]): boolean {
    observe?.(() => stagedSpan.source, stagedSpan, "source");
    return stagedSpan.source?.(start, end, observe) !== false;
  }
  function unrestrictedStagedSpan(): boolean {
    return !stagedSpan.source || stagedSpan.source.unrestricted?.() === true;
  }
  // A sealed source refuses this exact pair for its entire lifetime. Only
  // a live outside/domain refusal can gain support from an interval release.
  function admitsSealedPair(rule: HpsgPhraseRule<TContext>, left: HpsgSign | NativeUnificationSource,
    right: HpsgSign | NativeUnificationSource): boolean {
    const sealed = dependencyCut?.sealed;
    return sealed?.admitsOperands?.(left, right) !== false &&
      sealed?.admitsOperation?.(rule, left.span.start, left.span.end, right.span.end) !== false;
  }
  const admitDaughters = (rule: HpsgPhraseRule<TContext>, left: HpsgSign, right: HpsgSign,
    acceptance: HpsgMotherAcceptance, staged = false): boolean => {
    if (staged && !admitsStagedSpan(left.span.start, right.span.end, acceptance.observeLive)) return false;
    // The forest evaluates native admission outside an ordinary interval release.
    // Its existing acceptance provenance does not subscribe to that temporary override.
    if (!acceptance.sharedDaughterDemand)
      acceptance.observeLive?.(() => requestedInterval, currentPair, "requestedInterval");
    if (requestedInterval) return true;
    acceptance.observeLive?.(() => issuing, currentPair, "issuing");
    if (issuing && !issuing.admits(rule, left, right)) return false;
    acceptance.observeLive?.(() => domains, currentPair, "domains");
    if (domains && left.span.end === right.span.start && ((staged
      ? domains.admitsStaged?.(left.span.start, right.span.end, acceptance.observeLive) === false
      : !domains.admits(left.span.start, right.span.end, acceptance.observeLive)) ||
      domains.admitsDaughters?.(left, right, byStart, acceptance.observeLive) === false)) return false;
    acceptance.observeLive?.(() => paths, currentPair, "paths");
    if (paths && !rule.selectedDaughters && (!paths.prefix[left.span.start] || !paths.suffix[right.span.end])) return false;
    if (rule.outside) {
      acceptance.observeLive?.(() => outside, currentPair, "outside");
      if (outside?.get(rule)?.(left, right, acceptance) === false) return false;
    }
    return true;
  };
  function nativeDomainDaughters(domain: LocalChartDomains | undefined,
    left: HpsgSign | NativeUnificationSource, right: HpsgSign | NativeUnificationSource,
    inventory: readonly (readonly LiveDaughter[] | undefined)[], observe?: HpsgMotherAcceptance["observeLive"]): boolean {
    const admits = domain?.admitsDaughters;
    if (!admits) return true;
    if ("synsem" in left && "synsem" in right) return admits.call(domain, left, right, inventory, observe);
    if (!admits.native) throw new TypeError("Missing original native domain daughter observation");
    return admits.native.call(domain, left, right, inventory, observe);
  }
  function observeSpan(rule: HpsgPhraseRule<TContext>, owner: object, start: number, end: number,
    changedSpan: () => void) {
    const record = observeRule(rule, owner);
    const unsubscribe = record.onChange(changedSpan);
    return {
      read: () => record.run(() => admitsStagedSpan(start, end, acceptMother.observeLive), acceptMother),
      close() { unsubscribe(); record.close(); }
    };
  }
  // The original callable also owns these captured admission slots. Its
  // hoisted identity exists before every initial or resumed publication.
  function currentPair(rule: HpsgPhraseRule<TContext>, left: HpsgSign, right: HpsgSign,
    acceptance: HpsgMotherAcceptance): boolean {
    return canCombine(rule, left, right) && admitsSealedPair(rule, left, right) &&
      admitDaughters(rule, left, right, acceptance, true) &&
      (!rule.dominated || !!observe || rankedRules.has(rule) || !rule.dominated(context, left, right, acceptance));
  }
  Object.assign(currentPair, {
    native(rule: HpsgPhraseRule<TContext>, left: NativeUnificationSource, right: NativeUnificationSource,
      acceptance: HpsgMotherAcceptance): boolean {
      if (left.nativeSign && right.nativeSign) return currentPair(rule, left.nativeSign, right.nativeSign, acceptance);
      if (!canCombine(rule, left, right) || !admitsSealedPair(rule, left, right) ||
          !admitsStagedSpan(left.span.start, right.span.end, acceptance.observeLive)) return false;
      const leftDaughter = left.nativeSign ?? left;
      const rightDaughter = right.nativeSign ?? right;
      // Keep the same live predicates and their short-circuit order. A dense
      // Sign is not needed for the original type and source-boundary reads.
      if (!acceptance.sharedDaughterDemand)
        acceptance.observeLive?.(() => requestedInterval, currentPair, "requestedInterval");
      if (!requestedInterval) {
        acceptance.observeLive?.(() => issuing, currentPair, "issuing");
        if (issuing) {
          if (!issuing.admits.native) throw new TypeError("Missing original native issuing observation");
          if (!issuing.admits.native.call(issuing, rule, leftDaughter, rightDaughter)) return false;
        }
        acceptance.observeLive?.(() => domains, currentPair, "domains");
        if (domains && left.span.end === right.span.start &&
            (domains.admitsStaged?.(left.span.start, right.span.end, acceptance.observeLive) === false ||
             nativeDomainDaughters(domains, leftDaughter, rightDaughter, byStart, acceptance.observeLive) === false)) return false;
        acceptance.observeLive?.(() => paths, currentPair, "paths");
        if (paths && !rule.selectedDaughters && (!paths.prefix[left.span.start] || !paths.suffix[right.span.end])) return false;
        if (rule.outside) acceptance.observeLive?.(() => outside, currentPair, "outside");
        const accepts = rule.outside && outside?.get(rule);
        if (accepts) {
          if (!accepts.native) throw new TypeError("Missing original native outside observation");
          if (accepts.native(left, right, acceptance) === false) return false;
        }
      }
      if (rule.dominated && !observe && !rankedRules.has(rule)) {
        if (!rule.dominated.native) throw new TypeError("Missing original native dominance observation");
        if (rule.dominated.native.call(rule, context, left, right, acceptance)) return false;
      }
      return true;
    },
    writeLiveProperty: context.writeLiveProperty,
    observe(rule: HpsgPhraseRule<TContext>, work: object, changedWork: () => void) {
      // Ordinary sign-producing Work keeps its original admission lifetime.
      return rule.restricted?.nativePayload ? observeWork(rule, work, changedWork) : undefined;
    },
    bindSpan: bindStagedSpan, observeSpan, observeScope: observeWork,
    unchanged(rule: HpsgPhraseRule<TContext>) {
      // With no live predicate, only the immutable typed pair remains.
      // A later local restriction or active dominance invalidates the proof.
      if (!unrestrictedStagedSpan() || issuing || domains || paths || outside || requestedInterval ||
          rule.dominated && !observe && !rankedRules.has(rule)) return;
      return () => unrestrictedStagedSpan() && !issuing && !domains && !paths && !outside && !requestedInterval &&
        (!rule.dominated || !!observe || rankedRules.has(rule));
    }
  });
  interface ResolverIssuance {
    readonly after: AgendaOrder | undefined;
    serial: number;
    readonly witnesses: WeakMap<HpsgSign, AgendaOrder>;
  }
  type Issuance = "lexical" | ResolverIssuance;
  /** An already admitted release advances both actual publishers, even
   * when the ordinary reader resumes with a previously observed frontier. */
  function releasedOrder(owner: AgendaOrder, partner: AgendaOrder, rule: number, serial: number): AgendaOrder {
    const admitted = lastOrder;
    if (admitted?.kind === "phrase" && admitted.phase === RELEASE_PHASE && admitted.owner === owner)
      return { kind: "phrase", owner, phase: RELEASE_PHASE, partner, rule, serial: Math.max(serial, admitted.serial + 1) };
    const pending = { kind: "phrase", owner, phase: RELEASE_PHASE, partner, rule, serial } as const;
    if (!admitted || compareAgendaOrder(pending, admitted) >= 0) return pending;
    return admitted.kind === "phrase" && admitted.phase === RELEASE_PHASE
      ? { ...pending, owner: admitted.owner, serial: admitted.serial + 1 }
      : { ...pending, owner: admitted };
  }

  const deduceRule = (rule: HpsgPhraseRule<TContext>, left: HpsgSign, right: HpsgSign, issuance?: Issuance) => {
    if (!canCombine(rule, left, right)) return;
    const daughters = joins.get(rule)!;
    const immutable = rule.immutableDaughters && !observe && !stagedRules.has(rule);
    const known = immutable && daughters.deduction(left, right);
    if (known && completed.has(known)) return;
    if (!admitsSealedPair(rule, left, right)) return;
    if (!admitDaughters(rule, left, right, acceptMother)) {
      // A pure exterior pass can also certify unrestricted intervals.
      // Record the earliest skipped end at each start before unifying.
      if (!domains && !paths && outside) {
        const start = left.span.start, end = right.span.end;
        const prior = excludedEnd?.[start];
        if (prior === undefined || end < prior) {
          (excludedEnd ??= [])[start] = end;
          coverage?.exclude(start, end);
        }
      }
      postpone(rule, left, right);
      return;
    }
    if (rule.dominated && !observe && !rankedRules.has(rule) && rule.dominated(context, left, right, acceptMother)) {
      return;
    }
    // Mutable ownership, dominance and outside checks precede the
    // deduction. Only the production can retain a smaller pure step
    // when other parts read the current admitted inventory.
    const deduction = known || daughters.deduction(left, right);
    nominations?.delete(deduction);
    delayedMother = false;
    offeredMother = false;
    pendingAdmission = undefined;
    let combined: HpsgSign | undefined;
    if (recordingOrder && stagedRules.has(rule)) {
      // Local native work belongs to this producer's declared seed.
      // Rank availability cannot license an additional operation.
      combined = rule.restricted!.seed?.(context, left, right, acceptMother);
    } else combined = publishAdmittedChartDaughter(daughters, left, right, acceptMother, deduction);
    if (delayedMother && !combined) postpone(rule, left, right);
    // A published equivalent cannot improve its own chart slot. The
    // only possible replacement of that slot has already beaten it.
    if (immutable && (combined || !offeredMother)) completed.add(deduction);
    const admission = pendingAdmission;
    pendingAdmission = undefined;
    if (combined && !requestedInterval && (held.size || pendingSupport) && !options.bestOnly && rule.admission === "exhaustive" &&
        outside && !domains && !paths && !closedRoot(combined, limit) && !hasClosedRoot(byStart[0], limit) &&
        settleEarlier()) {
      if (retired?.has(left) || retired?.has(right)) return;
      const item = (rule.selectedDaughters ? selectedRules : daughterRetrievals).find(entry => entry.rule === rule)!;
      return offer(item, left, right, issuance);
    }
    if (owned >= 0) {
      // Commit the bound only after feature unification and admission.
      if (combined && admission && closedRoot(combined, limit)) {
        bestRank = rank;
        bestOwned = owned;
        bestFeatures = features;
      }
      owned = -1;
    }
    if (combined) {
      domains?.retainDaughters?.(combined, left, right);
      // An admission consumes only its own chart writes. Earlier table
      // writes keep their original observation and can renew this grant.
      liveObservations.beginPublication();
      if (recordingOrder && typeof issuance === "object") {
        const after = issuance.after;
        const partner = issuance.witnesses.get(right) ?? orders.get(right)?.created;
        if (!after || !partner)
          throw new TypeError("Deferred resolver witness has no actual release or daughter event");
        const created = releasedOrder(after, partner, rulePositions.get(rule)!, issuance.serial++);
        // A selected native witness can survive only in this local proof.
        // Its rejected chart admission does not publish a live source slot.
        issuance.witnesses.set(combined, created);
        enqueue(combined, admission, created);
      } else if (recordingOrder && issuance !== "lexical") {
        const processingOwner = processing!, partner = processingOwner === left ? right : left;
        const owner = releasedAfter ?? orders.get(processingOwner)!.created;
        const partnerOrder = orders.get(partner)!.created, ordinal = rulePositions.get(rule)!;
        enqueue(combined, admission, processingPhase === RELEASE_PHASE
          ? releasedOrder(owner, partnerOrder, ordinal, processingSerial)
          : { kind: "phrase", owner, phase: processingPhase, partner: partnerOrder, rule: ordinal, serial: processingSerial });
      // Lexical closure issues actual native sources before the agenda.
      // Enqueue assigns each accepted source its next lexical event.
      } else enqueue(combined, admission);
    }
    processingSerial++;
    return combined;
  };
  const combineRule = (rule: HpsgPhraseRule<TContext>, left: HpsgSign, right: HpsgSign, issuance?: Issuance) => {
    const records = observedRules.get(rule);
    const record = records?.get(joins.get(rule)!.deduction(left, right));
    return record ? record.run(() => deduceRule(rule, left, right, issuance), acceptMother) : deduceRule(rule, left, right, issuance);
  };
  // Immediate delivery reads only new partners. A renewal with no
  // such partner can only replace support for an outstanding demand.
  // All earlier visits of this state have lost their entire horizons.
  function collect(cursors: DaughterCursor<TContext>[], retrieval: Retrieval, current: ChartEntry,
    currentSign: HpsgSign, neighborsOnLeft: boolean, entries: ChartEntry[], until = agenda.length,
    issued = current.agendaIndex, previous?: number, reserved?: number) {
    const index = indexFor(retrieval);
    if (reserved === undefined && previous !== undefined && !retrieval.rule.selectedDaughters) {
      const side = (neighborsOnLeft ? retrieval.rhs : retrieval.lhs)!;
      const state = side.state(current);
      pendingSupport?.delete(state);
      // Earlier partners can only reappear under a held obligation.
      // Preserve their original source row until the next demand.
      let width = 0, high = entries.length;
      while (width < high) {
        const mid = (width + high) >>> 1;
        if (entries[mid].agendaIndex < previous) width = mid + 1;
        else high = mid;
      }
      if (width && issued === RENEWED_VISIT && (demand || domains || paths || memberEnds)) {
        const turn = demand?.reserve(width) ?? 0, row = entries;
        (pendingSupport ??= new Map()).set(state, () => {
          const live = side.live(current, until);
          if (live?.sign) collect([], retrieval, live, live.sign, neighborsOnLeft,
            width === row.length ? row : row.slice(0, width), until, issued, previous, turn);
        });
      }
      if (width === entries.length) return;
      // A new proof of a still visible port is not a new partner.
      // Consult the full publication before taking the suffix.
      if (width) {
        const peers = (neighborsOnLeft ? retrieval.lhs : retrieval.rhs)!;
        peers.publish(entries);
        const added: ChartEntry[] = [];
        for (let i = width; i < entries.length; ++i) {
          const entry = entries[i];
          if (entry.sign && entry.slot >= 0 && peers.state(entry).current() === entry) added.push(entry);
        }
        if (!added.length) return;
        entries = added;
      }
    }
    // Selected heads were published at their own visits. Re-publishing
    // their subscriptions would incorrectly give a port a second proof.
    const owners = neighborsOnLeft && retrieval.rule.selectedDaughters;
    const since = retrieval.rule.selectedDaughters &&
      (owners ? retrieval.rhs : retrieval.lhs)!.frontier(current).previous;
    if (owners && since) {
      // Earlier subscriptions normally precede this argument's frontier.
      // Only an interrupted binding can still need that same argument.
      const pending = retrieval.rhs!.outstanding(current);
      if (pending?.size) {
        const ready: ChartEntry[] = [];
        for (const state of pending) {
          const proof = state.current();
          const head = proof && headsByEntry.get(proof)?.find(value => value.item === retrieval);
          if (!head || head.issued(currentSign.span.start * spanStride + currentSign.span.end) >= since)
            pending.delete(state);
          else if (head.agendaIndex < current.agendaIndex) ready.push(head.current);
          else head.defer(currentSign.span.start * spanStride + currentSign.span.end);
        }
        if (ready.length) {
          ready.sort((a, b) => a.agendaIndex - b.agendaIndex);
          projectWindow(cursors, current, currentSign, true, retrieval, ready, ready.length, until, issued);
        }
      }
    }
    if (since && selectedOrder(entries[entries.length - 1]) < since) return;
    if (!owners) (neighborsOnLeft ? retrieval.lhs : retrieval.rhs)!.publish(entries);
    const admit = (group: ChartEntry[]) => {
      // Keep the complete posting for classification. Cutting the raw
      // row first could expose another proof of an already visited port.
      if (since) {
        let lo = 0, hi = group.length;
        while (lo < hi) {
          const mid = (lo + hi) >>> 1;
          if (selectedOrder(group[mid]) < since) lo = mid + 1;
          else hi = mid;
        }
        if (lo === group.length) return;
        if (lo) group = group.slice(lo);
      }
      if (owners) {
        // Freeze the current owners before any one construction can
        // retire another. Transfer can change order within one group.
        group = group.map(entry => {
          if (!(entry instanceof Membership)) return entry;
          if (!entry.sign) retireDaughter(entry);
          else if (entry.agendaIndex > current.agendaIndex) entry.owner.defer(entry.interval);
          return entry.owner.current;
        });
        for (let i = 1; i < group.length; ++i) if (group[i].agendaIndex < group[i - 1].agendaIndex) {
          group.sort((a, b) => a.agendaIndex - b.agendaIndex);
          break;
        }
      }
      const before = cursors.length;
      projectWindow(cursors, current, currentSign, neighborsOnLeft, retrieval, group, group.length, until, issued);
      if (previous === undefined) return;
      // Held windows retain their entire prefix. A direct nomination
      // already owns the pair. Resume only new immediate deliveries.
      let keep = before;
      for (let i = before; i < cursors.length; i++) {
        const cursor = cursors[i];
        let lo = cursor.index, hi = cursor.limit;
        if (cursor.entries[hi - 1].agendaIndex < previous) continue;
        while (lo < hi) {
          const mid = (lo + hi) >>> 1;
          if (cursor.entries[mid].agendaIndex < previous) lo = mid + 1;
          else hi = mid;
        }
        cursor.index = lo;
        cursor.issued = current.agendaIndex;
        cursors[keep++] = cursor;
      }
      cursors.length = keep;
    };
    // Adjacency obligations concern neighboring daughters. An exact
    // valence request already identifies its own demanded interval.
    const select = demand && !retrieval.rule.selectedDaughters ? (group: ChartEntry[]) =>
      demand.select(current, currentSign, { retrieval, until, issued }, neighborsOnLeft, group, admit,
        reserved === undefined ? undefined : ++reserved) : admit;
    index.select(currentSign, neighborsOnLeft, entries, select);
  }

  function startOrdinary(forest: ReturnType<typeof constraintForest<TContext>>): void {
    ordinarySourceThrough = agenda.length;
    ordinaryRequestThrough = ordinaryRequests!.length;
    ordinaryTurn = agendaCursor;
    ordinaryIssuance = { after: lastOrder, serial: 0, witnesses: new WeakMap() };
    if (ordinaryForest === forest) return;
    ordinaryReader?.close();
    ordinaryForest = forest;
    ordinaryReader = forest.ordinary(ordinaryRequests!, (request, source) => {
      if (!request.live()) return;
      const created = orders.get(source)!.created;
      if (!ordinaryIssuance!.after || compareAgendaOrder(created, ordinaryIssuance!.after) > 0)
        ordinaryIssuance = { after: created, serial: 0, witnesses: ordinaryIssuance!.witnesses };
      const left = request.neighborsOnLeft ? source : request.current;
      const right = request.neighborsOnLeft ? request.current : source;
      offer(request.retrieval, left, right, ordinaryIssuance);
    });
  }

  let hasOrdinaryReceivers = false;
  if (stagedRules.size) for (const item of daughterRetrievals) {
    if (!stagedRules.has(item.rule) && forestRelations?.get(item.rule)?.currentQuery) {
      hasOrdinaryReceivers = true;
      // Its opposite type may exist only in an original constructed source.
      // Publish the actual reached head through the existing typed postings.
      activateDaughter(item);
    }
  }

  function requestOrdinary(retrieval: Retrieval, current: ChartEntry, currentSign: HpsgSign,
    neighborsOnLeft: boolean, boundary: number): void {
    const plan = forestRelations?.get(retrieval.rule);
    if (!plan?.currentQuery || stagedRules.has(retrieval.rule)) return;
    indexFor(retrieval);
    const side = (neighborsOnLeft ? retrieval.rhs : retrieval.lhs)!;
    const own = neighborsOnLeft ? retrieval.byStart[currentSign.span.start] : retrieval.byEnd[currentSign.span.end];
    if (own) side.publish(own);
    const state = side.state(current);
    if (!state || state.empty) return;
    const representative = state.current();
    if (!representative) return;
    // The same original factor promotes a hidden proof when its earlier
    // witness dies, even when no concrete opposite row has been published.
    const subscription = subscriptions.get(state);
    if (subscription) subscription.ordinary = true;
    else {
      const postings = neighborsOnLeft ? retrieval.byEnd : retrieval.byStart;
      const request: Renewal = { state, side, item: retrieval, onLeft: neighborsOnLeft,
        entries: postings[boundary], boundary, ordinary: true };
      subscriptions.set(state, request);
      monitor(representative, request);
    }
    if (representative !== current) return;
    let entry = ordinaryRequested?.get(current);
    if (!entry) (ordinaryRequested ??= new WeakMap()).set(current, entry = new Map());
    let requested = entry.get(retrieval);
    if (!requested) entry.set(retrieval, requested = new Set());
    const key = boundary * 2 + (neighborsOnLeft ? 1 : 0);
    if (requested.has(key)) return;
    requested.add(key);
    (ordinaryRequests ??= []).push({
      rule: retrieval.rule, plan, retrieval, current: currentSign, neighborsOnLeft, boundary,
      live: () => current.sign === currentSign && current.slot >= 0 && state.current() === current
    });
  }

  const combinePosted = (
    current: ChartEntry, currentSign: HpsgSign, neighborsOnLeft: boolean, across?: number
  ) => {
    const boundary = across ?? (neighborsOnLeft ? currentSign.span.start : currentSign.span.end);
    const row = neighborsOnLeft ? byEnd[boundary] : byStart[boundary];
    // A deferred original source has no concrete Sign in this row yet.
    // Publish only this actual matching head's receiving demand first.
    const relevant = row?.length || hasOrdinaryReceivers
      ? matchingDaughterRules(currentSign, neighborsOnLeft ? "right" : "left") : [];
    if (hasOrdinaryReceivers) for (const retrieval of relevant) {
      if (!!retrieval.rule.acrossUnparsed !== (across !== undefined)) continue;
      const requiredType = neighborsOnLeft ? retrieval.rule.right : retrieval.rule.left;
      const requiredKey = neighborsOnLeft ? retrieval.right : retrieval.left;
      if (!typeMatches(currentSign.type, requiredType) || requiredKey && !requiredKey(currentSign)) continue;
      requestOrdinary(retrieval, current, currentSign, neighborsOnLeft, boundary);
    }
    if (!row?.length) return;
    // FIFO visits of live entries see nondecreasing agenda lengths.
    // If even the oldest visit saw this daughter and the newest entry
    // precedes it, no rule at this boundary has a remaining pair. A
    // deferred demand still needs its original support ordering.
    const pending = !!(demand || held.size || pendingSupport || cuts || exteriorStarts);
    if (!pending && row[row.length - 1].agendaIndex < current.agendaIndex &&
        (neighborsOnLeft ? row[0].rightVisitedUntil : row[0].leftVisitedUntil) > current.agendaIndex) return;
    const cursors: DaughterCursor<TContext>[] = [];
    for (let i = 0; i < relevant.length; i++) {
      const retrieval = relevant[i];
      if (!!retrieval.rule.acrossUnparsed !== (across !== undefined)) continue;
      const requiredType = neighborsOnLeft ? retrieval.rule.right : retrieval.rule.left;
      const requiredKey = neighborsOnLeft ? retrieval.right : retrieval.left;
      if (!typeMatches(currentSign.type, requiredType) || requiredKey && !requiredKey(currentSign)) continue;
      const entries = neighborsOnLeft ? retrieval.byEnd[boundary] : retrieval.byStart[boundary];
      if (!entries?.length) continue;
      indexFor(retrieval);
      const side = (neighborsOnLeft ? retrieval.rhs : retrieval.lhs)!;
      side.publish((neighborsOnLeft ? retrieval.byStart[currentSign.span.start] : retrieval.byEnd[currentSign.span.end])!);
      if (!side.visit(current, agenda.length)) {
        const state = pending && side.waiting(current);
        if (state && !subscriptions.has(state)) {
          const request = { state, side, item: retrieval, onLeft: neighborsOnLeft, entries, boundary };
          subscriptions.set(state, request);
          monitor(state.current()!, request);
        }
        continue;
      }
      const available = memberEnds ? memberPosting(current, currentSign, neighborsOnLeft, retrieval, entries) : entries;
      if (available?.length) {
        const visit = side.frontier(current);
        collect(cursors, retrieval, current, currentSign, neighborsOnLeft, available, agenda.length,
          pending && visit.previous !== undefined ? RENEWED_VISIT : current.agendaIndex, visit.previous);
      }
    }
    if (cursors.length) mergeDaughterPostings(cursors, current, currentSign, neighborsOnLeft, combineRule);
  };

  function offer(item: Retrieval, left: HpsgSign, right: HpsgSign, issuance?: Issuance): HpsgSign | undefined {
    const rule = item.rule;
    if (!typeMatches(left.type, rule.left) || !typeMatches(right.type, rule.right) ||
        item.left && !item.left(left) || item.right && !item.right(right) || !indexFor(item).admits(left, right)) return;
    return combineRule(rule, left, right, issuance);
  }
  if (!rankedStaging && lexicalClosure && (modifiers || lexicalClosure.pending?.(context))) {
    const activeClosure = lexicalClosure;
    applyChartLexicalClosure(context, modifiers ?? [], lexicalClosure, daughterRetrievals, agenda, byStart, byEnd,
      indexFor, (item, left, right) => {
        lexicalSlot = undefined;
        offer(item, left, right, "lexical");
        return lexicalSlot;
      }, slot => signs[slot], {
      entries: entries => entries && factorView(entries, 1),
      row: (index, position) => factorView(index)[position],
      source: originalEntries,
      get: key => observeRule(activeClosure.rule, key)
    }, acceptMother);
  }

  // A deferred rank must be verified against its own argument scope.
  const rankDomain = goal && incident?.deferRank && lexicalDomains?.requiresRank ? lexicalDomains : undefined;
  publishAdmission("domains", domains, domains = rankDomain ? undefined : lexicalDomains);
  if (incident) {
    if (domains) {
      const outer = incident;
      const inner = domains;
      publishAdmission("domains", domains, domains = {
        ...inner,
        deferRank: inner.deferRank || outer.deferRank,
        admits: (a, b, observe) => outer.admits(a, b, observe) && inner.admits(a, b, observe),
        admitsDaughters: outer.admitsDaughters ? Object.assign(
          (left: HpsgSign, right: HpsgSign, inventory: readonly (readonly LiveDaughter[] | undefined)[], observe?: HpsgMotherAcceptance["observeLive"]) =>
            outer.admitsDaughters!(left, right, inventory, observe) && inner.admitsDaughters?.(left, right, inventory, observe) !== false, {
          native(left: HpsgSign | NativeUnificationSource, right: HpsgSign | NativeUnificationSource,
            inventory: readonly (readonly LiveDaughter[] | undefined)[], observe?: HpsgMotherAcceptance["observeLive"]) {
            const admits = outer.admitsDaughters!;
            if (!admits.native) throw new TypeError("Missing original native incident daughter observation");
            return admits.native.call(outer, left, right, inventory, observe) &&
              nativeDomainDaughters(inner, left, right, inventory, observe) !== false;
          }
        }) : inner.admitsDaughters,
        admitsMother: outer.admitsMother && inner.admitsMother
          ? (type, a, b, synsem, score, evidence) => outer.admitsMother!(type, a, b, synsem, score, evidence) &&
              inner.admitsMother!(type, a, b, synsem, score, evidence)
          : outer.admitsMother ?? inner.admitsMother,
        owns: (root, observe) => inner.owns(root, observe) && outer.owns(root, observe),
        unrestricted: (a, b) => !!outer.unrestricted?.(a, b) && !!inner.unrestricted?.(a, b)
      });
    } else {
      publishAdmission("domains", domains, domains = incident);
      incident = undefined;
    }
  }

  if (observed) publishAdmission("domains", domains, domains = {
    admits: () => true, owns: observed.owns, coversArguments: observed.coversArguments, unrestricted: observed.unrestricted
  });
  const originalDomains = domains?.deferRank ? rankDomain : domains;
  let ranked: LocalChartDomains | undefined;
  if (goal) {
    const supports = (source: HpsgSign | NativeUnificationSource): boolean => {
      if ("synsem" in source) return goal.supports(source);
      if (source.nativeSign) return goal.supports(source.nativeSign);
      if (!goal.supports.native) throw new TypeError("Missing original native rank support observation");
      return goal.supports.native.call(goal, source);
    };
    ranked = {
      ...originalDomains,
      admits: goal.admits && originalDomains
        ? (a, b, observe) => goal.admits!(a, b) && (originalDomains.admits(a, b, observe) ||
          // A leading Time may select this head before its postposed
          // Event closes. The root still proves both attachments.
          !!goal.crossesTime?.(a, b))
        : goal.admits ?? originalDomains?.admits ?? (() => true),
      admitsDaughters: Object.assign(
        (left: HpsgSign, right: HpsgSign, inventory: readonly (readonly LiveDaughter[] | undefined)[], observe?: HpsgMotherAcceptance["observeLive"]) =>
          goal.supports(left) && goal.supports(right) &&
          originalDomains?.admitsDaughters?.(left, right, inventory, observe) !== false, {
        native: (left: HpsgSign | NativeUnificationSource, right: HpsgSign | NativeUnificationSource,
          inventory: readonly (readonly LiveDaughter[] | undefined)[], observe?: HpsgMotherAcceptance["observeLive"]) =>
          supports(left) && supports(right) && nativeDomainDaughters(originalDomains, left, right, inventory, observe) !== false
      }),
      owns: (root, observe) => goal.owns(root, observe) && originalDomains?.owns(root, observe) !== false,
      unrestricted: () => false
    };
    if (!domains?.deferRank) publishAdmission("domains", domains, domains = ranked);
  }

  // Adjacent mothers concatenate lexical paths, so both exterior
  // boundaries must connect even before the first feature equation.
  // Keep every lexical entry live for selection and local binding. A
  // connected independent-member chart must also validate its signed root.
  const contiguous = projectRootRanks && !beforeUnparsed.size && !nextAfterUnparsed.size;
  const exterior = contiguous && (!lexicalClosure?.closedEnding || lexicalClosure.closedEnding(byEnd[limit] ?? []));
  if ((recordingOrder || independent) && contiguous &&
      lexicalClosure?.adjacentSpans?.(context, grammar) && signs.every(sign =>
        !sign.selectedScheduleDaughters?.length && Number.isInteger(sign.span.start) &&
        Number.isInteger(sign.span.end) && sign.span.start >= 0 && sign.span.start < sign.span.end &&
        sign.span.end <= limit && consumedCount(sign) <= sign.span.end - sign.span.start)) {
    if (!scopedDemand && !domains?.coversArguments && (domains || exterior)) {
      const cover = completeSpanPaths(limit, byStart, byEnd, entry => entry.sign?.span);
      if (cover.prefix[limit] && (cover.prefix.indexOf(0) >= 0 || cover.suffix.indexOf(0) >= 0)) publishAdmission("paths", paths, paths = cover);
    }
  }

  // Non-staged local resolution can also use the grammar's argument proof.
  if (!scopedDemand && resolve && exterior) for (const rule of postedRules) {
    const accepts = rule.outside?.(context, factorView(byStart));
    if (accepts) (outside ?? publishAdmission("outside", outside, outside = new Map())).set(rule, accepts);
  }

  // Every admitted live mother must be visited. Exact semantic packing handles
  // repeated derivations; pending distinct meanings cannot be discarded.
  const hasSelectedRules = selectedRules.length > 0;
  const hasPriorGaps = beforeUnparsed.size > 0;
  const hasFollowingGaps = nextAfterUnparsed.size > 0;
  function releaseDaughters(root: HpsgSign | undefined, onMissing?: () => void): boolean {
    if (!root || !demand) return false;
    factors!.unmet(root, key => {
      onMissing?.();
      demand.support(key, key);
    });
    type Cursor = DaughterCursor<TContext>;
    const groups = new Map<ChartEntry, [Cursor[], Cursor[]]>();
    let renewed = false;
    const admittedLeaf = demand.drain((original, { retrieval, until, issued }, onLeft, entries, limit) => {
      const fixed = (onLeft ? retrieval.rhs : retrieval.lhs)!.live(original, until);
      if (!fixed?.sign) return;
      if (issued === RENEWED_VISIT) renewed = true;
      const row = (onLeft ? retrieval.lhs : retrieval.rhs)!.release(entries, limit, until, generation);
      let group = groups.get(fixed);
      if (!group) groups.set(fixed, group = [[], []]);
      projectWindow(group[onLeft ? 0 : 1], fixed, fixed.sign, onLeft, retrieval, row.entries, row.limit, until, issued, row.origins);
    });
    const before = agenda.length;
    // The outstanding demand became satisfiable at the end of this
    // agenda, after all original visits. Keep one FIFO serial across the
    // newly opened windows, while retaining their actual signed operands.
    releasedAfter = lastOrder;
    processingPhase = RELEASE_PHASE;
    processingSerial = 0;
    // Each inverse subscription can consume a changed dependency once.
    // A producer's own admission completes its current grant.
    const issued = renewed && groups.size > 1 ? new WeakMap<object, ChartObservation>() : undefined;
    const grant: typeof combineRule = !issued ? combineRule : (rule, left, right) => {
      const key = joins.get(rule)!.deduction(left, right);
      let record = issued.get(key);
      if (record?.current()) return;
      if (!record) issued.set(key, record = observation());
      return record.run(() => combineRule(rule, left, right), acceptMother);
    };
    for (const [fixed, group] of groups) {
      for (let side = 0; side < 2; side++) {
        const cursors = group[side];
        if (!fixed.sign || !cursors.length) continue;
        processing = fixed.sign;
        mergeDaughterPostings(cursors, fixed, fixed.sign, side === 0, grant);
      }
    }
    releasedAfter = undefined;
    return admittedLeaf || before < agenda.length;
  }
  if (resolve && !scopedDemand && !validating && domains?.memberEnds && domains.completeProduct) {
    memberEnds = domains.memberEnds;
  }
  let resolving = resolve, releasedProduct = false, broadened = false;
  for (;;) {
    // An ordinary head opens its original source cut only after its native
    // visit. Continue that cut on the same Work frontier between chart turns.
    if (agendaCursor === agenda.length && ordinaryRequests?.length &&
        (ordinarySourceThrough !== agenda.length || ordinaryRequestThrough !== ordinaryRequests.length))
      selectBest(verifiedDomains ?? domains, false, undefined, limit, undefined, startOrdinary);
    if (ordinaryReader) {
      const next = ordinaryReader.peek();
      if (next) {
        const queued = agenda[agendaCursor]?.sign;
        if (!queued || compareAgendaOrder(next, orders.get(queued)!.created) <= 0) {
          if (ordinaryTurn !== agendaCursor) {
            ordinaryTurn = agendaCursor;
            ordinaryIssuance = { after: lastOrder, serial: 0, witnesses: new WeakMap() };
          }
          ordinaryReader.take();
          continue;
        }
      }
    }
    // A previously hidden arrival whose last earlier witness just died
    // gets a fresh visit. Keep original tickets and their limits frozen.
    if (agendaCursor === agenda.length && renewals?.size) {
      releasedAfter = lastOrder;
      processingPhase = RELEASE_PHASE;
      processingSerial = 0;
      for (const request of renewals) {
        renewals.delete(request);
        const { state, item, side, onLeft } = request;
        subscriptions.delete(state);
        const fixed = state.current();
        if (!fixed?.sign || fixed.agendaIndex >= agendaCursor) continue;
        if (request.ordinary) requestOrdinary(item, fixed, fixed.sign, onLeft, request.boundary);
        const entries = request.entries ?? (onLeft ? item.byEnd : item.byStart)[request.boundary];
        if (!entries?.length || !side.visit(fixed, agenda.length)) continue;
        const cursors: DaughterCursor<TContext>[] = [];
        processing = fixed.sign;
        const visit = side.frontier(fixed);
        collect(cursors, item, fixed, fixed.sign, onLeft, entries, agenda.length, RENEWED_VISIT, visit.previous);
        if (cursors.length) mergeDaughterPostings(cursors, fixed, fixed.sign, onLeft, combineRule);
      }
      releasedAfter = undefined;
      if (agendaCursor < agenda.length || ordinaryRequestThrough !== (ordinaryRequests?.length ?? 0)) continue;
    }
    if (agendaCursor === agenda.length && pendingSupport) publishSupport();
    // A signed body can restrict staged pairs without holding an ordinary
    // deduction. Its unfinished product still owns a live release step.
    const pendingProduct = !releasedProduct && !!domains?.completeProduct;
    if (agendaCursor === agenda.length && !resolving &&
        !held.size && !validating && !pendingProduct) {
      const result = selectBest(verifiedDomains ?? (retainOrdinaryDaughters ? domains : undefined));
      if (agendaCursor < agenda.length || releaseDaughters(result.best)) continue;
      ordinaryReader?.close();
      return result;
    }
    if (agendaCursor === agenda.length) {
      if (dormantHeads.size) {
        for (const head of dormantHeads.values()) discard(head);
        dormantHeads.clear();
      }
      if (retiredRequests.length) {
        const affectedRequestIntervals = new Set<number>();
        for (const request of retiredRequests) {
          const siblings = requestedDaughters.get(request.start)!;
          siblings.entries.delete(request);
          coverage?.request(request.lo, request);
          if (!siblings.entries.size) requestedDaughters.delete(request.start);
          const key = request.interval;
          if (key === undefined) continue;
          const intervalRequests = requestsByInterval.get(key)!;
          intervalRequests.delete(request);
          if (!intervalRequests.first) requestsByInterval.delete(key);
          affectedRequestIntervals.add(key);
        }
        for (const key of affectedRequestIntervals) refreshDemand(key);
        retiredRequests.length = 0;
      }
      if (memberEnds && requestedDaughters.size) demandExterior();
      let pending = held.size > 0 || validating || pendingProduct;
      const staged = paths, sections = domains;
      // A selected rule can bridge a lexical gap. If both daughters
      // already lie on complete paths, the ordinary exterior-span test
      // retains every way to construct either one, including its inside.
      // Starting from a full root, adjacency propagates the exterior
      // endpoints and these four tests re-establish them at each gap.
      // During validation a signed operand can already supply the
      // selected daughter of its exact governor. Keep the request live
      // so widening or withdrawal exposes its original posting again.
      const supplies = validating && (supplied || !factors?.dependencies.length) && sections?.provisional?.supplies;
      let requestsConnected = !requestedDaughters.size;
      let requestsEnclosed = false;
      if (!requestsConnected && staged && (!sections || sections.unrestricted)) {
        requestsConnected = true;
        requestsEnclosed = pendingProduct && !!sections?.acceptsLocalSelectedRequests && !!sections.localOperandSpans;
        requests: for (const [start, bucket] of requestedDaughters) {
          for (const entry of bucket.entries) {
            const head = entry.owner.current.sign;
            if (supplies && head && supplies(head, start, entry.end, entry.owner.item.rule)) continue;
            // On this exhaustively seeded, positive-span native chart every
            // mother inherits its outer endpoints from real daughters. An
            // interval with no left or right seed cannot discharge a request
            // or compete with the local product. Its posting remains live.
            if (!byStart[start] || !byEnd[entry.end]) continue;
            const exterior = head && staged.prefix[head.span.start] && staged.suffix[head.span.end] &&
              staged.prefix[start] && staged.suffix[entry.end];
            const enclosed = head && (!sections || (exterior || requestsEnclosed) && coveredRequest(sections, entry, head));
            if (!exterior || !enclosed) requestsConnected = false;
            if (!enclosed) requestsEnclosed = false;
            if (!requestsConnected && !requestsEnclosed) break requests;
          }
        }
      }
      // A partial winner can guide widening or a change of ownership.
      // Only defer it while another held deduction is pending and none of
      // those transitions could consume it. The final pass ranks fragments.
      const requireComplete = () => held.size > 0 && !validating && !issuing?.reopen && !incident && !ranked &&
        !sections?.coversArguments && sections?.fragmentEnd === undefined && (!sections?.broaden || broadened);
      let stagedSelection: HpsgChartParseResult | undefined;
      // A local factorization can exclude the entire span from staged
      // deduction until its operands have been tried. With no native full
      // slot either, a preflight rank could only return a fragment. If
      // the product declines, rank the newly opened domain below.
      const localProduct = !releasedProduct && sections?.completeProduct &&
        fullSlots?.size === 0 && sections.admitsStaged?.(0, limit) === false;
      if (staged && (!sections || recordingOrder) && requestsConnected && !localProduct) {
        // A full closed root outranks every disconnected partial before
        // pair-dependent rank comparisons. It may require staged joins.
        const certified = sections?.admitsStaged || sections?.provisional?.boundsOnly && sections.provisional.rankBasis;
        const result = selectBest(certified ? sections : undefined, requireComplete());
        if (certified || !sections?.provisional && !sections?.admitsStaged && !sections?.deferred && !sections?.compareRoots) stagedSelection = result;
        if (result.best && closedRoot(result.best, limit) && (!sections || sections.owns(result.best))) {
          // Connectivity settles exterior paths. A signed argument on
          // this path may still open a competing derivation.
          if (agendaCursor < agenda.length || releaseDaughters(result.best)) continue;
          ordinaryReader?.close();
          return result;
        }
      }
      // A non-adjacent request needs every possible derivation of the
      // selected daughter. Its owner and the whole requested interval
      // must lie in a single unrestricted domain, including the gap.
      let external = staged ? !requestsConnected : requestedDaughters.size !== 0;
      if (external && !staged && pending) {
        if (sections?.unrestricted) {
          external = false;
          boundaries: for (const bucket of requestedDaughters.values()) {
            for (const request of bucket.entries) {
              const head = request.owner.current.sign!;
              if (supplies && supplies(head, request.start, request.end, request.owner.item.rule)) continue;
              if (!coveredRequest(sections, request, head)) { external = true; break boundaries; }
            }
          }
        } else if (!sections && excludedEnd) {
          // Aggregate the same containment proof. An omitted right edge
          // inside a request matters only if its left edge is inside too.
          if (!coverage) {
            coverage = new ObligationCoverage(limit);
            for (let start = 0; start < excludedEnd.length; start++) {
              const end = excludedEnd[start];
              if (end !== undefined) coverage.exclude(start, end);
            }
            for (const bucket of requestedDaughters.values())
              for (const request of bucket.entries) coverage.request(request.lo, request, request.hi);
          }
          external = coverage.blocked();
        }
      }
      // An enclosed selected request can belong to a genuine local
      // alternative without giving its partial head a global exterior
      // path. Keep the posting live: the original local reader still
      // resolves that alternative before the product can compete.
      const productReady = !external || requestsEnclosed;
      let productOperands: ProductInventory = byStart;
      if (!releasedProduct && productReady && stagedRules.size && sections?.completeProduct && sections.localOperandSpans) {
        const rows: (Pick<LiveDaughter, "sign">[] | undefined)[] = byStart.slice();
        const copied = new Set<number>();
        selectBest(sections, false, undefined, limit, undefined, forest => {
          forest.readLocalOperands(sections.localOperandSpans!, sign => {
            const at = sign.span.start;
            if (!copied.has(at)) {
              rows[at] = (rows[at] ?? []).slice();
              copied.add(at);
            }
            rows[at]!.push({ sign });
          });
        });
        productOperands = rows;
      }
      const alternatives = !releasedProduct && sections?.completeProduct && productReady &&
        sections.completeProduct(productOperands, uniqueIndependentMaximum,
          (roots, end, marker, start) => selectBest(sections, true, roots, end, marker, undefined, start).best);
      // Alternative roots from a closed product retain their ordered
      // native competition, including ties and source ownership.
      const product = Array.isArray(alternatives)
        ? selectBest(sections, true, alternatives).best : alternatives;
      if (product && closedRoot(product, limit) && sections?.owns(product)) {
        // The local product may omit a live signed argument. Its native
        // consumer must discharge that obligation before early return.
        let complete = true;
        if (releaseDaughters(product, () => { complete = false; })) continue;
        if (complete) {
          ordinaryReader?.close();
          return Array.isArray(alternatives) ? { signs: alternatives, best: product } : { best: product };
        }
      }
      if (memberEnds) {
        demandExterior();
        pending = held.size > 0 || validating || pendingProduct;
      }
      const selection = sections && pending && !external ? stagedSelection ?? selectBest(sections, requireComplete()) : undefined;
      const winner = selection?.best;
      // A fragment must cover every source token up to its open
      // constituent. Any closed rival beyond it needs full competition.
      const end = sections?.fragmentEnd ?? limit;
      if (winner && end < limit) {
        for (let at = end + 1; at <= limit && !external; at++) {
          for (const entry of byEnd[at] ?? []) {
            if (entry.sign && !openSelection(entry.sign)) { external = true; break; }
          }
        }
      }
      // The source may extend past the arguments the winner governs.
      // Keep the original outside and gap competition, including partial
      // clauses. Each outstanding interval is owned by its native operands.
      if (pending && (staged && !sections || external || (sections
          ? !winner || !(closedRoot(winner, end) ||
              !staged && sections.coversArguments?.(winner) && closedSelection(winner)) || !sections.owns(winner)
          : !hasClosedRoot(byStart[0], limit)))) {
        observerScope = !external && winner ? issuing?.reopen?.(winner) : undefined;
        publishAdmission("issuing", issuing, issuing = undefined);
        if (validating) {
          sections?.provisional?.discard();
          validating = false;
        }
        // Resolve this agenda cut before notifying its Work. Clearing the
        // current domain and then picking it again is not a source change.
        let nextDomain: typeof domains, nextPaths = paths;
        if (observerScope) {
          nextDomain = observerScope;
          nextPaths = staged;
        } else if (sections?.broaden && !broadened && winner && !external && sections.broaden(winner)) {
          broadened = true;
          nextDomain = sections;
          nextPaths = staged;
        } else if (sections?.completeProduct && !releasedProduct) {
          // The product owns only its local operands. At this exhausted
          // chart cut, an outstanding exterior request disproves its
          // ability to finish the root. Settle that single decision
          // without invoking the product across the exterior boundary.
          // Every request still belongs to the ordinary native agenda.
          releasedProduct = true;
          nextDomain = sections;
          nextPaths = staged;
        }
        if (ranked && sections === ranked) {
          ranked = undefined;
          nextDomain = originalDomains;
          nextPaths = staged;
        } else if (!nextDomain && incident && ranked && sections?.deferRank &&
            !external && (!winner || !closedRoot(winner, end))) {
          // No complete root was selected. A fragment cannot witness a
          // preference for either independent requirement. Resume the
          // outer recipient competition with the original full alternatives.
          nextDomain = ranked;
          incident = undefined;
        } else if (!nextDomain && incident) {
          // A failure to establish local ownership says nothing about the
          // enclosing production. Retain its original argument competition.
          if (external || !winner || !incident.owns(winner)) {
            nextDomain = lexicalDomains;
            nextPaths = staged;
          } else nextDomain = incident;
          incident = undefined;
        }
        if (!nextDomain && ranked) nextDomain = ranked;
        // Keep the active incidence proof while resolving one missing
        // span. The parent is reconsidered only after its daughters settle.
        nextDomain ??= sections;
        // Publication is one settled transition. Observers querying either
        // slot during delivery now see the same cut.
        const previousDomain = domains, previousPaths = paths;
        domains = nextDomain;
        paths = nextPaths;
        publishAdmission("domains", previousDomain, domains);
        publishAdmission("paths", previousPaths, paths);
        if (domains === sections) {
          // Deduction can fail locally. There is no new rank evidence
          // until at least one mother enters the chart.
          // All intervals opened before the next visit share one FIFO
          // release. A newly admitted sign cannot own a release until
          // its own agenda visit has finished.
          releasedAfter = lastOrder;
          processingPhase = RELEASE_PHASE;
          processingSerial = 0;
          while (held.size && agendaCursor === agenda.length) continueInterval();
          releasedAfter = undefined;
        }
        continue;
      }
      held.clear();
      widthLayers.clear();
      widths.clear();
      demanded.clear();
      validating = false;
      // A pending selection reaches here only after the same domain has
      // proved ownership. A resolver with no deferred pair leaves the
      // ranked selection intact, including any staged production.
      let result = selection;
      if (resolving) {
        if (selection) verifiedDomains = sections;
        publishAdmission("outside", outside, outside = undefined);
        publishAdmission("paths", paths, paths = undefined);
        publishAdmission("domains", domains, domains = undefined);
        // This one batch follows the actual exhausted chart event. Private
        // selected mothers retain that event even when no chart slot changes.
        const issuance: ResolverIssuance = { after: lastOrder, serial: 0, witnesses: new WeakMap() };
        const complete = resolving(context, byStart, byEnd, (rule, left, right) => {
          // Duration grammars narrow the same construction's local keys.
          // Resolve with the declaration actually installed in this chart.
          const item = daughterRetrievals.find(candidate => candidate.rule === rule) ??
            daughterRetrievals.find(candidate => sameRegisteredDaughterProduction(candidate.rule, rule));
          return item && offer(item, left, right, issuance);
        });
        resolving = undefined;
        if (complete === false) continue;
        if (complete) result = selectBest(verifiedDomains);
        else if (agendaCursor !== agenda.length) continue;
      }
      if (result && agendaCursor === agenda.length && !releaseDaughters(result.best)) {
        ordinaryReader?.close();
        return result;
      }
      continue;
    }
    const current = agenda[agendaCursor++], currentSign = current.sign;
    if (current.slot < 0 || !currentSign ||
        exposedDaughter && !exposedDaughter(currentSign.span.start, currentSign.span.end)) continue;
    processing = currentSign; processingPhase = 0; processingSerial = 0;

    // A selected head requests an exact daughter span once. Later daughters
    // satisfy the indexed request; earlier daughters are already in the chart.
    // All licensed mothers re-enter this same agenda and compete normally.
    if (requestedDaughters.size) {
      const requests = requestsByInterval.get(currentSign.span.start * spanStride + currentSign.span.end);
      if (requests) {
        const cursors: DaughterCursor<TContext>[] = [];
        for (const [item, owners] of requests.owners) {
          if (!typeMatches(currentSign.type, item.rule.right) || item.right && !item.right(currentSign)) continue;
          indexFor(item);
          if (!item.rhs!.visitSelected(current)) continue;
          collect(cursors, item, current, currentSign, true, owners);
        }
        if (cursors.length) mergeDaughterPostings(cursors, current, currentSign, true, combineRule);
      }
    }
    processingPhase = 1;
    if (hasSelectedRules) for (const item of selectedRules) {
      if (!typeMatches(currentSign.type, item.rule.left) || item.left && !item.left(currentSign)) continue;
      indexFor(item);
      if (!item.lhs!.visitSelected(current)) continue;
      const retained = headsByEntry.get(current)?.find(head => head.item === item) ?? reactivate(item, current);
      const owner = retained ?? new SelectedHead<Request, TContext>(current, item);
      const resumed = retained?.resume();
      if (resumed) for (const request of resumed) {
        if (!request.membership?.expired) continue;
        retireDaughter(request.membership);
        requestsByInterval.get(request.interval!)!.subscribe(request);
      }
      const targets = resumed ?? item.rule.selectedDaughters!(context, currentSign);
      for (const { start, end } of targets) {
        const earlier = earlierDaughters(item, start, end, current.agendaIndex);
        if (earlier?.length) {
          const cursors: DaughterCursor<TContext>[] = [];
          collect(cursors, item, current, currentSign, false, earlier);
          if (cursors.length) mergeDaughterPostings(cursors, current, currentSign, false, combineRule);
        }
        if (owner.current !== current || !current.sign) break;
        if (!retained) requestDaughter(start, end, owner, currentSign);
      }
      owner.registered = true;
    }

    // Both directions see pairs. Keep the first visit, including its order.
    // Earlier entries could only visit neighbors already queued when their
    // direction began. New or replacement derivations still get their turn.
    if (memberEnds && currentSign.span.end > memberEnds[currentSign.span.start]) {
      (exteriorStarts ??= new Set()).add(currentSign.span.start);
      current.leftVisitedUntil = current.rightVisitedUntil = agenda.length;
      continue;
    }
    processingPhase = 2;
    current.leftVisitedUntil = agenda.length;
    combinePosted(current, currentSign, true);

    processingPhase = 3;
    if (hasPriorGaps) {
      const priorBoundary = beforeUnparsed.get(currentSign.span.start);
      if (priorBoundary !== undefined) combinePosted(current, currentSign, true, priorBoundary);
    }

    processingPhase = 4;
    current.rightVisitedUntil = agenda.length;
    combinePosted(current, currentSign, false);
    processingPhase = 5;
    if (hasFollowingGaps) {
      const followingBoundary = nextAfterUnparsed.get(currentSign.span.end);
      if (followingBoundary !== undefined) combinePosted(current, currentSign, false, followingBoundary);
    }
  }


  function selectBest(sections?: typeof domains, requireComplete = false, completedReadings?: HpsgSign[],
    end = limit, marker?: HpsgSign,
    receiver?: (forest: ReturnType<typeof constraintForest<TContext>>) => void,
    operandStart?: number): HpsgChartParseResult {
    let best: HpsgSign | undefined;
    const sourceCoverage = nativeCoverage ?? new Map<HpsgSign, number>();
    const ownedSource = (sign: HpsgSign): number => {
      const previous = sourceCoverage.get(sign);
      if (previous !== undefined) return previous;
      const length = sign.synsem.cont.utterance && projectRootRanks
        ? (projectedSource ??= clinicalSourceProjection(context.tokens))(sign)
        : ownedClinicalSourceLength(sign);
      sourceCoverage.set(sign, length);
      return length;
    };
    const compare = sections?.compareRoots ?? argumentsBound?.compareRoots;
    const prefer = (candidate: HpsgSign, incumbent: HpsgSign | undefined): boolean => {
      if (incumbent && candidate.span.start === incumbent.span.start && candidate.span.end === incumbent.span.end &&
          candidate.consumedTokenIndices.length === incumbent.consumedTokenIndices.length) {
        const owned = lexicalClosure?.compareOwnedRoots?.(context, candidate, incumbent);
        if (owned) return owned > 0;
      }
      if (compare && incumbent && closedRoot(candidate, limit) && closedRoot(incumbent, limit)) {
        const witnessed = compare(candidate, incumbent);
        if (witnessed) return witnessed > 0;
      }
      return isBetterSign(candidate, incumbent, ownedSource, featureCount, limit, options.preferWholeActionProgram === true);
    };
    if (completedReadings) {
      let tiedLocal = false;
      // A marked operand is closed on the right. Its only open link
      // is the actual incoming coordinator shared by every candidate.
      for (const sign of completedReadings) {
        if (marker) {
          const u = sign.synsem.cont.utterance;
          if (sign.span.start !== marker.span.start || sign.span.end !== end ||
              sign.consumedTokenIndices.length !== end - sign.span.start || u?.members.length !== 1 ||
              !u.pending || u.pending.condition || u.pending.sourceRange.start !== marker.tokens[0].sourceStart ||
              u.pending.sourceRange.end !== marker.tokens[marker.tokens.length - 1].sourceEnd ||
              sign.synsem.nonlocal?.scopeRequirements?.length || hasOpenActionDose(sign.synsem)) continue;
        } else if (operandStart === undefined ? !closedRoot(sign, end) :
          sign.span.start !== operandStart || sign.span.end !== end ||
          sign.consumedTokenIndices.length !== end - operandStart || !closedSelection(sign)) continue;
        if (operandStart === undefined) {
          if (prefer(sign, best)) best = sign;
          continue;
        }
        const operandWidth = end - operandStart;
        if (isBetterSign(sign, best, ownedSource, featureCount, operandWidth)) {
          best = sign;
          tiedLocal = false;
        } else if (best && !isBetterSign(best, sign, ownedSource, featureCount, operandWidth) &&
            !equalSynsemMeaning(best.synsem, sign.synsem)) {
          if (sections?.refinesLocalRoot?.(sign, best)) best = sign;
          else if (!sections?.refinesLocalRoot?.(best, sign)) tiedLocal = true;
        }
      }
      // A genuine equal-rank local alternative still belongs to the
      // original native relation, never an arbitrary ordinal here.
      return { signs: completedReadings, best: tiedLocal ? undefined : best };
    }
    const fragmentDomain = lexicalClosure?.fragmentDomain;
    // A closed full reading beats every shorter sign before any
    // ownership tie. An open full reading requires the ordinary fold.
    // With staged rules the fragment pass consumes the live inventory
    // after selection. Even an empty complete projection is sufficient
    // until an open full-span rival requests the prefix.
    const roots = fullSlots && !openFull && (stagedRules.size || fullSlots.size || requireComplete)
      ? orderedFull ??= Array.from(fullSlots).sort((a, b) => a - b) : undefined;
    const rankNative = () => {
      if (roots) {
        for (const slot of roots) if (prefer(signs[slot], best)) best = signs[slot];
      } else for (const sign of signs) if (prefer(sign, best)) best = sign;
    };
    if (!stagedRules.size) {
      rankNative();
      if (fragmentDomain && best && !closedRoot(best, limit))
        best = acceptedFragment(best, limit, signs, prefer, fragmentDomain(context, byStart));
      return { signs, best };
    }
    const closes = !receiver && options.bestOnly && projectRootRanks ? lexicalClosure?.completedNativeRoot?.(context) : undefined;
    if (closes && fullSlots?.size) {
      rankNative();
      if (best && closedRoot(best, limit) && closes(best)) return { signs, best };
    }
    // A retained closed selection uses the same source owner as ordinary demand.
    deductions ??= new Map();
    const sourceSections: Pick<LocalChartDomains, "provisional" | "owns" | "admitsStaged" | "deferred"> | undefined = sections ?? evidence;
    const deferred = demand?.defer(signs, sourceSections?.deferred) ?? sourceSections?.deferred;
    const scope = demand?.stagedScope(), operands = domains?.provisional?.admitsSpan;
    const liveScope: ForestSpanAdmission | undefined = operands && scope
      ? (start, end, observe) => operands(start, end, observe) && scope(start, end, observe)
      : operands ?? scope;
    deductions?.graph?.bindNativeSource(deferred);
    // The original source combines live lexical gates with any immutable
    // section exclusions. Every consumer binds this same effective source.
    const incremental = !receiver && options.bestOnly && roots && !compare && !operands && (!scope || scope.unrestricted()) &&
      !evidence && stagedRules.size === 1 && (!sections || sections.admitsStaged &&
        !sections.completeProduct && !sections.broaden && !sections.provisional && !sections.deferred);
    const order = incremental && intrinsicRanks && lexicalClosure?.fixedOwnedRoots;
    const fixed = order && order.compare === lexicalClosure?.compareOwnedRoots ? order : undefined;
    const domain = fixed?.current(context) || false;
    const certificate = incremental && intrinsicRanks && lexicalClosure?.neutralOwnedRoots;
    const neutral = certificate && certificate.compare === lexicalClosure?.compareOwnedRoots &&
      certificate.current(context) ? certificate : undefined;
    // A previous prefix was checked when its winner was selected. Only an
    // append can preserve that prefix. Validate the domain around the fold
    // and check each incoming root, including an earlier tie's new rivals.
    function admitted(from: number) {
      if (!neutral || !roots || lexicalClosure?.neutralOwnedRoots !== neutral ||
          neutral.compare !== lexicalClosure?.compareOwnedRoots ||
          !neutral.current(context)) return;
      for (let i = from; i < roots.length; i++) if (!neutral.admits(signs[roots[i]])) return;
      return neutral;
    }
    // Only the complete competition is reusable. The caller still
    // validates ownership and every outstanding obligation on each visit.
    // A negative complete query cannot answer a fragment request.
    if (incremental && roots && closed && closed.sections === sections && closed.cut === !!deferred &&
        (closed.best || requireComplete)) {
      // Appended slots follow the prior native readings. A replacement
      // inside the prefix either stayed hidden or invalidated it at publication.
      // Only intrinsic comparisons can carry their earlier winner forward.
      const observeRank = !intrinsicRanks || !!lexicalClosure?.compareOwnedRoots || closed.observedOwner;
      // A fixed mixed competition needs no new rank fold. Its original
      // staged support, live admission and continuation are still checked
      // by extend. A new full slot always competes with the staged roots.
      const nativeOnly = roots.length !== closed.ranked ||
        observeRank && !!closed.best && (!domain || closed.domain !== domain || closed.fixed !== fixed);
      if (closed.extend(nativeOnly)) {
        if (nativeOnly) {
          closed.observedOwner = !!lexicalClosure?.compareOwnedRoots;
          closed.fixed = fixed;
          closed.domain = domain;
          if (closed.neutral) closed.neutral = closed.neutral === neutral ? admitted(closed.ranked) : undefined;
          const replay = observeRank && !closed.neutral;
          let winner = replay ? undefined : closed.best;
          for (let i = replay ? 0 : closed.ranked; i < roots.length; i++) {
            const candidate = signs[roots[i]];
            if (prefer(candidate, winner)) winner = candidate;
          }
          closed.best = winner;
          closed.ranked = roots.length;
        }
        return closed.best ? { signs, best: closed.best } : { signs };
      }
    }
    closed = undefined;
    return selectStagedBest(context, grammar, stagedRules, signs, limit, orders,
      ownedSource, featureCount, projectRootRanks, prefer, sourceSections, forestRelations, options.bestOnly === true, deductions,
      deferred, requireComplete, liveScope,
      fragmentDomain && (() => fragmentDomain(context, byStart)), roots,
      incremental && roots ? (best, extend, through, replaceBlocked) => {
        closed = { sections, best, ranked: roots.length, cut: !!deferred, extend, through, replaceBlocked,
          observedOwner: !!lexicalClosure?.compareOwnedRoots, fixed, domain, neutral: admitted(0) };
      } : undefined, currentPair, receiver, dependencyCut);
  }
  } finally {
    closeObservations?.();
  }
}
