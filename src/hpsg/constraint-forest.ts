import { DaughterRoleRows } from "./daughter-role-incidence";
import { nativeCombinationStrategies, requireNativePairProof, type NativePairProof } from "./native-combination-registry";
import { ObligationAgenda } from "./obligation-agenda";
import type { NativeUnificationSource } from "./unification";
import type { HpsgChartProvisional, HpsgChartProvisionalOwner } from "./chart";
import { evidenceLength } from "./evidence-history";
import { nativeDerivationReader, releaseBound, visitNativeSuccessor, type NativeDerivation, type NativeDerivationDomain, type NativeChoiceCut } from "./agenda-derivations";
import { compareAgendaOrder, pairAgendaOrder, type AgendaOrder, type SignAgendaOrder } from "./agenda-order";
import { NativeDemandLedger, NativePostingOrder, type PostingPairs, type NativePostingSupport, type NativePostingSelection, type NativePostingPairSelection, type NativePostingLifetime } from "./native-demand";
import { NativeIncidenceOwnership, type NativeIncidenceSelector } from "./native-incidence-ownership";
import { compileDaughterPlan, DaughterRelationIndex, type CompiledDaughterPlan, type DaughterFactor, retireDaughter } from "./daughter-relation";
import type { HpsgActiveConstraint, HpsgDaughterProjectionInputs, HpsgSourceBoundProof, HpsgNativeRankSource, HpsgGrammar, HpsgMotherAcceptance, HpsgNativePayload, HpsgPhraseRule, HpsgSign, HpsgSynsem, HpsgType } from "./signature";
import type { DeferredLeaves } from "./daughter-demand";
import { NativePacking } from "./native-relation-admission";
import { equalFeatureGraphs, HPSG_TYPE_SYSTEM, type HpsgFeatureValue } from "./type-system";

/** Exact deductions shared by consecutive selections within one chart.
 * New supports can remove a daughter or change its priority. A stored
 * mother still needs both live daughters and fresh admission in this pass. */
interface StableDeduction {
  left: HpsgSign; right: HpsgSign;
  mother: HpsgSign | ((accept: HpsgMotherAcceptance) => HpsgSign | undefined);
}
export type ForestDeductions<TContext> = Map<HpsgPhraseRule<TContext>, {
  plan: CompiledDaughterPlan;
  failures?: FailedPairs;
  actual: WeakMap<object, false | StableDeduction>;
  inventory?: { features: number; leaves: WeakMap<HpsgSign, StructuralTerm> };
  hashes?: NativePacking;
}> & {
  /** One original structural graph for this chart; each selection has fresh live state. */
  graph?: ReturnType<typeof constraintForest<TContext>>;
};

/** The common Work frontier viewed by one receiving consumer. */
export interface ForestSourceReader {
  peek(): AgendaOrder | undefined;
  take(): boolean;
  close(): void;
}

/** One actual ordinary chart demand. Its counterpart is still an original
 * carrier source until the receiving query and source request select it. */
export interface ForestOrdinaryRequest<TContext> {
  readonly rule: HpsgPhraseRule<TContext>;
  readonly plan: CompiledDaughterPlan;
  readonly current: HpsgSign;
  readonly neighborsOnLeft: boolean;
  readonly boundary: number;
  live(): boolean;
}

/** Pure constraints have no live agenda state. Each term belongs to one
 * exact span. A changed leaf ordinal or rank interpretation starts a new
 * term, even when the grammar would pack it under the previous key. */
interface StructuralTerm {
  active: HpsgActiveConstraint;
  identity?: number;
  roles?: { left: number; right: number };
  joins?: WeakMap<StructuralTerm, StructuralTerm | false>;
}

export type ForestDaughterRelations<TContext> = Map<HpsgPhraseRule<TContext>,
  CompiledDaughterPlan>;

/** One original Work's read observation. The providing owner must bind all
 * mutable admission and producing reads, including absent values, to their
 * original publications. A captured list's size is not that proof. */
export interface ConstraintWorkObservation {
  current(): boolean;
  run<T>(compute: () => T, accept: HpsgMotherAcceptance): T;
  /** Actual successful mother acceptance precedes its own index publication. */
  accepted(): boolean;
  close(): void;
}

/** A sealed cover can choose an equivalent association of the original
 * production. True requests its ordinary (uncontracted) deduction, false
 * removes a redundant association. Neither can license a daughter pair. */
export interface ForestSourceAssociation {
  readonly production: object;
  retain(left: HpsgActiveConstraint, right: HpsgActiveConstraint): boolean | undefined;
  roles(active: HpsgActiveConstraint, original: { left: number; right: number }): { left: number; right: number };
}

/** The issuing chart's current domain and outside predicates. A refusal
 * belongs to this live request, never to the pure deduction table. */
export type ForestSpanAdmission = ((start: number, end: number,
  observe?: HpsgMotherAcceptance["observeLive"]) => boolean) & {
  /** A sealed lexical cover can prove a permanent absence, independently
   * of any live source publication. A false result never enters deferral. */
  readonly sealed?: {
    /** Original chart constituents with independently closed local dependencies. */
    readonly constituents?: readonly HpsgSign[];
    readonly association?: ForestSourceAssociation;
    admits(start: number, end: number): boolean;
    end(start: number): number;
    splits?(start: number, end: number): readonly number[] | undefined;
    /** A registered operation can require a complete local dependency at this boundary. */
    admitsOperation?(operation: object, start: number, split: number, end: number): boolean;
    /** Compare fully observed independent daughters before their product. */
    admitsOperands?(left: HpsgSign | NativeUnificationSource, right: HpsgSign | NativeUnificationSource): boolean;
  };
  /** The original source may prove all spans open through its actual gate. */
  unrestricted?(): boolean;
};
export interface ConstraintSpanObservation { read(): boolean; close(): void }

export interface ConstraintPairAdmission<TContext> {
  (rule: HpsgPhraseRule<TContext>, left: HpsgSign, right: HpsgSign, accept: HpsgMotherAcceptance): boolean;
  /** A source-owned proof for every pair of this rule, including refusals.
   * Missing or invalidated proofs retain the current checks and full query. */
  unchanged?(rule: HpsgPhraseRule<TContext>): (() => boolean) | undefined;
  /** The original chart owns this staged span source and its exact reads. */
  bindSpan?(source: ForestSpanAdmission | undefined): void;
  observeSpan?(rule: HpsgPhraseRule<TContext>, owner: object, start: number, end: number,
    changed: () => void): ConstraintSpanObservation;
  /** A retained native scope query owns both accepted and refused source reads.
   * This does not enable unqualified observation of producing Work. */
  observeScope?(rule: HpsgPhraseRule<TContext>, owner: object,
    changed: () => void): ConstraintWorkObservation;
  native?(rule: HpsgPhraseRule<TContext>, left: NativeUnificationSource,
    right: NativeUnificationSource, accept: HpsgMotherAcceptance): boolean;
  /** Bind this actual Work to the same complete read owner as the native
   * producer and admission. Omit when that owner has not proved its reads. */
  observe?(rule: HpsgPhraseRule<TContext>, work: object,
    changed: () => void): ConstraintWorkObservation | undefined;
  /** Publish an actual forest-owned slot through the issuing chart's Signals. */
  writeLiveProperty?(target: object, key: unknown, before: unknown, after: unknown): void;
}

// Index permanent failures by the same two directional ports as the
// deduction table. A new witness changes the evidence of a success,
// but cannot turn a pure failure of interchangeable inputs into a sign.
// Equal prefixes certify the same excluded partners. Different arrival
// orders can split a run but cannot add a partner to it.
interface FailurePrefix { next?: WeakMap<object, FailurePrefix> }
interface FailureRow { prefix: FailurePrefix; partners: WeakSet<object> }
interface FailedRun {
  row: FailureRow; prefix: FailurePrefix; count: number; after?: ConstraintEdge;
}
class FailedPairs {
  private readonly empty: FailurePrefix = {};
  private readonly left = new WeakMap<object, FailureRow>();
  private readonly right = new WeakMap<object, FailureRow>();
  private readonly pending: object[] = [];

  record(a: object, b: object) { this.pending.push(a, b); }

  // Build rows only on reopening. Every recorded failure is consumed once.
  advance() {
    for (let i = 0; i < this.pending.length; i += 2) {
      const a = this.pending[i], b = this.pending[i + 1];
      this.add(this.left, a, b);
      this.add(this.right, b, a);
    }
    this.pending.length = 0;
    return this;
  }

  private add(side: WeakMap<object, FailureRow>, port: object, other: object) {
    let row = side.get(port);
    if (!row) side.set(port, row = { prefix: this.empty, partners: new WeakSet() });
    row.partners.add(other);
    const next = row.prefix.next ??= new WeakMap();
    let prefix = next.get(other);
    if (!prefix) next.set(other, prefix = {});
    row.prefix = prefix;
  }

  row(port: object, left: boolean) {
    return (left ? this.left : this.right).get(port);
  }

  run(port: object, left: boolean, after?: ConstraintEdge): FailedRun | undefined {
    const row = this.row(port, left);
    if (!row) return;
    const rest = left ? after?.failedLeft : after?.failedRight;
    const prefix = row.prefix;
    if (rest?.prefix === prefix) return { row, prefix, count: rest.count + 1, after: rest.after };
    return { row, prefix, count: 1, after };
  }
}

export interface ConstraintEdge {
  failedLeft?: FailedRun; failedRight?: FailedRun;
  left: ConstraintNode; right: ConstraintNode;
  /** The exact pure result of this original producing edge. */
  active?: HpsgActiveConstraint;
  /** Actual input I and current obligations of this original producing incidence. */
  readonly projectionInputs?: HpsgDaughterProjectionInputs;
  position?: number;
  leftQuery?: ConstraintQueryRow; rightQuery?: ConstraintQueryRow;
  leftSource?: ConstraintSourceHandle; rightSource?: ConstraintSourceHandle;
  mother?: ConstraintNode; nextLeft?: ConstraintEdge; nextRight?: ConstraintEdge;
}
/** The actual production owns construction, rank and consumer observations.
 * A receiving interface never replaces the correlated source daughters. */
export interface ConstraintProducer {
  readonly plan: CompiledDaughterPlan;
  readonly rule: number;
  readonly ranking?: { scoreIncrement: number; evidenceIncrement: number };
  readonly delivery: DaughterRelationIndex<Operand>;
  readonly output: LiveValue[];
  publishOutput(): HpsgSign[];
  retireOutput(slot: number, value: Operand): void;
  publishFragment(value: LiveValue, deliver: (slots: HpsgSign[], index: number) => void): void;
  /** Original support observed by this explicit producing-current request.
   * Every actual current row, including unknown rows, retains its original
   * source conjunction. Raw requests keep their independent source support.
   * The caller captures immutable cuts after the carrier drains; self-input
   * projection is not a proof about this output's existence. */
  currentSources?(node: ConstraintNode, partial?: boolean): readonly ConstraintSourceHandle[];
  receive(value: LiveValue): void;
  receiveEdge(edge: ConstraintEdge, arrival?: LiveValue, inputs?: ReadonlySet<InputWake>): void;
  discover(node: ConstraintNode): void;
  request(requests: readonly ConstraintRequest[]): void;
  inputs(edge: ConstraintEdge): InputDomains | undefined;
  supportsEdge(edge: ConstraintEdge): boolean;
  step(work: Work): LiveValue | undefined;
  resume(node: ConstraintNode | undefined, cursor: Cursor): void;
  readonly failures?: FailedPairs;
  readonly deferMother?: HpsgMotherAcceptance["deferMother"];
  prior?(left: HpsgSign, right: HpsgSign): false | StableDeduction | undefined;
  continues(sign: HpsgSign, left: HpsgSign, right: HpsgSign): boolean;
  admits(left: HpsgSign, right: HpsgSign): boolean;
  port(sign: HpsgSign, left: boolean): object;
  needsNativeLeft?(right: HpsgSign): boolean;
  /** Sign replay cannot cross the native payload publication boundary. */
  realize(left: HpsgSign, right: HpsgSign, accept: HpsgMotherAcceptance,
    pendingAccept?: { called: boolean }, order?: AgendaOrder): HpsgSign | undefined;
  realize(left: HpsgSign | Operand, right: HpsgSign | Operand, accept: HpsgMotherAcceptance,
    pendingAccept?: { called: boolean }, order?: AgendaOrder): HpsgSign | NativeUnificationSource | undefined;
}
/** An immutable original-source request. Absence of a domain is explicit whole support. */
export interface ConstraintRequest {
  readonly node: ConstraintNode;
  readonly domain?: ConstraintQueryDomain;
}
interface InputDomains {
  readonly left?: ConstraintQueryDomain;
  readonly right?: ConstraintQueryDomain;
}
/** One original incidence under a particular correlated request. */
const unrestrictedInputs: InputDomains = {};
interface IncidenceRequest extends InputDomains {
  readonly edge: ConstraintEdge;
  readonly request: ConstraintRequest;
  readonly history: (IncidenceActivation & { readonly inputs: InputDomains })[];
  ownershipPending?: boolean;
  left?: ConstraintQueryDomain;
  right?: ConstraintQueryDomain;
}
/** Directional membership in the original paired request relation. Entries
 * retain the first source activation, independently of when Work is offered. */
interface IncidenceActivation {
  readonly incidence: IncidenceRequest;
  readonly at: number;
}
interface IncidencePosting {
  readonly id: number;
  readonly members: Set<IncidenceRequest>;
}
interface IncidenceRequests {
  readonly clauses: IncidenceRequest[];
  leftCount: number; rightCount: number;
  ownership?: NativeIncidenceOwnership<IncidenceActivation>;
  /** Actual changes to this original edge ownership publication. */
  ownershipVersion: number;
  left?: WeakMap<Operand, IncidencePosting>;
  right?: WeakMap<Operand, IncidencePosting>;
  leftOrder?: NativePostingSupport<Operand>;
  rightOrder?: NativePostingSupport<Operand>;
}
interface SourceReceiver {
  readonly receive: (sign: HpsgSign) => void;
  readonly seen: WeakSet<HpsgSign>;
  active: boolean;
}
interface RequestedSource extends ConstraintRequest {
  readonly incidences: IncidenceRequest[];
  readonly byEdge: Map<ConstraintEdge, Set<IncidenceRequest>>;
  readonly unsubscribe: (() => void)[];
  receivers?: Set<SourceReceiver>;
  receiverAnchor?: ConstraintQueryRow;
  receiverOrder?: number;
  watched?: WeakSet<ConstraintEdge>;
  expanded?: boolean;
  complete?: boolean;
  through: number;
}
/** A source revision and a captured proof reader retain their exact owner
 * through the existing carrier queue. Neither opens unrelated old scopes. */
type InputWake =
  | { readonly kind: "source"; readonly request: RequestedSource; readonly edge: ConstraintEdge }
  | { readonly kind: "proof"; readonly incidence: IncidenceRequest };
interface ReceivingSources {
  order: number;
  readonly wildcard: Set<RequestedSource>;
  readonly queries: Map<ConstraintQueryProofObservation, Map<string, Set<RequestedSource>>>;
  /** Only publications currently on the stack retain this append tail. */
  readonly publishing: Set<(source: RequestedSource, order: number) => void>;
}
interface RequestedOutput {
  partial: boolean;
  through: number;
  readonly cuts: Map<ConstraintSourceHandle, ConstraintQueryDomain>;
  readonly pending: Set<ConstraintSourceHandle>;
  readonly unsubscribe: (() => void)[];
}
export interface ConstraintNode {
  id: number; start: number; end: number; active: HpsgActiveConstraint;
  /** Append-only original supports. Readers capture an immutable end, never the growing array length. */
  nativeChoices?: readonly HpsgSign[];
  /** An explicitly selected sealed body; never a representative of nativeChoices. */
  leaf?: HpsgSign;
  edges: ConstraintEdge[];
  live?: LiveValue[];
  /** Existing native signs form an input relation until an actual pair uses them. */
  nativeValues?: LiveValue[];
  nativeDemanded?: boolean;
  nativeDeferred?: boolean;
  producer?: ConstraintProducer;
  term?: StructuralTerm;
  only?: HpsgSign;
  impossible?: boolean;
  incidence?: ConstraintIncidence | Map<ConstraintProducer, ConstraintIncidence>;
  selection?: number;
  roles?: { left: number; right: number };
  omitted?: { score: number; minEvidence: number };
  bound?: { score: number; evidence: number; minimumEvidence: number; integral: boolean };
  /** The original root owner retains pending rank and requested raw-source observations. */
  rootRankChanged?: () => void;
}
/** Index the original native input order once per immutable choice
 * snapshot. Successive fragment bands read the same input relation. */
/** A query class is a view of one original source cell. Its alternatives
 * retain the actual native index or one original producing edge together
 * with BOTH child restrictions. It is never a representative native sign. */
export interface ConstraintQueryRow {
  readonly node: ConstraintNode;
  readonly active?: HpsgActiveConstraint;
  readonly term?: StructuralTerm;
  readonly query: NonNullable<CompiledDaughterPlan["currentQuery"]>;
  /** The actual factory and proof accessor own this pure observation. */
  readonly proofObservation: ConstraintQueryProofObservation;
  readonly native: Map<number, object | null>;
  readonly arms: Map<ConstraintEdge, ConstraintQueryArm[]>;
  supportReaders?: Set<(edge?: ConstraintEdge, nativeIndex?: number) => void>;
}
export interface ConstraintQueryProofObservation {
  /** null is unresolved; false is exact empty. Neither is a selected payload. */
  observe<P extends object>(proof: P, access: ConstraintProofAccess<P>): HpsgActiveConstraint | null | false;
  releaseProofs(access: object): void;
}
export interface ConstraintQueryArm {
  readonly edge: ConstraintEdge;
  readonly left: ConstraintQueryRow;
  readonly right: ConstraintQueryRow;
}
/** Structural specialization of the ordered reader's original-source domain.
 * Each child pair is correlated and retains the original producing edge. */
export interface ConstraintQueryDomain extends NativeDerivationDomain<ConstraintNode, ConstraintEdge> {
  readonly node: ConstraintNode;
  /** Existing original-node/query-conjunction slot, stable across snapshots. */
  readonly scope: object;
  /** Captured position in this scope's original paired-entry history. */
  readonly revision: number;
  /** Captured cursor in this scope\'s original edge-change trail. */
  readonly edgeThrough: number;
  /** Immutable canonical conjunction; every row remains necessary. */
  readonly rows: readonly ConstraintQueryRow[];
  /** Initial current pairs, or forward changes since the same scope's
   * previously activated cut. An older cut adds no work to a later one;
   * its own originalEdges/daughters still retain exact historical support. */
  changesSince(previous?: ConstraintQueryDomain): Iterable<ConstraintQueryChange>;
  /** Read the first original source position supporting this exact proof.
   * The returned observation follows this source scope; compare its position
   * with this immutable domain's revision before admitting a proof. */
  proofSupport<P extends object>(proof: P, access: ConstraintProofAccess<P>): ConstraintProofSupport;
  /** End this accessor's actual-proof epoch across this original query
   * factory, releasing negative proof subscriptions on a Work reset. */
  releaseProofs(access: object): void;
  leafChoices(): NativeChoiceCut;
  originalEdges(): Iterable<ConstraintEdge>;
  daughters(edge: ConstraintEdge): Iterable<{
    left: ConstraintQueryDomain; right: ConstraintQueryDomain;
  }>;
}
export interface ConstraintProofAccess<P extends object> {
  node(proof: P): ConstraintNode;
  nativeIndex(proof: P): number | undefined;
  edge(proof: P): ConstraintEdge | undefined;
  left(proof: P): P | undefined;
  right(proof: P): P | undefined;
}
export interface ConstraintProofSupport {
  readonly revision: number | undefined;
  /** As with source onChange, queue the actual consumer here and read only
   * after the original source update has drained. */
  onChange(changed: () => void): () => void;
}
export interface ConstraintQueryChange {
  readonly edge: ConstraintEdge;
  readonly previous?: QueryDomainPair;
  readonly current: QueryDomainPair;
}
interface QueryDomainVersion extends ConstraintQueryChange {
  readonly revision: number;
  readonly position: number;
}
/** A canonical existing source restriction. Producing edges retain this
 * live handle; actual readers capture an immutable domain only on request. */
export interface ConstraintSourceHandle {
  readonly node: ConstraintNode;
  readonly scope: object;
  snapshot(): ConstraintQueryDomain;
  /** True is immediately nonempty and does not call ready. False retains
   * this callback once until the same original source fact becomes nonempty. */
  whenNonempty(ready: () => void): boolean;
  /** Coalesced invalidation of this exact source scope. Enqueue the original
   * request here; capture its next immutable cut after the update drains. */
  onChange(changed: () => void): () => void;
}
export interface ConstraintSourceGroup extends ConstraintSourceHandle {
  include(edge: ConstraintEdge): boolean;
}
interface QueryMode {
  readonly operation: object;
  readonly obligation: QueryObligation;
}
interface QuerySourceGroup {
  readonly node: ConstraintNode;
  readonly edges: Set<ConstraintEdge>;
  readonly facts: Set<QueryJointFact>;
  readonly domains: Set<QueryDomainSlot>;
  readonly proofReaders: Map<ConstraintEdge, Set<() => void>>;
}
interface QueryRestrictions {
  readonly sources?: readonly ConstraintSourceHandle[];
  readonly modes?: readonly QueryMode[];
  readonly groups?: readonly QuerySourceGroup[];
}
interface QueryDomainPair {
  readonly left: ConstraintQueryDomain;
  readonly right: ConstraintQueryDomain;
}
interface QueryDomainEntry {
  readonly left: QueryJointFact;
  readonly right: QueryJointFact;
  readonly versions: QueryDomainVersion[];
  readonly invalidate: () => void;
  leftSlot?: QueryDomainSlot;
  rightSlot?: QueryDomainSlot;
  eligible: boolean;
}
interface QueryDomainBucket {
  readonly through: number[];
  readonly pending: Set<QueryDomainEntry>;
  readonly pairs: Map<QueryJointFact, Map<QueryJointFact, QueryDomainEntry>>;
  readonly entries: QueryDomainEntry[];
  readonly cuts: { revision: number; length: number }[];
  eligible: boolean;
}
interface QueryDomainSlot extends ConstraintSourceHandle {
  sourceGroups?: Map<string, ConstraintSourceGroup>;
  readonly fact: QueryJointFact;
  current?: ConstraintQueryDomain;
  readonly native: number[];
  readonly nativePending: Set<number>;
  readonly nativePositions: Map<number, number>;
  readonly nativeProofReaders: Map<number, Set<() => void>>;
  position: number;
  dirty: boolean;
  revision: number;
  readonly pending: Set<ConstraintEdge>;
  readonly buckets: Map<ConstraintEdge, QueryDomainBucket>;
  readonly eligible: ConstraintEdge[];
  readonly changes: QueryDomainVersion[];
  readonly proofReaders: Map<ConstraintEdge, Set<() => void>>;
  readonly parents: Set<() => void>;
  invalidate(edge?: ConstraintEdge, nativeIndex?: number): void;
}
type QueryObligation = "plain" | "required";
interface QueryPartition {
  readonly node: ConstraintNode;
  readonly identity: number;
  queryReady: boolean;
  sourceThrough: number;
  sourceNativeThrough: number;
  nativeThrough: number;
  readonly nativeReaders: Map<number, Set<() => void>>;
  readonly sourceFacts: Set<QueryJointFact>;
  readonly sourceDomains: Set<QueryDomainSlot>;
  readonly rows: ConstraintQueryRow[];
  readonly keys: Map<string, ConstraintQueryRow>;
  readonly dependents: QueryEdgeState[];
  through: number;
  unknown?: ConstraintQueryRow;
  readonly unresolved: boolean;
}
interface QueryEdgeState {
  readonly owner: QueryPartition;
  readonly edge: ConstraintEdge;
  readonly left: QueryPartition;
  readonly right: QueryPartition;
  readonly before?: QueryEdgeAxis;
  readonly after?: QueryEdgeAxis;
  leftThrough: number;
  rightThrough: number;
  pending: boolean;
}
interface QueryEdgeAxis {
  readonly pinned?: ConstraintQueryRow | null;
  through: number;
  readonly rows: ConstraintQueryRow[];
}
interface QueryJointPair {
  readonly left: QueryJointFact;
  readonly right: QueryJointFact;
  readonly invalidate: () => void;
}
interface QueryJointEdge {
  unsplit?: QueryJointPair;
  readonly through: number[];
  readonly pending: Set<QueryJointPair>;
  readonly pairs: Map<QueryJointFact, Map<QueryJointFact, QueryJointPair>>;
}
interface QueryJointFact {
  readonly node: ConstraintNode;
  readonly modes: readonly QueryMode[];
  readonly groups: readonly QuerySourceGroup[];
  readonly rows: readonly ConstraintQueryRow[];
  readonly compatible: boolean;
  readonly pending: Set<ConstraintEdge>;
  readonly nativePending: Set<number>;
  readonly edges: Map<ConstraintEdge, QueryJointEdge>;
  readonly readers: Set<() => void>;
  readonly snapshots: Set<() => void>;
  readonly readiness: Set<() => void>;
  readySources?: Set<() => void>;
  queued: boolean;
  invalidate(edge?: ConstraintEdge, nativeIndex?: number): void;
  valid: boolean;
  value: boolean;
}

/** Refine only demanded source expressions using the receiving plan's
 * declared pure query. Closed payload alternatives do not enter its joins.
 * Source-edge notifications and new query-I rows advance affected incidences;
 * adding another D arm to an existing row does not repeat a pure equation. */
export function constraintCurrentQuery(plan: CompiledDaughterPlan,
  changed?: (node: ConstraintNode, row: ConstraintQueryRow, kind: "interface" | "support") => void,
  sourceChanged?: (node: ConstraintNode) => void) {
  const query = plan.currentQuery!;
  const partitions = new WeakMap<ConstraintNode, QueryPartition>();
  const native = new WeakMap<HpsgSign, { current: object; active: HpsgActiveConstraint } | null>();
  const terms = new Map<string, Map<string, StructuralTerm>>();
  const deductions = new WeakMap<object, Map<string | undefined,
    WeakMap<StructuralTerm, WeakMap<StructuralTerm, StructuralTerm | false | null>>>>();
  const pending: (QueryEdgeState | QueryJointFact)[] = [];
  let through = 0;
  const notifications = new Map<ConstraintQueryRow | ConstraintNode | QueryJointFact,
    "interface" | "support" | "source" | "ready">();
  let draining = false;
  const stats = { native: 0, pairs: 0, rows: 0, arms: 0, sourceEdges: 0, witnesses: 0, transfers: 0,
    unaryPortVisits: 0, impossiblePorts: 0, sourcePairVisits: 0,
    jointFacts: 0, jointRows: 0, jointArms: 0, jointArmVisits: 0, jointEdgeVisits: 0,
    domainSnapshots: 0, domainPairs: 0, domainEdgeVisits: 0, domainArmVisits: 0, domainOutputPairs: 0, sourceWitnesses: 0, readinessChecks: 0, readinessNotifications: 0, domainDeltaVisits: 0,
    sourceProofStates: 0, sourceProofSteps: 0, sourceProofPairs: 0, sourceProofWakeups: 0, sourceProofVersionVisits: 0, sourceProofNativeChoices: 0, sourceAnchorProbes: 0, domainNativeVisits: 0, sourceProofObservations: 0, sourceProofObservationVisits: 0 };
  const jointIds = new WeakMap<object, number>();
  const jointFacts = new Map<string, QueryJointFact>();
  const unaryJoint = new WeakMap<ConstraintQueryRow, QueryJointFact>();
  type PairMemo = WeakMap<ConstraintQueryRow, WeakMap<ConstraintQueryRow, QueryJointFact>>;
  const sourceIndependentPairs: PairMemo = new WeakMap();
  interface SourceJoints {
    readonly pinned?: Set<ConstraintQueryRow>;
    readonly additions: WeakMap<ConstraintQueryRow | QueryJointFact, QueryJointFact>;
    pairs?: PairMemo;
  }
  const sourceJoints = new WeakMap<QueryJointFact, SourceJoints>();
  let nextJointId = 0, nextPartitionId = 0;
  const domains = new WeakMap<QueryJointFact, QueryDomainSlot>();

  function term(active: HpsgActiveConstraint, start: number, end: number) {
    const span = start + ":" + end;
    let keys = terms.get(span);
    if (!keys) terms.set(span, keys = new Map());
    let known = keys.get(active.key);
    if (!known) keys.set(active.key, known = { active });
    return known;
  }
  function schedule(edge: QueryEdgeState) {
    if (!edge.pending) { edge.pending = true; pending.push(edge); }
  }
  function invalidate(fact: QueryJointFact, edge?: ConstraintEdge, nativeIndex?: number) {
    // Existence is monotone within this original immutable source epoch.
    // Failed conjunctions retain progress on every unaffected original edge.
    if (fact.value || !fact.compatible) return;
    if (nativeIndex !== undefined && fact.rows.length > 1) fact.nativePending.add(nativeIndex);
    if (edge) {
      for (const group of fact.groups) if (!group.edges.has(edge)) return;
      fact.pending.add(edge);
    }
    if ((fact.readiness.size || fact.readySources?.size) && !fact.queued) {
      fact.queued = true; pending.push(fact);
    }
    if (!fact.valid) return;
    fact.valid = false;
    for (const notify of fact.snapshots) notify();
    for (const notify of fact.readers) notify();
  }
  function supportChanged(value: ConstraintQueryRow, kind: "interface" | "support",
    edge?: ConstraintEdge, nativeIndex?: number) {
    if (!notifications.has(value) || kind === "interface") notifications.set(value, kind);
    if (value.supportReaders) for (const invalidate of value.supportReaders) invalidate(edge, nativeIndex);
  }
  function row(partition: QueryPartition, value: StructuralTerm | null) {
    let result = value ? partition.keys.get(value.active.key) : partition.unknown;
    if (result) return result;
    result = { node: partition.node, active: value?.active, term: value ?? undefined, query, proofObservation,
      native: new Map(), arms: new Map() };
    if (value) partition.keys.set(value.active.key, result);
    else partition.unknown = result;
    partition.rows.push(result); stats.rows++;
    for (const dependent of partition.dependents) schedule(dependent);
    supportChanged(result, "interface");
    return result;
  }
  function descriptor(node: ConstraintNode) {
    const source = node.producer!.plan;
    return source.constraint?.production ?? source.production!;
  }
  function compose(edge: ConstraintEdge, left: StructuralTerm, right: StructuralTerm) {
    // Source-I observations must be invariant under the original packing.
    // Exact newly observed counts come from child query I, not this cell.
    const active = edge.active;
    const producer = descriptor(edge.mother!);
    let source = deductions.get(producer);
    if (!source) deductions.set(producer, source = new Map());
    // term() interns each daughter by its exact original span and active
    // key, including when observing a selected proof. The ordered pair
    // already fixes start, split and end. Keep absent production I distinct.
    const key = active?.key;
    let pairs = source.get(key);
    if (!pairs) source.set(key, pairs = new WeakMap());
    let rights = pairs.get(left);
    if (!rights) pairs.set(left, rights = new WeakMap());
    const known = rights.get(right);
    if (known !== undefined) return known;
    stats.pairs++;
    const published = active && edge.mother!.producer!.plan.constraint?.publishedCurrent?.(query.operation, active);
    const result = published ? query.classify(published) : query.compose(producer, active, left.active, right.active,
      edge.left.start, edge.left.end, edge.right.end);
    const value = result === null ? null : result === undefined ? false :
      term(result, edge.left.start, edge.right.end);
    rights.set(right, value);
    return value;
  }
  function edgeAxis(partition: QueryPartition, required?: ConstraintQueryRow,
    original?: ConstraintSourceHandle): QueryEdgeAxis | undefined {
    if (!required && !original) return;
    const fact = original && (original as QueryDomainSlot).fact;
    let pinned: ConstraintQueryRow | null | undefined = required?.query === query ? required : undefined;
    if (required && required.node !== partition.node ||
        fact && (fact.node !== partition.node || !fact.compatible)) pinned = null;
    if (pinned !== null && fact) for (const row of fact.rows) {
      if (row.query !== query) continue;
      if (pinned && pinned !== row) { pinned = null; break; }
      pinned = row;
    }
    return { pinned, through: 0, rows: [] };
  }
  function addEdge(owner: QueryPartition, edge: ConstraintEdge) {
    const left = ensure(edge.left), right = ensure(edge.right);
    const state: QueryEdgeState = { owner, edge, left, right,
      before: edgeAxis(left, edge.leftQuery, edge.leftSource),
      after: edgeAxis(right, edge.rightQuery, edge.rightSource),
      leftThrough: 0, rightThrough: 0, pending: false };
    left.dependents.push(state); right.dependents.push(state);
    schedule(state); stats.sourceEdges++;
  }
  function sourcePartition(node: ConstraintNode): QueryPartition {
    let partition = partitions.get(node);
    if (!partition) {
      partition = { node, identity: nextPartitionId++, queryReady: false,
        sourceThrough: node.edges.length, sourceNativeThrough: node.nativeChoices?.length ?? (node.leaf ? 1 : 0),
        nativeThrough: 0, nativeReaders: new Map(), sourceFacts: new Set(), sourceDomains: new Set(),
        rows: [], keys: new Map(), dependents: [], through: 0,
        get unresolved() { return this.unknown !== undefined; } };
      partitions.set(node, partition);
    }
    return partition;
  }
  function advanceSource(partition: QueryPartition) {
    const count = partition.node.nativeChoices?.length ?? (partition.node.leaf ? 1 : 0);
    for (; partition.sourceNativeThrough < count; partition.sourceNativeThrough++) {
      const index = partition.sourceNativeThrough;
      for (const fact of partition.sourceFacts) fact.invalidate(undefined, index);
      for (const slot of partition.sourceDomains) slot.invalidate(undefined, index);
      const readers = partition.nativeReaders.get(index);
      if (readers) {
        partition.nativeReaders.delete(index);
        for (const notify of readers) notify();
      }
    }
    for (; partition.sourceThrough < partition.node.edges.length; partition.sourceThrough++) {
      const edge = partition.node.edges[partition.sourceThrough];
      for (const fact of partition.sourceFacts) fact.invalidate(edge);
      for (const slot of partition.sourceDomains) slot.invalidate(edge);
    }
  }
  function nativeValue(sign: HpsgSign) {
    let value = native.get(sign);
    if (value === undefined) {
      stats.native++;
      const current = query.native(sign);
      const active = current === null ? null : query.classify(current);
      value = current === null || active === null ? null : { current, active };
      native.set(sign, value);
    }
    return value;
  }
  function ensure(node: ConstraintNode): QueryPartition {
    const partition = sourcePartition(node);
    advanceSource(partition);
    partition.queryReady = true;
    const choices = node.nativeChoices ?? (node.leaf ? [node.leaf] : undefined);
    if (choices) while (partition.nativeThrough < choices.length) {
      const index = partition.nativeThrough++, value = nativeValue(choices[index]);
      const target = row(partition, value === null ? null : term(value.active, node.start, node.end));
      target.native.set(index, value === null ? null : value.current);
      supportChanged(target, "support", undefined, index);
    }
    for (; partition.through < node.edges.length; partition.through++)
      addEdge(partition, node.edges[partition.through]);
    return partition;
  }
  // Rows and groups publish append-only postings. Until every member
  // names this original edge there is no paired tuple, hence no cursor
  // or child dependency to retain. The missing member's own subscription
  // queues the edge again on publication, starting with the full first cut.
  function hasSourceArms(fact: QueryJointFact, edge: ConstraintEdge): boolean {
    for (const group of fact.groups) if (!group.edges.has(edge)) return false;
    for (const row of fact.rows) if (!row.arms.has(edge)) return false;
    return true;
  }
  /** Each new arm tuple is visited once. The first newly appended axis
   * separates disjoint delta rectangles; earlier axes use their old extent.
   * Retrying a changed child conjunction is owned by its exact paired record. */
  function newArmTuples(through: number[], rows: readonly ConstraintQueryRow[], edge: ConstraintEdge,
    visit: (left: ConstraintQueryRow[], right: ConstraintQueryRow[]) => boolean): boolean {
    if (!rows.length) {
      if (through.length) return false;
      through.push(1);
      return visit(edge.leftQuery ? [edge.leftQuery] : [], edge.rightQuery ? [edge.rightQuery] : []);
    }
    const arms: ConstraintQueryArm[][] = [], before: number[] = [], ends: number[] = [];
    for (let i = 0; i < rows.length; i++) {
      const values = rows[i].arms.get(edge)!;
      arms.push(values); before.push(through[i] ?? 0); ends.push(values.length);
      through[i] = values.length;
    }
    return nativeCombinationStrategies.correlatedArmDelta.run(before, ends, positions => {
      const left: ConstraintQueryRow[] = [], right: ConstraintQueryRow[] = [];
      if (edge.leftQuery) left.push(edge.leftQuery);
      if (edge.rightQuery) right.push(edge.rightQuery);
      for (let i = 0; i < arms.length; i++) {
        const arm = arms[i][positions[i]]; left.push(arm.left); right.push(arm.right);
      }
      return visit(left, right);
    });
  }
  function* nativeIndices(node: ConstraintNode): Iterable<number> {
    const length = node.nativeChoices?.length ?? (node.leaf ? 1 : 0);
    for (let i = 0; i < length; i++) yield i;
  }
  // This structural obligation is orthogonal to semantic query I. A seeded
  // original incidence is required; an unseeded incidence uses a disjoint
  // partition of its actual paired source supports. No native arm is deleted
  // merely because the current semantic view is empty.
  function childFacts(left: readonly ConstraintQueryRow[], right: readonly ConstraintQueryRow[],
    edge: ConstraintEdge, modes: readonly QueryMode[],
    visit: (left: QueryJointFact, right: QueryJointFact, split: boolean) => boolean): boolean {
    const leftModes: QueryMode[] = [], rightModes: QueryMode[] = [];
    let split = false;
    function choose(at: number): boolean {
      if (at === modes.length) {
        return visit(
          joint(left, edge.left, undefined, { modes: leftModes, sources: edge.leftSource ? [edge.leftSource] : undefined }),
          joint(right, edge.right, undefined, { modes: rightModes, sources: edge.rightSource ? [edge.rightSource] : undefined }), split);
      }
      const mode = modes[at];
      const seeded = edge.leftQuery?.query.operation === mode.operation ||
        edge.rightQuery?.query.operation === mode.operation;
      if (seeded) return mode.obligation === "plain" ? false : choose(at + 1);
      if (mode.obligation === "plain") {
        leftModes.push(mode); rightModes.push(mode);
        const found = choose(at + 1);
        leftModes.pop(); rightModes.pop();
        return found;
      }
      split = true;
      leftModes.push(mode);
      const found = choose(at + 1);
      leftModes.pop();
      if (found) return true;
      leftModes.push({ operation: mode.operation, obligation: "plain" }); rightModes.push(mode);
      const other = choose(at + 1);
      leftModes.pop(); rightModes.pop();
      return other;
    }
    return choose(0);
  }
  function joint(rows: readonly ConstraintQueryRow[], node = rows[0].node,
    obligation?: QueryObligation, restrictions?: QueryRestrictions): QueryJointFact {
    // Repeated exact source obligations reuse the original fact and its
    // monotone readiness. The full normalizer still owns a novel conjunction.
    const sources = restrictions?.sources;
    const simple = !obligation && !restrictions?.modes?.length && !restrictions?.groups?.length;
    const first = rows[0], second = rows[1];
    const unary = simple && rows.length === 1 && !sources?.length && first.node === node;
    let pairMemo: PairMemo | undefined;
    let additions: SourceJoints["additions"] | undefined, extension: ConstraintQueryRow | QueryJointFact | undefined;
    if (unary) {
      const existing = unaryJoint.get(first);
      if (existing) return readFact(existing);
    } else if (simple && sources?.length === 1 && sources[0].node === node) {
      // A seed and any daughter arms may name the very same row. The
      // original fact pins all its rows, modes, groups and compatibility.
      // Index one distinct extra requirement regardless of its multiplicity
      // or position. Different rows of the same query still have to agree.
      const source = (sources[0] as QueryDomainSlot).fact;
      let memo = sourceJoints.get(source);
      if (!memo) {
        memo = { pinned: source.rows.length > 1 ? new Set(source.rows) : undefined, additions: new WeakMap() };
        // Only a locally owned, compatible fact already has this query's
        // invalidation links. A foreign source still goes through joint().
        if (source.compatible && domains.has(source)) memo.additions.set(source, source);
        sourceJoints.set(source, memo);
      }
      extension = source;
      for (const row of rows) {
        if (row === extension || row === source.rows[0] || memo.pinned?.has(row)) continue;
        if (extension !== source) { extension = undefined; break; }
        extension = row;
      }
      if (extension) {
        additions = memo.additions;
        const existing = additions.get(extension);
        if (existing) return readFact(existing);
      } else if (rows.length === 2) pairMemo = memo.pairs ??= new WeakMap();
    } else if (simple && !sources?.length && rows.length === 2 && first.node === node && second.node === node) {
      pairMemo = sourceIndependentPairs;
    }
    if (pairMemo) {
      const existing = pairMemo.get(first)?.get(second);
      if (existing) return readFact(existing);
    }
    const values = new Set(rows), requestedModes = [...(restrictions?.modes ?? [])];
    const requestedGroups = [...(restrictions?.groups ?? [])];
    let compatible = true;
    if (obligation) requestedModes.push({ operation: query.operation, obligation });
    if (restrictions?.sources) for (const source of restrictions.sources) {
      const fact = (source as QueryDomainSlot).fact;
      if (source.node !== node || !fact.compatible) compatible = false;
      for (const value of fact.rows) values.add(value);
      for (const mode of fact.modes) requestedModes.push(mode);
      for (const group of fact.groups) requestedGroups.push(group);
    }
    function identity(value: object) {
      let id = jointIds.get(value);
      if (id === undefined) jointIds.set(value, id = nextJointId++);
      return id;
    }
    const ordered = Array.from(values, row => ({ id: identity(row), row }));
    ordered.sort((a, b) => a.id - b.id);
    const modeIndex = new Map<object, QueryMode>();
    for (const mode of requestedModes) {
      const prior = modeIndex.get(mode.operation);
      if (prior && prior.obligation !== mode.obligation) compatible = false;
      else modeIndex.set(mode.operation, mode);
    }
    const modes = Array.from(modeIndex.values()).sort((a, b) => identity(a.operation) - identity(b.operation));
    const groups = Array.from(new Set(requestedGroups)).sort((a, b) => identity(a) - identity(b));
    for (const group of groups) if (group.node !== node) compatible = false;
    const partition = sourcePartition(node);
    const key = partition.identity + ":" + Number(compatible) + ":" + ordered.map(value => value.id).join(",") +
      ":" + modes.map(mode => identity(mode.operation) + (mode.obligation === "plain" ? "p" : "r")).join(",") +
      ":" + groups.map(identity).join(",");
    let fact = jointFacts.get(key);
    if (!fact) {
      const values = ordered.map(value => value.row);
      const queries = values.length > 1 ? new Set<ConstraintQueryRow["query"]>() : undefined;
      for (const value of values) {
        if (value.node !== node || queries?.has(value.query)) compatible = false;
        queries?.add(value.query);
      }
      fact = { node, modes, groups, rows: values, compatible, pending: new Set(),
        nativePending: new Set(), edges: new Map(),
        readers: new Set(), snapshots: new Set(), readiness: new Set(), queued: false,
        invalidate: (edge, index) => invalidate(fact!, edge, index), valid: false, value: false };
      jointFacts.set(key, fact); stats.jointFacts++;
      if (compatible) {
        for (const value of values) {
          (value.supportReaders ??= new Set()).add(fact.invalidate); stats.jointRows++;
        }
        for (const group of groups) group.facts.add(fact);
        if (!groups.length && !values.length) partition.sourceFacts.add(fact);
        if (values.length > 1 && nativeFact(fact))
          for (const index of nativeCandidates(fact)) fact.nativePending.add(index);
        if (groups.length || values.length !== 1 || modes.length)
          for (const edge of supportEdges(fact)) fact.pending.add(edge);
      }
    }
    if (unary) unaryJoint.set(first, fact);
    if (additions && extension) additions.set(extension, fact);
    if (pairMemo) {
      let supports = pairMemo.get(first);
      if (!supports) pairMemo.set(first, supports = new WeakMap());
      supports.set(second, fact);
    }
    return readFact(fact);
  }
  function supportEdges(fact: QueryJointFact): Iterable<ConstraintEdge> {
    // Every conjunction member is necessary. Seed from the shortest
    // original posting, while retaining all original invalidation listeners
    // and the complete paired intersection below.
    let edges: Iterable<ConstraintEdge> = fact.node.edges, size = fact.node.edges.length;
    for (const row of fact.rows) {
      stats.sourceAnchorProbes++;
      if (row.arms.size <= size) { edges = row.arms.keys(); size = row.arms.size; }
    }
    for (const group of fact.groups) {
      stats.sourceAnchorProbes++;
      if (group.edges.size < size) { edges = group.edges; size = group.edges.size; }
    }
    return edges;
  }
  function nativeFact(fact: QueryJointFact): boolean {
    if (!fact.compatible || fact.groups.length || !isNativeNode(fact.node)) return false;
    for (const mode of fact.modes) if (mode.obligation === "required") return false;
    return true;
  }
  function nativeCandidates(fact: QueryJointFact): Iterable<number> {
    if (!fact.rows.length) return nativeIndices(fact.node);
    let shortest = fact.rows[0].native;
    for (let i = 1; i < fact.rows.length; i++)
      if (fact.rows[i].native.size < shortest.size) shortest = fact.rows[i].native;
    return shortest.keys();
  }
  function readFact(fact: QueryJointFact): QueryJointFact {
    if (fact.valid) return fact;
    const values = fact.rows, modes = fact.modes, groups = fact.groups;
    function possible(): boolean {
      if (!fact!.compatible) return false;
      const source = fact!.node;
      // An unrestricted published semantic row is already nonempty by
      // induction. Structural plain/required support needs its actual edges.
      if (values.length === 1 && !modes.length && !groups.length)
        return values[0].native.size > 0 || values[0].arms.size > 0;
      if (isNativeNode(source)) {
        if (!nativeFact(fact!)) return false;
        if (!values.length) return (source.nativeChoices?.length ?? (source.leaf ? 1 : 0)) > 0;
        if (values.length === 1) return values[0].native.size > 0;
        for (const index of fact!.nativePending) {
          fact!.nativePending.delete(index);
          let found = true;
          for (const value of values) if (!value.native.has(index)) { found = false; break; }
          if (found) return true;
        }
        return false;
      }
      // Original-edge and exact child-pair progress survive every false
      // result. A new arm does not revisit the previous arm-product prefix.
      for (const edge of fact!.pending) {
        fact!.pending.delete(edge); stats.jointEdgeVisits++;
        let state = fact!.edges.get(edge);
        if (!state) {
          if (!hasSourceArms(fact!, edge)) continue;
          state = { through: [], pending: new Set(), pairs: new Map() };
          fact!.edges.set(edge, state);
        }
        function possiblePair(pair: QueryJointPair): boolean {
          pair.left.readers.delete(pair.invalidate); pair.right.readers.delete(pair.invalidate);
          const a = readFact(pair.left), b = readFact(pair.right);
          if (!a.value) a.readers.add(pair.invalidate);
          if (!b.value) b.readers.add(pair.invalidate);
          return a.value && b.value;
        }
        for (const pair of state.pending) {
          state.pending.delete(pair); stats.jointArms++;
          if (possiblePair(pair)) return true;
        }
        if (newArmTuples(state.through, values, edge, (left, right) => {
          stats.jointArms++; stats.jointArmVisits += values.length;
          return childFacts(left, right, edge, modes, (a, b, split) => {
            let rights = state!.pairs.get(a);
            if (!rights) state!.pairs.set(a, rights = new Map());
            let pair = rights.get(b);
            if (pair) return false;
            pair = { left: a, right: b, invalidate: () => {
              if (fact!.value) return;
              state!.pending.add(pair!); fact!.invalidate(edge);
            } };
            rights.set(b, pair);
            if (!split) state!.unsplit = pair;
            return possiblePair(pair);
          });
        })) return true;
      }
      return false;
    }
    fact.value = possible();
    fact.valid = true;
    if (fact.value) {
      fact.pending.clear();
      fact.nativePending.clear();
      if (fact.readiness.size) notifications.set(fact, "ready");
      if (fact.readySources) {
        const ready = fact.readySources;
        fact.readySources = undefined;
        for (const publish of ready) publish();
      }
    }
    return fact;
  }
  function dirtyDomain(slot: QueryDomainSlot, edge?: ConstraintEdge, nativeIndex?: number) {
    if (nativeIndex !== undefined) {
      if (!nativeFact(slot.fact)) return;
      slot.nativePending.add(nativeIndex);
    }
    if (edge) {
      for (const group of slot.fact.groups) if (!group.edges.has(edge)) return;
      slot.pending.add(edge);
    }
    if (slot.dirty) return;
    slot.dirty = true;
    for (const notify of slot.parents) notify();
  }
  function domainSlot(rows: readonly ConstraintQueryRow[], node = rows[0].node,
    obligation?: QueryObligation, restrictions?: QueryRestrictions): QueryDomainSlot {
    return factSlot(joint(rows, node, obligation, restrictions));
  }
  function factSlot(fact: QueryJointFact): QueryDomainSlot {
    const node = fact.node;
    let slot = domains.get(fact);
    if (!slot) {
      slot = { fact, node, get scope() { return this; },
        snapshot() { drain(); return readDomain(slot!); },
        whenNonempty(ready) {
          drain();
          if (readFact(fact).value) { drain(); return true; }
          if (fact.compatible) fact.readiness.add(ready);
          return false;
        },
        onChange(changed) {
          slot!.parents.add(changed);
          return () => { slot!.parents.delete(changed); };
        },
        dirty: true, revision: 0, position: 0, native: [], nativePending: new Set(),
        nativePositions: new Map(), nativeProofReaders: new Map(), pending: new Set(), buckets: new Map(),
        eligible: [], changes: [], proofReaders: new Map(), parents: new Set(),
        invalidate: (edge, index) => dirtyDomain(slot!, edge, index) };
      domains.set(fact, slot);
      if (fact.compatible) {
        for (const value of fact.rows) (value.supportReaders ??= new Set()).add(slot.invalidate);
        for (const group of fact.groups) group.domains.add(slot);
        if (!fact.groups.length && !fact.rows.length) sourcePartition(node).sourceDomains.add(slot);
        if (nativeFact(fact)) for (const index of nativeCandidates(fact)) slot.nativePending.add(index);
        for (const edge of supportEdges(fact)) slot.pending.add(edge);
      }
    }
    return slot;
  }
  function readDomain(slot: QueryDomainSlot): ConstraintQueryDomain {
    if (!slot.dirty) return slot.current!;
    const rows = slot.fact.rows, node = slot.fact.node, modes = slot.fact.modes;
    const revision = slot.revision + 1;
    let changed = !slot.current;
    // One original source index is admitted once. Snapshots capture only
    // this append trail's extent; later choices never copy or rewrite its prefix.
    if (slot.nativePending.size) {
      const additions: number[] = [];
      for (const index of slot.nativePending) {
        slot.nativePending.delete(index); stats.domainNativeVisits++;
        if (slot.nativePositions.has(index)) continue;
        let found = true;
        for (const row of rows) if (!row.native.has(index)) { found = false; break; }
        if (found) additions.push(index);
      }
      additions.sort((a, b) => a - b);
      for (const index of additions) {
        const position = slot.current ? ++slot.position : 0;
        slot.nativePositions.set(index, position);
        slot.native.push(index); stats.sourceProofNativeChoices++;
        changed = true;
        const readers = slot.nativeProofReaders.get(index);
        if (readers) {
          slot.nativeProofReaders.delete(index);
          for (const notify of readers) notify();
        }
      }
    }
    for (const edge of slot.pending) {
      slot.pending.delete(edge); stats.domainEdgeVisits++;
      let bucket = slot.buckets.get(edge);
      if (!bucket) {
        if (!hasSourceArms(slot.fact, edge)) continue;
        bucket = { through: [], pending: new Set(), pairs: new Map(), entries: [], cuts: [], eligible: false };
        slot.buckets.set(edge, bucket);
      }
      let revised = false;
      function revise(entry: QueryDomainEntry) {
        const a = readFact(entry.left), b = readFact(entry.right);
        if (!a.value || !b.value) {
          if (!a.value) a.snapshots.add(entry.invalidate);
          if (!b.value) b.snapshots.add(entry.invalidate);
          return;
        }
        a.snapshots.delete(entry.invalidate); b.snapshots.delete(entry.invalidate);
        const leftSlot = entry.leftSlot ??= factSlot(a), rightSlot = entry.rightSlot ??= factSlot(b);
        const l = readDomain(leftSlot), r = readDomain(rightSlot);
        leftSlot.parents.add(entry.invalidate); rightSlot.parents.add(entry.invalidate);
        const versions = entry.versions, previous = versions.length ? versions[versions.length - 1].current : undefined;
        if (previous?.left === l && previous.right === r) return;
        const version = { revision, position: ++slot.position, edge, previous,
          current: Object.freeze({ left: l, right: r }) };
        versions.push(version); slot.changes.push(version);
        stats.domainPairs++; revised = true;
        if (!entry.eligible) {
          entry.eligible = true; bucket!.entries.push(entry);
          for (const notify of slot.proofReaders.get(edge) ?? []) notify();
        }
      }
      for (const entry of bucket.pending) {
        bucket.pending.delete(entry); stats.domainArmVisits++; revise(entry);
      }
      function project(a: QueryJointFact, b: QueryJointFact) {
        let rights = bucket!.pairs.get(a);
        if (!rights) bucket!.pairs.set(a, rights = new Map());
        let entry = rights.get(b);
        if (entry) return false;
        entry = { left: a, right: b, versions: [], eligible: false, invalidate: () => {
          bucket!.pending.add(entry!); slot.invalidate(edge);
        } };
        rights.set(b, entry); revise(entry);
        return false;
      }
      // Existence can stop at its first witness. Its child facts cover the
      // entire first cut only with one arm per row and no structural split.
      // Re-read both live supports and keep the cut for later arm deltas.
      const known = !bucket.through.length && slot.fact.edges.get(edge)?.unsplit;
      if (known && rows.every(row => row.arms.get(edge)?.length === 1)) {
        for (let i = 0; i < (rows.length || 1); i++) bucket.through.push(1);
        stats.domainArmVisits++;
        project(known.left, known.right);
      } else newArmTuples(bucket.through, rows, edge, (left, right) => {
        stats.domainArmVisits++;
        return childFacts(left, right, edge, modes, project);
      });
      if (revised) {
        bucket.cuts.push({ revision, length: bucket.entries.length }); changed = true;
        if (!bucket.eligible) { bucket.eligible = true; slot.eligible.push(edge); }
      }
    }
    slot.dirty = false;
    if (!changed) return slot.current!;
    slot.revision = revision;
    const native = { values: slot.native, length: slot.native.length };
    const length = slot.eligible.length, changesThrough = slot.changes.length;
    function atCut<T extends { revision: number }>(versions: readonly T[]): T | undefined {
      let low = 0, high = versions.length;
      while (low < high) {
        const mid = Math.floor((low + high) / 2);
        if (versions[mid].revision <= revision) low = mid + 1;
        else high = mid;
      }
      return low ? versions[low - 1] : undefined;
    }
    function* entries(edge: ConstraintEdge) {
      const bucket = slot.buckets.get(edge), cut = bucket && atCut(bucket.cuts);
      if (!bucket || !cut) return;
      for (let i = 0; i < cut.length; i++) {
        const value = atCut(bucket.entries[i].versions);
        if (value) yield value;
      }
    }
    // Maintenance stores only changed entries and local cuts. The same
    // ordered reader consumes exact pairs lazily; count requested entries
    // separately from support maintenance. No pair-prefix array is copied.
    slot.current = Object.freeze({
      node, scope: slot, revision: slot.position, edgeThrough: changesThrough, rows: slot.fact.rows, leafChoices: () => native,
      proofSupport<P extends object>(proof: P, access: ConstraintProofAccess<P>) {
        return proofReader(access).support(slot, proof);
      },
      releaseProofs,
      changesSince: function* (previous?: ConstraintQueryDomain) {
        if (previous) {
          if (previous.scope !== slot) throw new TypeError("Source changes require the same original scope");
          // The cut already stores its place in this exact append trail.
          // No search or previous edge/pair prefix is needed for activation.
          for (let i = previous.edgeThrough; i < changesThrough; i++) {
            stats.domainDeltaVisits++; stats.domainOutputPairs++;
            yield slot.changes[i];
          }
        } else {
          // First activation needs the current pair once, not each of its
          // earlier child snapshots. Native choices use the existing leaf path.
          for (let i = 0; i < length; i++) {
            const edge = slot.eligible[i];
            for (const value of entries(edge)) {
              stats.domainDeltaVisits++; stats.domainOutputPairs++;
              yield { edge, current: value.current };
            }
          }
        }
      },
      originalEdges: function* () {
        for (let i = 0; i < length; i++) yield slot.eligible[i];
      },
      daughters: function* (edge: ConstraintEdge) {
        for (const value of entries(edge)) { stats.domainOutputPairs++; yield value.current; }
      }
    });
    stats.domainSnapshots++;
    return slot.current;
  }
  function extendEdgeAxis(state: QueryEdgeState, axis: QueryEdgeAxis, partition: QueryPartition,
    required?: ConstraintQueryRow, original?: ConstraintSourceHandle): void {
    const pinned = axis.pinned;
    // A partition contains alternative rows for one current operation.
    // An original source already naming a row of this same operation
    // makes every different row incompatible in joint(), irrespective of
    // future witnesses. Visit just that exact original incidence.
    if (pinned === null) return;
    const through = pinned ? 1 : partition.rows.length;
    while (axis.through < through) {
      const at = axis.through++;
      const row = pinned ?? partition.rows[at];
      if (pinned && (pinned.term ? partition.keys.get(pinned.term.active.key) : partition.unknown) !== pinned) continue;
      stats.unaryPortVisits++;
      const support = joint(required ? [row, required] : [row], partition.node, undefined,
        { sources: original ? [original] : undefined });
      if (!support.compatible) { stats.impossiblePorts++; continue; }
      // An original-side witness does not depend on the opposite axis.
      // Block once here, not once per possible partner. Existential
      // support is monotone; publishing admits the same original row.
      if (support.value) axis.rows.push(row);
      else (support.readySources ??= new Set()).add(() => nativeCombinationStrategies.querySupportWake.run(proof => {
        requireNativePairProof(proof, "query");
        axis.rows.push(row); schedule(state);
      }));
    }
  }
  function pair(proof: NativePairProof<"query">, state: QueryEdgeState, left: ConstraintQueryRow, right: ConstraintQueryRow) {
    requireNativePairProof(proof, "query");
    stats.sourcePairVisits++;
    const value = left.term && right.term ? compose(state.edge, left.term, right.term) : null;
    if (value === false) return;
    const target = row(state.owner, value);
    let arms = target.arms.get(state.edge);
    if (!arms) target.arms.set(state.edge, arms = []);
    arms.push({ edge: state.edge, left, right }); stats.arms++;
    supportChanged(target, "support", state.edge);
  }
  function drain() {
    if (draining) return;
    draining = true;
    for (; through < pending.length; through++) {
      const state = pending[through];
      if (!("edge" in state)) {
        state.queued = false; stats.readinessChecks++;
        readFact(state);
        continue;
      }
      state.pending = false;
      const before = state.before, after = state.after;
      if (before) extendEdgeAxis(state, before, state.left, state.edge.leftQuery, state.edge.leftSource);
      if (after) extendEdgeAxis(state, after, state.right, state.edge.rightQuery, state.edge.rightSource);
      const left = before?.rows ?? state.left.rows, right = after?.rows ?? state.right.rows;
      const oldLeft = state.leftThrough, oldRight = state.rightThrough;
      const newLeft = state.leftThrough = left.length, newRight = state.rightThrough = right.length;
      if (newLeft === oldLeft && newRight === oldRight) continue;
      nativeCombinationStrategies.querySourceDelta.run(left, right,
        { oldLeft, oldRight, newLeft, newRight }, (proof, leftRow, rightRow) => pair(proof, state, leftRow, rightRow));
    }
    pending.length = 0; through = 0; draining = false;
    const publish = Array.from(notifications);
    notifications.clear();
    for (const [value, kind] of publish) {
      if (kind === "ready") {
        const fact = value as QueryJointFact, callbacks = Array.from(fact.readiness);
        fact.readiness.clear();
        for (const ready of callbacks) { stats.readinessNotifications++; ready(); }
      } else if (kind === "source") sourceChanged?.(value as ConstraintNode);
      else if (changed) {
        const row = value as ConstraintQueryRow;
        changed(row.node, row, kind);
      }
    }
  }
  function nativeChoice(proof: NativeDerivation<ConstraintNode, ConstraintEdge>) {
    return proof.leafChoice ?? (proof.node.leaf ? 0 : undefined);
  }
  type Proof = NativeDerivation<ConstraintNode, ConstraintEdge>;
  interface Witness {
    row: ConstraintQueryRow; proof: Proof;
    arm?: ConstraintQueryArm; left?: Witness; right?: Witness;
    read: boolean; value?: object | null;
  }
  interface SupportMemo<T> {
    value: T | false;
    readonly readers: Set<() => void>;
    readonly stop: (() => void)[];
    invalidate(): void;
  }
  function supportMemo<T, P extends object>(entries: WeakMap<P, SupportMemo<T>>, proof: P): SupportMemo<T> {
    const memo: SupportMemo<T> = { value: false, readers: new Set(), stop: [], invalidate() {
      if (memo.value !== false || entries.get(proof) !== memo) return;
      entries.delete(proof);
      for (const stop of memo.stop) stop();
      memo.stop.length = 0;
      for (const notify of memo.readers) notify();
      memo.readers.clear();
    } };
    entries.set(proof, memo);
    return memo;
  }
  function depend(parent: SupportMemo<unknown> | undefined, child: SupportMemo<unknown>) {
    if (!parent || child.value !== false || child.readers.has(parent.invalidate)) return;
    child.readers.add(parent.invalidate);
    parent.stop.push(() => child.readers.delete(parent.invalidate));
  }
  function supported<T>(memo: SupportMemo<T>, value: T) {
    memo.value = value;
    for (const stop of memo.stop) stop();
    memo.stop.length = 0;
  }
  // A read-only accessor binds the same source relation to an existing proof
  // owner (ordered reader or accepted Work). It never copies proof nodes.
  const proofReaders = new WeakMap<object, unknown>();
  function releaseProofs(access: object): void {
    (proofReaders.get(access) as { release(): void } | undefined)?.release();
  }
  const proofObservation: ConstraintQueryProofObservation = {
    observe(proof, access) {
      const value = proofReader(access).observe(proof);
      return value && value.active;
    },
    releaseProofs
  };
  function proofReader<P extends object>(access: ConstraintProofAccess<P>) {
    interface RevisionState extends SupportMemo<number> {
      dirty: boolean;
      through: number;
      pending?: Set<QueryDomainEntry>;
      waiting?: Set<() => void>;
      observation: ConstraintProofSupport;
    }
    interface Reader {
      support(slot: QueryDomainSlot, proof: P): ConstraintProofSupport;
      observe(proof: P): StructuralTerm | null | false;
      release(): void;
    }
    let reader = proofReaders.get(access) as Reader | undefined;
    if (reader) return reader;
    const states = new WeakMap<QueryDomainSlot, WeakMap<P, RevisionState>>();
    const retainedStates = new Set<RevisionState>();
    let active = true;
    let observations = new WeakMap<P, StructuralTerm | null | false>();
    function observe(proof: P): StructuralTerm | null | false {
      if (!active) throw new TypeError("Source proof reader belongs to a released proof epoch");
      const known = observations.get(proof);
      if (known !== undefined) return known;
      // A transient postorder stack holds only the existing proof objects.
      // Completed children stay in this accessor's original proof memo.
      const pending = [proof];
      while (pending.length) {
        const current = pending[pending.length - 1];
        stats.sourceProofObservationVisits++;
        if (observations.has(current)) { pending.pop(); continue; }
        const node = access.node(current), index = access.nativeIndex(current);
        let value: StructuralTerm | null | false;
        if (index !== undefined) {
          const sign = node.nativeChoices ? node.nativeChoices[index] : index === 0 ? node.leaf : undefined;
          if (!sign) throw new TypeError("Observed native proof lost its original source choice");
          const native = nativeValue(sign);
          value = native ? term(native.active, node.start, node.end) : null;
        } else {
          const edge = access.edge(current), left = access.left(current), right = access.right(current);
          if (!edge || !left || !right) throw new TypeError("Observed accepted proof lost its original incidence or daughters");
          const a = observations.get(left);
          if (a === undefined) { pending.push(left); continue; }
          const b = observations.get(right);
          if (b === undefined) { pending.push(right); continue; }
          value = a === false || b === false ? false : a === null || b === null ? null : compose(edge, a, b);
        }
        observations.set(current, value);
        stats.sourceProofObservations++;
        pending.pop();
      }
      return observations.get(proof)!;
    }
    function stateFor(slot: QueryDomainSlot, proof: P): RevisionState {
      let entries = states.get(slot);
      if (!entries) states.set(slot, entries = new WeakMap());
      let state = entries.get(proof);
      if (state) return state;
      stats.sourceProofStates++;
      const own: RevisionState = { value: false, readers: new Set(), stop: [], dirty: true,
        through: 0,
        invalidate() {
          if (own.value !== false || own.dirty) return;
          stats.sourceProofWakeups++;
          own.dirty = true;
          const readers = Array.from(own.readers);
          own.readers.clear();
          for (const notify of readers) notify();
        },
        observation: {
          get revision() {
            if (!active) throw new TypeError("Source proof reader belongs to a released proof epoch");
            advance(slot, proof, own);
            return own.value === false ? undefined : own.value;
          },
          onChange(changed) {
            if (!active) throw new TypeError("Source proof reader belongs to a released proof epoch");
            advance(slot, proof, own);
            if (own.value !== false) return () => {};
            own.readers.add(changed);
            return () => { own.readers.delete(changed); };
          }
        }
      };
      entries.set(proof, own);
      retainedStates.add(own);
      if (access.node(proof) === slot.node) {
        const index = access.nativeIndex(proof);
        if (index !== undefined) {
          let readers = slot.nativeProofReaders.get(index);
          if (!readers) slot.nativeProofReaders.set(index, readers = new Set());
          readers.add(own.invalidate);
          const listeners = readers;
          own.stop.push(() => listeners.delete(own.invalidate));
        } else {
          const edge = access.edge(proof);
          if (edge) {
            let readers = slot.proofReaders.get(edge);
            if (!readers) slot.proofReaders.set(edge, readers = new Set());
            readers.add(own.invalidate);
            const listeners = readers;
            own.stop.push(() => listeners.delete(own.invalidate));
          }
        }
      }
      return own;
    }
    // Each paired entry belongs to exactly one original slot and edge.
    // Its proof position is visited by this state's forward cursor once,
    // then only on a missing child waking. No second proof cache is needed.
    function waitForPair(state: RevisionState, entry: QueryDomainEntry, a: RevisionState, b: RevisionState) {
      const waiting = state.waiting ??= new Set();
      function cancel() {
        if (!waiting.delete(cancel)) return false;
        a.readers.delete(changed); b.readers.delete(changed);
        return true;
      }
      function changed() {
        if (!cancel()) return;
        (state.pending ??= new Set()).add(entry);
        state.invalidate();
      }
      waiting.add(cancel);
      if (a.value === false) a.readers.add(changed);
      if (b.value === false) b.readers.add(changed);
    }
    function finish(state: RevisionState, position: number) {
      supported(state, position);
      if (state.waiting) for (const cancel of state.waiting) cancel();
      retainedStates.delete(state);
    }
    function advance(slot: QueryDomainSlot, proof: P, state: RevisionState): void {
      if (state.value !== false) return;
      // Refresh only the original source's already indexed pending entries.
      // Entry creation and failed child-proof dependencies wake this proof;
      // an unrelated source update does not rescan the negative prefix.
      readDomain(slot);
      if (!state.dirty) return;
      stats.sourceProofSteps++;
      state.dirty = false;
      if (access.node(proof) !== slot.node) return;
      const index = access.nativeIndex(proof);
      if (index !== undefined) {
        const position = slot.nativePositions.get(index);
        if (position !== undefined) finish(state, position);
        return;
      }
      const edge = access.edge(proof), left = access.left(proof), right = access.right(proof);
      if (!edge || !left || !right) return;
      const bucket = slot.buckets.get(edge);
      if (!bucket) return;
      let first = Infinity;
      if (state.pending) for (const entry of state.pending) {
        state.pending.delete(entry);
        if (entry.versions[0].position < first) inspect(entry);
      }
      // First publications append in increasing position order. An older
      // entry can win on a later revision, but no subsequent entry can
      // precede its own first publication.
      while (state.through < bucket.entries.length) {
        const entry = bucket.entries[state.through++];
        if (entry.versions[0].position >= first) break;
        inspect(entry);
      }
      if (first !== Infinity) finish(state, first);
      function inspect(entry: QueryDomainEntry) {
        stats.sourceProofPairs++;
        const a = stateFor(entry.leftSlot!, left!), b = stateFor(entry.rightSlot!, right!);
        advance(entry.leftSlot!, left!, a);
        advance(entry.rightSlot!, right!, b);
        if (a.value === false || b.value === false) {
          waitForPair(state, entry, a, b);
          return;
        }
        const versions = entry.versions;
        let low = 0, high = versions.length;
        while (low < high) {
          stats.sourceProofVersionVisits++;
          const mid = Math.floor((low + high) / 2), pair = versions[mid].current;
          if (pair.left.revision >= a.value && pair.right.revision >= b.value) high = mid;
          else low = mid + 1;
        }
        if (low < versions.length) first = Math.min(first, versions[low].position);
      }
    }
    reader = {
      support(slot, proof) { return stateFor(slot, proof).observation; },
      observe,
      release() {
        if (!active) return;
        active = false;
        for (const state of retainedStates) {
          for (const stop of state.stop) stop();
          if (state.waiting) for (const cancel of state.waiting) cancel();
          state.stop.length = 0; state.readers.clear(); state.pending?.clear();
        }
        retainedStates.clear();
        observations = new WeakMap();
        proofReaders.delete(access);
      }
    };
    proofReaders.set(access, reader);
    return reader;
  }
  // Positive support is monotone. A negative selected proof keeps only its
  // actual missing source-group edge and child-proof dependencies, so adding
  // that incidence can reopen the SAME original proof without a global epoch.
  const witnesses = new WeakMap<ConstraintQueryRow, WeakMap<Proof, SupportMemo<Witness>>>();
  const sourceWitnesses = new WeakMap<QueryJointFact, WeakMap<Proof, SupportMemo<true>>>();
  function sourceWitness(fact: QueryJointFact, proof: Proof, parent?: SupportMemo<unknown>): boolean {
    if (proof.node !== fact.node || !fact.compatible) return false;
    let entries = sourceWitnesses.get(fact);
    if (!entries) sourceWitnesses.set(fact, entries = new WeakMap());
    let memo = entries.get(proof);
    if (memo) { depend(parent, memo); return memo.value; }
    memo = supportMemo(entries, proof); stats.sourceWitnesses++;
    const edge = proof.edge;
    let included = true;
    for (const group of fact.groups) {
      if (edge && group.edges.has(edge)) continue;
      included = false;
      if (edge) {
        let readers = group.proofReaders.get(edge);
        if (!readers) group.proofReaders.set(edge, readers = new Set());
        readers.add(memo.invalidate);
        const actual = readers, invalidate = memo.invalidate;
        memo.stop.push(() => actual.delete(invalidate));
      }
    }
    if (included) {
      let rows = true;
      for (const row of fact.rows) if (!witness(row, proof, memo)) { rows = false; break; }
      if (rows) {
        const index = nativeChoice(proof);
        if (index !== undefined) {
          const count = proof.node.nativeChoices?.length ?? (proof.node.leaf ? 1 : 0);
          if (!fact.modes.some(mode => mode.obligation === "required")) {
            if (index < count) supported(memo, true);
            else {
              const partition = sourcePartition(fact.node);
              let readers = partition.nativeReaders.get(index);
              if (!readers) partition.nativeReaders.set(index, readers = new Set());
              readers.add(memo.invalidate);
              const actual = readers;
              memo.stop.push(() => actual.delete(memo!.invalidate));
            }
          }
        } else if (edge && proof.left && proof.right) {
          const left = proof.left, right = proof.right;
          const found = childFacts(edge.leftQuery ? [edge.leftQuery] : [], edge.rightQuery ? [edge.rightQuery] : [],
            edge, fact.modes, (a, b) =>
              sourceWitness(a, left, memo) && sourceWitness(b, right, memo));
          if (found) supported(memo, true);
        }
      }
    }
    depend(parent, memo);
    return memo.value;
  }
  function witness(row: ConstraintQueryRow, proof: Proof, parent?: SupportMemo<unknown>): Witness | false {
    if (proof.node !== row.node) return false;
    let entries = witnesses.get(row);
    if (!entries) witnesses.set(row, entries = new WeakMap());
    let memo = entries.get(proof);
    if (memo) { depend(parent, memo); return memo.value; }
    memo = supportMemo(entries, proof); stats.witnesses++;
    const index = nativeChoice(proof);
    if (index !== undefined) {
      if (row.native.has(index))
        supported(memo, { row, proof, read: true, value: row.native.get(index)! });
      else {
        const invalidate = memo.invalidate;
        const notify = (_edge?: ConstraintEdge, changed?: number) => { if (changed === index) invalidate(); };
        (row.supportReaders ??= new Set()).add(notify);
        memo.stop.push(() => row.supportReaders!.delete(notify));
      }
    } else if (proof.edge && proof.left && proof.right) {
      const edge = proof.edge, leftProof = proof.left, rightProof = proof.right;
      let allowed = true;
      if (edge.leftQuery && !witness(edge.leftQuery, leftProof, memo)) allowed = false;
      if (edge.rightQuery && !witness(edge.rightQuery, rightProof, memo)) allowed = false;
      if (edge.leftSource && !sourceWitness((edge.leftSource as QueryDomainSlot).fact, leftProof, memo)) allowed = false;
      if (edge.rightSource && !sourceWitness((edge.rightSource as QueryDomainSlot).fact, rightProof, memo)) allowed = false;
      if (allowed) for (const arm of row.arms.get(edge) ?? []) {
        const left = witness(arm.left, leftProof, memo);
        if (!left) continue;
        const right = witness(arm.right, rightProof, memo);
        if (!right) continue;
        supported(memo, { row, proof, arm, left, right, read: false });
        break;
      }
      if (memo.value === false) {
        const invalidate = memo.invalidate;
        const notify = (changed?: ConstraintEdge) => { if (changed === edge) invalidate(); };
        (row.supportReaders ??= new Set()).add(notify);
        memo.stop.push(() => row.supportReaders!.delete(notify));
      }
    }
    depend(parent, memo);
    return memo.value;
  }
  function current(value: Witness): object | undefined | null {
    if (value.read) return value.value;
    if (!value.row.active) { value.read = true; return value.value = null; }
    const edge = value.arm!.edge;
    const left = current(value.left!), right = current(value.right!);
    value.read = true;
    if (left === null || right === null) return value.value = null;
    if (left === undefined || right === undefined) return undefined;
    stats.transfers++;
    const published = edge.active && value.row.node.producer!.plan.constraint?.publishedCurrent?.(value.row.query.operation, edge.active);
    return value.value = published ?? value.row.query.transfer(descriptor(value.row.node), edge.active, left, right,
      edge.left.start, edge.left.end, edge.right.end);
  }
  function accepts(row: ConstraintQueryRow, proof: Proof) { return Boolean(witness(row, proof)); }
  function selected(row: ConstraintQueryRow, proof: Proof): object | undefined | null {
    const supported = witness(row, proof);
    return supported ? current(supported) : undefined;
  }
  function sourceGroup(base: ConstraintSourceHandle, key: string): ConstraintSourceGroup {
    const owner = base as QueryDomainSlot;
    const known = owner.sourceGroups?.get(key);
    if (known) return known;
    const group: QuerySourceGroup = { node: base.node, edges: new Set(), facts: new Set(), domains: new Set(),
      proofReaders: new Map() };
    const slot = domainSlot([], base.node, undefined, { sources: [base], groups: [group] });
    const handle: ConstraintSourceGroup = Object.assign(slot, {
      include(edge: ConstraintEdge): boolean {
        if (group.edges.has(edge)) return false;
        group.edges.add(edge);
        for (const fact of group.facts) fact.invalidate(edge);
        for (const domain of group.domains) domain.invalidate(edge);
        const readers = group.proofReaders.get(edge);
        if (readers) {
          for (const notify of readers) notify();
          group.proofReaders.delete(edge);
        }
        // The original carrier wakes other factories whose exact source
        // facts were invalidated above, even when no semantic I was added.
        if (sourceChanged) notifications.set(base.node, "source");
        drain();
        return true;
      }
    });
    (owner.sourceGroups ??= new Map()).set(key, handle);
    return handle;
  }
  return {
    stats, accepts, selected,
    source(node: ConstraintNode, rows: readonly ConstraintQueryRow[] = [], obligation?: QueryObligation): ConstraintSourceHandle {
      drain(); return domainSlot(rows, node, obligation);
    },
    group: sourceGroup,
    intersects(rows: readonly ConstraintQueryRow[], obligation?: QueryObligation) {
      return !rows.length || joint(rows, rows[0].node, obligation).value;
    },
    domain(rows: readonly ConstraintQueryRow[], obligation?: QueryObligation) {
      drain(); return readDomain(domainSlot(rows, rows[0].node, obligation));
    },
    sourceDomain(node: ConstraintNode, obligation?: QueryObligation) {
      drain(); return readDomain(domainSlot([], node, obligation));
    },
    rows(node: ConstraintNode) { const value = ensure(node); drain(); return value; },
    // An undemanded source creates no query work. The ordinary carrier owns
    // notification and native source revision, including support retirement.
    sourceEdge(node: ConstraintNode) {
      const partition = partitions.get(node);
      if (partition?.queryReady) ensure(node);
      else if (partition) advanceSource(partition);
      drain();
    },
    project(row: ConstraintQueryRow, edge?: ConstraintEdge) {
      // Only a native bag has one certified source I. A constructed cell
      // can pack distinct producing interfaces on its original edges.
      const active = edge?.active ?? (isNativeNode(row.node) ? row.node.active : undefined);
      return row.active && active
        ? query.project(descriptor(row.node), active, row.active, row.node.start, row.node.end, edge?.projectionInputs) : null;
    }
  };
}

export function fragmentNativeOrderIndex(nativeOrder: (sign: HpsgSign) => AgendaOrder | undefined) {
  type Birth = { order: AgendaOrder };
  type NativeBirths = {
    first?: AgendaOrder;
    count: number;
    seek(floor?: AgendaOrder, after?: boolean): Birth | undefined;
  };
  const indexed = new NativePostingOrder<Birth>(value => value.order);
  const births = new WeakMap<object, { values: Birth[]; count: number; current?: NativeBirths }>();
  return function nativeBirths(node: ConstraintNode): NativeBirths {
    const choices = node.nativeChoices, key = choices ?? node.leaf!;
    const count = choices?.length ?? 1;
    let state = births.get(key);
    if (!state) births.set(key, state = { values: [], count: 0 });
    if (state.current?.count === count) return state.current;
    // Capture each actual source order once. The original posting index
    // shares its ordered intervals; every reader retains its own end.
    while (state.count < count) {
      const sign = choices ? choices[state.count] : node.leaf!;
      const order = nativeOrder(sign);
      if (!order) throw new TypeError("Native source choice has no agenda order");
      state.values.push({ order });
      state.count++;
    }
    const values = state.values, first = indexed.seek(values, count);
    const entry: NativeBirths = {
      first: first?.order, count,
      seek(floor, after) { return indexed.seek(values, count, floor, after); }
    };
    state.current = entry;
    return entry;
  };
}

/** Visit only the packed dependencies of a requested fragment batch.
 * Child births are settled before their parents; width then flows in
 * the opposite direction. Foreign producers keep their original edges
 * and ordinals. No concrete derivation is expanded. */
export function fragmentSupportBounds(roots: readonly ConstraintNode[],
  nativeBirths: ReturnType<typeof fragmentNativeOrderIndex>,
  earliest: AgendaOrder[], width: number[]): readonly ConstraintNode[] {
  const seen = new Set<ConstraintNode>();
  const ordered: ConstraintNode[] = [];
  const work: { node: ConstraintNode; exit: boolean }[] = [];
  const before = (node: ConstraintNode, order: AgendaOrder) => {
    const prior = earliest[node.id];
    if (!prior || compareAgendaOrder(order, prior) < 0) earliest[node.id] = order;
  };
  const release = releaseBound();
  for (const root of roots) {
    if (seen.has(root)) continue;
    work.push({ node: root, exit: false });
    while (work.length) {
      const { node, exit } = work.pop()!;
      if (!exit) {
        if (seen.has(node)) continue;
        seen.add(node);
        work.push({ node, exit: true });
        if (!isNativeNode(node)) for (let i = node.edges.length - 1; i >= 0; i--) {
          const { left, right } = node.edges[i];
          if (!seen.has(right)) work.push({ node: right, exit: false });
          if (!seen.has(left)) work.push({ node: left, exit: false });
        }
        continue;
      }
      ordered.push(node);
      const own = isNativeNode(node) ? 0 : node.end - node.start;
      width[node.id] = Math.max(own, width[node.id] ?? 0);
      if (isNativeNode(node)) continue;
      for (const edge of node.edges) {
        const { left, right } = edge;
        const leftBirths = isNativeNode(left) ? nativeBirths(left) : undefined;
        const rightBirths = isNativeNode(right) ? nativeBirths(right) : undefined;
        const a = leftBirths ? leftBirths.first : earliest[left.id];
        const b = rightBirths ? rightBirths.first : earliest[right.id];
        // An ordinary live deduction without an abstract edge supplies
        // its own queue event, not a fabricated structural lower bound.
        if (!a || !b) continue;
        let first: AgendaOrder | undefined;
        if (leftBirths && rightBirths) {
          const rule = edge.mother!.producer!.rule;
          if (leftBirths.count === 1 && rightBirths.count === 1) first = pairAgendaOrder(a, b, rule);
          else {
            // Native births can include earlier locally constructed
            // phrases. Their first pair is an agenda seek, not an
            // unconditional pair of the two minimum birth indexes.
            visitNativeSuccessor(leftBirths.seek, rightBirths.seek, rule, undefined, false, release,
              (x, y) => {
                const order = pairAgendaOrder(x.order, y.order, rule);
                if (!first || compareAgendaOrder(order, first) < 0) first = order;
              });
          }
        } else {
          const later = compareAgendaOrder(a, b) < 0 ? b : a;
          first = later.kind === "phrase" && later.phase !== 0
            ? { ...later, phase: 0, serial: -1 } : later;
        }
        if (!first) continue;
        before(node, first);
        if (leftBirths) before(left, first);
        if (rightBirths) before(right, first);
      }
    }
  }
  for (let i = ordered.length - 1; i >= 0; i--) {
    const node = ordered[i], bound = width[node.id];
    if (isNativeNode(node)) continue;
    for (const { left, right } of node.edges) {
      if ((width[left.id] ?? 0) < bound) width[left.id] = bound;
      if ((width[right.id] ?? 0) < bound) width[right.id] = bound;
    }
  }
  return ordered;
}

interface ConstraintIncidence {
  readonly producer: ConstraintProducer;
  asLeft?: ConstraintEdge;
  asRight?: ConstraintEdge;
}

/** The original directional edge lists are scoped to their consuming plan.
 * The common one-consumer cell allocates one header, and no Map. */
function addIncidence(node: ConstraintNode, producer: ConstraintProducer): ConstraintIncidence {
  const incidence = node.incidence;
  if (!incidence) return node.incidence = { producer };
  if (incidence instanceof Map) {
    let found = incidence.get(producer);
    if (!found) incidence.set(producer, found = { producer });
    return found;
  }
  if (incidence.producer === producer) return incidence;
  const found = { producer };
  const groups = new Map<ConstraintProducer, ConstraintIncidence>();
  groups.set(incidence.producer, incidence);
  groups.set(producer, found);
  node.incidence = groups;
  return found;
}

function isNativeNode(node: ConstraintNode): boolean {
  return node.nativeChoices !== undefined || node.leaf !== undefined;
}
function nativeSigns(node: ConstraintNode): readonly HpsgSign[] | undefined {
  return node.nativeChoices ?? (node.leaf ? [node.leaf] : undefined);
}
/** Extend the cell's original complete-support bound from one actual arrival.
 * A fractional score keeps evidence from every original alternative because
 * a later addition can round a lower score into the parent's upper score. */
function includeNativeBound(bound: NonNullable<ConstraintNode["bound"]>, sign: HpsgSign): void {
  const score = sign.score, evidence = evidenceLength(sign);
  bound.minimumEvidence = Math.min(bound.minimumEvidence, evidence);
  bound.integral = bound.integral && Number.isSafeInteger(score);
  if (score > bound.score || score === bound.score && evidence < bound.evidence) {
    bound.score = score; bound.evidence = evidence;
  }
  if (!bound.integral) bound.evidence = bound.minimumEvidence;
}
function singleNative(node: ConstraintNode): HpsgSign | undefined {
  const choices = node.nativeChoices;
  return choices ? choices.length === 1 ? choices[0] : undefined : node.leaf;
}

/** The existing forest cell store. Open interfaces share a span/key cell;
 * full leaves and correlated child edges remain attached to that cell. */
export function constraintCarrier(limit: number, shared?: {
  nodes: ConstraintNode[]; leaves: ConstraintNode[];
  changed?(node: ConstraintNode, partial?: boolean): void;
}, namespace?: object) {
  const spanStride = limit + 1;
  const nodes: ConstraintNode[] = [];
  const byStart: (ConstraintNode[] | undefined)[] = new Array<ConstraintNode[] | undefined>(spanStride);
  const byEnd: (ConstraintNode[] | undefined)[] = new Array<ConstraintNode[] | undefined>(spanStride);
  // Adaptive cell storage: use array for small constraint sets (≤10 entries),
  // convert to Map for larger sets to avoid Map allocation/lookup overhead.
  const CELL_ARRAY_THRESHOLD = 10;
  type CellEntry = { key: string; node: ConstraintNode };
  type CellStore = CellEntry[] | Map<string, ConstraintNode>;
  const cellsBySpan: (CellStore | undefined)[] | undefined =
    limit <= 256 ? new Array<CellStore | undefined>(spanStride * spanStride) : undefined;
  const cellsBySpanMap = cellsBySpan ? undefined : new Map<number, CellStore>();
  const leaves: ConstraintNode[] = [];
  const getCell = (start: number, end: number, activeKey: string): ConstraintNode | undefined => {
    const span = start * spanStride + end;
    const store = cellsBySpan ? cellsBySpan[span] : cellsBySpanMap!.get(span);
    if (!store) return undefined;
    if (Array.isArray(store)) {
      for (const entry of store) if (entry.key === activeKey) return entry.node;
      return undefined;
    }
    return store.get(activeKey);
  };
  const setCell = (start: number, end: number, activeKey: string, node: ConstraintNode): void => {
    const span = start * spanStride + end;
    let store = cellsBySpan ? cellsBySpan[span] : cellsBySpanMap!.get(span);
    if (!store) {
      store = [];
      if (cellsBySpan) cellsBySpan[span] = store;
      else cellsBySpanMap!.set(span, store);
    }
    if (Array.isArray(store)) {
      // Check if key already exists (update)
      for (const entry of store) {
        if (entry.key === activeKey) {
          entry.node = node;
          return;
        }
      }
      store.push({ key: activeKey, node });
      // Convert to Map if threshold exceeded
      if (store.length > CELL_ARRAY_THRESHOLD) {
        const map = new Map<string, ConstraintNode>();
        for (const entry of store) map.set(entry.key, entry.node);
        if (cellsBySpan) cellsBySpan[span] = map;
        else cellsBySpanMap!.set(span, map);
      }
    } else {
      store.set(activeKey, node);
    }
  };
  const record = (node: ConstraintNode) => {
    node.id = shared ? shared.nodes.length : nodes.length;
    nodes.push(node);
    if (shared) {
      shared.nodes.push(node);
      if (isNativeNode(node)) shared.leaves.push(node);
      shared.changed?.(node);
    }
  };
  const index = (node: ConstraintNode) => {
    record(node); (byStart[node.start] ??= []).push(node); (byEnd[node.end] ??= []).push(node);
  };
  // This physical cell index belongs to one bound producing plan. Equal
  // key strings in another producer never identify this cell.
  return { namespace, spanStride, nodes, leaves, byStart, byEnd, getCell, setCell, record, index };
}

type FragmentComponentWork = "fragmentComponentInputVisits" | "fragmentComponentFindProbes" |
  "fragmentComponentMerges" | "fragmentGoalInputVisits" | "fragmentGoalHeapProbes";

/** Bound fragments by original native endpoint components. The same index
 * advances over appended leaves and orders still unrequested source starts. */
function fragmentComponents(leaves: readonly ConstraintNode[], limit: number,
  work: (kind: FragmentComponentWork) => void) {
  const parent = new Int32Array(limit + 1).fill(-1);
  const low = new Int32Array(limit + 1), high = new Int32Array(limit + 1);
  for (let at = 0; at <= limit; at++) low[at] = high[at] = at;
  interface Component { readonly id: number; readonly starts: number[] }
  const records: (Component | undefined)[] = [];
  const seenStarts = new Uint8Array(limit + 1);
  let goals: ObligationAgenda<Component, Component> | undefined, through = 0, pendingStarts = 0;
  function root(at: number): number {
    while (parent[at] >= 0) {
      work("fragmentComponentFindProbes");
      if (parent[parent[at]] >= 0) parent[at] = parent[parent[at]];
      at = parent[at];
    }
    return at;
  }
  function record(at: number): Component {
    return records[at] ??= { id: at, starts: [] };
  }
  function pushStart(heap: number[], value: number): void {
    let at = heap.length;
    heap.push(value);
    while (at) {
      const before = (at - 1) >>> 1;
      work("fragmentGoalHeapProbes");
      if (heap[before] <= value) break;
      heap[at] = heap[before]; at = before;
    }
    heap[at] = value;
  }
  function popStart(heap: number[]): number {
    const first = heap[0], last = heap.pop()!;
    if (heap.length) {
      let at = 0;
      while (at * 2 + 1 < heap.length) {
        let child = at * 2 + 1;
        work("fragmentGoalHeapProbes");
        if (child + 1 < heap.length && heap[child + 1] < heap[child]) child++;
        work("fragmentGoalHeapProbes");
        if (last <= heap[child]) break;
        heap[at] = heap[child]; at = child;
      }
      heap[at] = last;
    }
    return first;
  }
  function publish(group: Component): void {
    if (goals && group.starts.length) goals.set(group, group);
  }
  function start(at: number): void {
    if (seenStarts[at]) return;
    seenStarts[at] = 1;
    const group = record(root(at));
    goals!.delete(group);
    pushStart(group.starts, at);
    pendingStarts++;
    publish(group);
  }
  function include(leaf: ConstraintNode): void {
    work("fragmentComponentInputVisits");
    let a = root(leaf.start), b = root(leaf.end);
    if (a !== b) {
      if (parent[a] > parent[b]) { const old = a; a = b; b = old; }
      const into = record(a), from = record(b);
      goals?.delete(into); goals?.delete(from);
      parent[a] += parent[b]; parent[b] = a;
      low[a] = Math.min(low[a], low[b]); high[a] = Math.max(high[a], high[b]);
      // Union by endpoint count moves each pending start at most log(n) times.
      // Both heaps contain only original, not yet requested native starts.
      for (const at of from.starts) pushStart(into.starts, at);
      from.starts.length = 0;
      work("fragmentComponentMerges");
      publish(into);
    }
    if (goals) { work("fragmentGoalInputVisits"); start(leaf.start); }
  }
  function advance(): void {
    for (; through < leaves.length; through++) include(leaves[through]);
  }
  function prepareGoals(): void {
    advance();
    if (goals) return;
    goals = new ObligationAgenda<Component, Component>((left, right) => {
      work("fragmentGoalHeapProbes");
      const a = high[left.id] - left.starts[0], b = high[right.id] - right.starts[0];
      return a > b || a === b && left.starts[0] < right.starts[0];
    });
    for (const leaf of leaves) {
      work("fragmentGoalInputVisits");
      start(leaf.start);
    }
  }
  advance();
  return {
    component(node: ConstraintNode) { advance(); return root(node.start); },
    width(node: ConstraintNode) {
      advance();
      const group = root(node.start);
      return high[group] - low[group];
    },
    pendingGoals(): number { return pendingStarts; },
    peekGoal(): { start: number; upper: number } | undefined {
      prepareGoals();
      const group = goals!.first();
      if (group) return { start: group.starts[0], upper: high[group.id] - group.starts[0] };
    },
    takeGoal(): number | undefined {
      prepareGoals();
      const group = goals!.first();
      if (!group) return;
      goals!.delete(group);
      const at = popStart(group.starts);
      pendingStarts--;
      publish(group);
      return at;
    }
  };
}

/** A posting keeps its original order and a continuously supported
 * port. A withdrawn proof cannot be used to construct a mother. */
interface Operand {
  sign?: HpsgSign; node: ConstraintNode; live: boolean; nativePrior?: boolean;
  /** The original producing operation owns this actual unmaterialized value. */
  payload?: NativeUnificationSource;
  payloadOwner?: HpsgNativePayload;
  rank?: SignAgendaOrder;
  support?: DaughterFactor<Operand>;
  witness?: Operand;
  /** Existing posting summaries follow this offer's actual witness rebinding. */
  postingChanged?: Set<() => void>;
  offers?: Operand[];
  nativeUsed?: boolean;
  nativeChoice?: number;
  /** The accepted original work binds its exact source edge and actual daughters. */
  source?: Work;
  /** Only accepted Work which actually consumed this witness depends on it. */
  dependents?: Set<Operand>;
  /** Actual attempted Work also owns negative admission observations. */
  admissions?: Set<Work>;
}
interface LiveValue extends Operand { slot: number }
interface Cohort {
  value: Operand; rows: Operand[]; through: number;
  onLeft: boolean;
}
type Cursor = ((Cohort & { next: number; resumed: boolean; selection?: NativePostingSelection<Operand> }) |
  (PostingPairs<Operand> & { resumed: boolean; selection?: NativePostingPairSelection<Operand> })) &
  { edge?: ConstraintEdge; incidence?: IncidenceRequest };
interface Work {
  producer: ConstraintProducer; left: Operand; right: Operand;
  node?: ConstraintNode; edge?: ConstraintEdge; incidence?: IncidenceRequest;
  order: AgendaOrder; cursor?: Cursor;
  observation?: ConstraintWorkObservation;
  accepted?: LiveValue;
  /** Stable publication slot of this original Work, even across withdrawal. */
  outputSlot?: number;
  attempted?: boolean;
  queued?: boolean;
  cancelled?: boolean;
}
/** A witnessed rank receipt applies only to its original grammar producer. */
export interface ForestRankEnvelope<TContext> {
  rule: HpsgPhraseRule<TContext>;
  readonly receipt: {
    readonly original: HpsgChartProvisional;
    readonly source: HpsgChartProvisionalOwner;
  };
  features: number;
  ownedSource: number;
  memberCount?(start: number, end: number): number | undefined;
  scope?: {
    bodyStart?: number; bodyEnd: number; complete: number;
    witnesses?: readonly HpsgSign[];
    certifyEffects?: (sign: HpsgSign, observe?: HpsgMotherAcceptance["observeLive"]) => boolean;
    witnessedRoots?: readonly HpsgSign[];
    completeScope?: (modifier: HpsgSign) => HpsgSign | undefined;
    certifyBody?: (sign: HpsgSign) => boolean;
    chooseObserved?: (sign: HpsgSign, previous: HpsgSign | undefined, body: HpsgSign,
      observe?: HpsgMotherAcceptance["observeLive"]) => boolean;
  };
  localRankHeads?: ReadonlySet<HpsgSign>;
}

interface RootSelection {
  certified(): boolean;
  advance(): boolean;
}
export interface HpsgUnpackBound {
  rule: object;
  ownedSource?: number;
  features: number; maximumFeatures: number; score: number; evidence: number; first: AgendaOrder;
}
type CompareDerivation = ((type: HpsgType, synsem: HpsgSynsem, consumed: number,
  score: number, evidence: number, incumbent: HpsgSign) => number) & {
  native?(type: HpsgType, meaning: HpsgSynsem | NativeUnificationSource, consumed: number,
    score: number, evidence: number, incumbent: HpsgSign | NativeUnificationSource): number;
};
function push<T extends { order: AgendaOrder }>(queue: T[], value: T) {
  let index = queue.length; queue.push(value);
  while (index) {
    const parent = (index - 1) >> 1;
    if (compareAgendaOrder(value.order, queue[parent].order) >= 0) break;
    queue[index] = queue[parent]; index = parent;
  }
  queue[index] = value;
}
function pop<T extends { order: AgendaOrder }>(queue: T[]): T {
  const first = queue[0], last = queue.pop()!;
  if (queue.length) {
    let index = 0;
    while (index * 2 + 1 < queue.length) {
      let child = index * 2 + 1;
      if (child + 1 < queue.length && compareAgendaOrder(queue[child + 1].order, queue[child].order) < 0) child++;
      if (compareAgendaOrder(last.order, queue[child].order) <= 0) break;
      queue[index] = queue[child]; index = child;
    }
    queue[index] = last;
  }
  return first;
}

/** Necessary exterior paths for a complete adjacent derivation. Each
 * caller supplies its own positive, in-bounds leaf spans in source order. */
export function completeSpanPaths<T>(
  limit: number, starts: readonly (readonly T[] | undefined)[], ends: readonly (readonly T[] | undefined)[],
  span: (entry: T) => { start: number; end: number } | undefined
) {
  const prefix = new Uint8Array(limit + 1), suffix = new Uint8Array(limit + 1);
  prefix[0] = suffix[limit] = 1;
  for (let i = 0; i < limit; i++) if (prefix[i] && starts[i]) {
    for (const entry of starts[i]!) {
      const edge = span(entry);
      if (edge) prefix[edge.end] = 1;
    }
  }
  for (let i = limit; i > 0; i--) if (suffix[i] && ends[i]) {
    for (const entry of ends[i]!) {
      const edge = span(entry);
      if (edge) suffix[edge.start] = 1;
    }
  }
  return { prefix, suffix };
}

/** Structural/filtering alternatives stay correlated on daughter edges.
 * Constructive obligations execute at their original FIFO admission event.
 * A complete selection stops execution only when every remaining root bound
 * is dominated; diagnostic forest access resumes this same agenda. */
export function constraintForest<TContext>(context: TContext, grammar: HpsgGrammar<TContext>,
  stagedRules: ReadonlySet<HpsgPhraseRule<TContext>>, native: HpsgSign[], limit: number,
  compare: CompareDerivation, orders: WeakMap<HpsgSign, SignAgendaOrder>, projectRootRanks = false,
  admits?: ForestSpanAdmission, deferredLeaves?: DeferredLeaves,
  relations?: ForestDaughterRelations<TContext>,
  rankEnvelope?: ForestRankEnvelope<TContext>,
  deductions?: ForestDeductions<TContext>, currentPair?: ConstraintPairAdmission<TContext>) {
  const newStats = () => ({ topologyReuses: 0, graphGoalActivations: 0, fragmentComponentInputVisits: 0, fragmentComponentFindProbes: 0, fragmentComponentMerges: 0, fragmentGoalInputVisits: 0, fragmentGoalHeapProbes: 0, fragmentGoalActivations: 0, skippedFragmentGoals: 0, fragmentOrderComparisons: 0, graphGoalSourceVisits: 0, graphGoalInputVisits: 0, graphGoalHeapProbes: 0, graphGoalRoleProbes: 0, graphPrefixPredictions: 0, graphGoalDependencyVisits: 0, deferredSpanProbes: 0, deferredPairWakes: 0, deferredEndpointVisits: 0, nativeGoalWakeVisits: 0, boundaryNativeVisits: 0, boundaryInputVisits: 0, boundaryGoalExpansions: 0, boundaryRangeActivations: 0, appendedNativeChoices: 0, appendedNativeNodes: 0, receiverEdgeProjections: 0, receiverInterfaceAdmissions: 0, receiverRoleRows: 0, receiverRowPairs: 0, receiverGroupIncludes: 0, ordinaryRequests: 0, ordinarySourceNodes: 0, ordinaryQueryRows: 0, ordinaryProjectedEdges: 0,
      ordinaryExcludedEdges: 0, ordinarySourceCuts: 0, ordinarySourceReplays: 0, ordinaryDeliveries: 0, roleProbes: 0, roleEntries: 0, deliveryIncidenceVisits: 0, inputIncidenceVisits: 0, indexedNativeChoices: 0, usedNativeChoices: 0, inputPrimingVisits: 0, inputSourceIndexVisits: 0, inputSupportRechecks: 0, sourceReceiverCandidates: 0, sourceReceiverAttempts: 0, sourceReceiverDeliveries: 0, sourceObservationReads: 0, sourceValueIndexVisits: 0, sourceReceiverQueryVisits: 0, sourceReceiverIndexVisits: 0, sourceReceiverAppendVisits: 0, sourceReceiverOrderComparisons: 0, sourceInputDeltaVisits: 0, sourceInputChangedVisits: 0, sourceInputAnchorVisits: 0, sourceInputAdvanceVisits: 0, requestEdgeVisits: 0, requestArms: 0, requestOverlapChecks: 0, requestActivationReads: 0, requestActivationWrites: 0, requestActivationProofs: 0, requestActivationHistoryChecks: 0, requestActivationHeapChecks: 0, requestOwnershipChecks: 0, requestOwnershipProbes: 0, inputDomainProofVisits: 0, inputDomainArmVisits: 0, inputCohortSeedVisits: 0, inputCohorts: 0, inputCohortUpper: 0, roleMatches: 0, filteringPairs: 0, nodes: 0, edges: 0, demandedNodes: 0, actualFilteringPairs: 0,
    constructivePairs: 0, payloads: 0, payloadPublications: 0, accepted: 0, rejected: 0, continuationDeferrals: 0, releasedContinuations: 0, admissionRequests: 0, duplicateRefusals: 0,
    rankEligible: 0, maximumFeatures: 0, skippedRootDomains: 0, queuedConstructions: 0, excludedEdges: 0, excludedRuns: 0, excludedPartners: 0, retainedFailures: 0, retainedVisits: 0, goalNodes: 0, restarts: 0,
    fragmentTiers: 0, fragmentKeys: 0, skippedFragmentKeys: 0, resumptions: 0, deferredConstructions: 0, deferredCohorts: 0, deferredCohortUpper: 0, releasedConstructions: 0, releasedLeaves: 0, retainedValuesAtRelease: 0 });
  let stats = newStats();
  const meaningHashes = new NativePacking();
  const observe = grammar.observedFeatureStructure;
  let projectedFeatures: ((sign: HpsgSign) => HpsgFeatureValue | undefined) | undefined;
  if (observe) {
    const projections = new WeakMap<HpsgSign, HpsgFeatureValue | undefined>();
    projectedFeatures = sign => {
      const cached = projections.get(sign);
      if (cached !== undefined || projections.has(sign)) return cached;
      const value = observe(sign);
      projections.set(sign, value);
      return value;
    };
  }
  function sameSign(left: HpsgSign, right: HpsgSign): boolean {
    return meaningHashes.sameSign(left, right) && (!projectedFeatures ||
      equalFeatureGraphs(projectedFeatures(left), projectedFeatures(right)));
  }
  const graphRules = Array.from(stagedRules);
  let pendingNative = new Set<HpsgSign>();
  // Exact publications share the original pending source batch. Gate-only
  // admissions do not change the inventory observed by a rank proof.
  interface NativePublication { previous?: HpsgSign; next?: HpsgSign; index?: number }
  let nativePublications: NativePublication[] = [];
  const nativeLive = new WeakSet<HpsgSign>(native);
  let nativeReady = false, consumingNative = false;
  let stopNativeSource: (() => void) | undefined;
  function allowedNative(sign: HpsgSign): boolean {
    return nativeLive.has(sign) && !deferredLeaves?.has(sign);
  }
  function nativeChanged(previous: HpsgSign | undefined, next: HpsgSign | undefined, index?: number): void {
    if (previous === next) return;
    nativePublications.push({ previous, next, index });
    if (previous) {
      nativeLive.delete(previous);
      for (const family of families) family.retireNative(previous);
      pendingNative.add(previous);
    }
    if (next) { nativeLive.add(next); pendingNative.add(next); }
    extendClosed = undefined;
  }
  function admissionChanged(sign: HpsgSign, blocked: boolean): void {
    if (!nativeLive.has(sign)) return;
    // A gate withdraws support, not the original chart identity. Retire the
    // current operand now; only its later admission is deduplicated.
    if (blocked) for (const family of families) family.retireNative(sign);
    pendingNative.add(sign);
    extendClosed = undefined;
  }
  function bindNativeSource(next: DeferredLeaves | undefined): void {
    const previous = deferredLeaves;
    // Immutable section exclusions can be introduced or retired within
    // one chart. They are not separate live owners: publish only the
    // original leaf incidences whose effective membership changed.
    const priorSet: ReadonlySet<HpsgSign> | undefined = previous instanceof Set ? previous : previous?.exclusions;
    const nextSet: ReadonlySet<HpsgSign> | undefined = next instanceof Set ? next : next?.exclusions;
    const previousScope = previous?.scope ?? (previous instanceof Set ? undefined : previous);
    const nextScope = next?.scope ?? (next instanceof Set ? undefined : next);
    if (previousScope !== nextScope)
      throw new TypeError("Missing native-source-delta for a different deferred source scope");
    const stop = next?.onChange?.(admissionChanged), release = stopNativeSource;
    deferredLeaves = next;
    stopNativeSource = stop;
    release?.();
    if (priorSet === nextSet) return;
    if (priorSet) for (const sign of priorSet) {
      if (nextSet?.has(sign) || next?.has(sign)) continue;
      admissionChanged(sign, false);
    }
    if (nextSet) for (const sign of nextSet) {
      if (priorSet?.has(sign) || previous?.has(sign)) continue;
      admissionChanged(sign, true);
    }
  }
  function consumeNativeChanges(checked = false): void {
    if (!nativeReady || consumingNative || !pendingNative.size) return;
    consumingNative = true;
    try {
      do {
        if (!checked) for (const family of families)
          if (!family.canReopen(native, relations, nativePublications))
            throw new TypeError("Missing native-source-delta for a changed bound family");
        const changes = pendingNative;
        pendingNative = new Set();
        nativePublications = [];
        for (const family of families) family.prepareNative(changes);
        const from = carrierLeaves.length;
        for (const family of families) family.advanceNative();
        advanceCarrierPaths(from);
        for (const seed of graphSeeds) seed.advance();
        checked = false;
      } while (pendingNative.size);
    } finally { consumingNative = false; }
  }
  const families: ReturnType<typeof buildFamily>[] = [];
  const carrierNodes: ConstraintNode[] = [], carrierLeaves: ConstraintNode[] = [];
  const sharedCarrier = { nodes: carrierNodes, leaves: carrierLeaves, changed: notifyCarrier };
  const graphFeeds: ((node: ConstraintNode, partial: boolean) => void)[] = [];


  interface BoundaryState {
    readonly boundary: number;
    readonly neighborsOnLeft: boolean;
    through: number;
    requested: boolean;
  }
  // A single original posting cursor is shared by every request reaching
  // this native endpoint in the same direction.
  const boundaryStarts: ConstraintNode[][] = [], boundaryEnds: ConstraintNode[][] = [];
  const exactBoundary = admits?.sealed?.splits ? new Map<number, GoalInput[]>() : undefined;

  const boundaryStates = [new Map<number, BoundaryState>(), new Map<number, BoundaryState>()];
  const pendingBoundaryScans = new Set<BoundaryState>();
  const pendingBoundaryRequests = new Set<BoundaryState>();
  let boundaryThrough = 0;




  interface GoalInput { readonly node: ConstraintNode; readonly at: number; readonly far: number }
  interface GraphGoal {
    readonly family: number;
    start: number;
    end: number;
    readonly partial: boolean;
    readonly open: boolean;
    readonly backwards: boolean;
    inputThrough: number;
    rightThrough: number;
    granted: number;
    predicted: boolean;
    indexed: boolean;
    readLeft: boolean;
    readRight: boolean;
    queued: boolean;
    readonly children: Map<GraphGoal, number>;
    readonly pending: GoalInput[];
    leftSplits?: number[];
    rightSplits?: number[];
  }
  type GraphGoals = Set<number> & {
    readonly known: Set<number>;
    readonly byStart: Map<number, GraphGoal[]>;
    readonly byEnd: Map<number, GraphGoal[]>;
    readonly prefixes: Map<number, GraphGoal>;
    readonly suffixes: Map<number, GraphGoal>;
  };
  const completeGoalStarts = new Map<number, GraphGoal[]>(), completeGoalEnds = new Map<number, GraphGoal[]>();
  const newCompleteStarts: number[] = [], newCompleteEnds: number[] = [];
  function graphGoals(): GraphGoals {
    return Object.assign(new Set<number>(), {
      known: new Set<number>(), byStart: new Map<number, GraphGoal[]>(), byEnd: new Map<number, GraphGoal[]>(),
      prefixes: new Map<number, GraphGoal>(), suffixes: new Map<number, GraphGoal>()
    });
  }
  function holdGoalInput(heap: GoalInput[], input: GoalInput): void {
    let at = heap.length;
    heap.push(input);
    while (at) {
      const parent = (at - 1) >> 1;
      stats.graphGoalHeapProbes++;
      if (heap[parent].far <= input.far) break;
      heap[at] = heap[parent]; at = parent;
    }
    heap[at] = input;
  }
  function takeGoalInput(heap: GoalInput[]): GoalInput {
    const first = heap[0], last = heap.pop()!;
    if (heap.length) {
      let at = 0;
      while (at * 2 + 1 < heap.length) {
        let child = at * 2 + 1;
        stats.graphGoalHeapProbes++;
        if (child + 1 < heap.length && heap[child + 1].far < heap[child].far) child++;
        stats.graphGoalHeapProbes++;
        if (last.far <= heap[child].far) break;
        heap[at] = heap[child]; at = child;
      }
      heap[at] = last;
    }
    return first;
  }

  interface CarrierSeed {
    production: object;
    owner: ConstraintProducer;
    byStart: (ConstraintNode[] | undefined)[];
    byEnd: (ConstraintNode[] | undefined)[];
    roles(node: ConstraintNode): { left: number; right: number };
    constructedRoles?: (producer: object) => { left: number; right: number } | undefined;
    goals?: GraphGoals;
    boundaryGoals?: GraphGoals;
    grant(start: number, end: number, partial: boolean, shape?: "prefix" | "suffix", after?: number): void;
    reach(starts: readonly number[], ends: readonly number[]): void;
    boundary(nodes: Iterable<ConstraintNode>): void;
    seed(): void;
    advance(): void;
  }
  const graphSeeds: CarrierSeed[] = [];
  let carrierPaths: { prefix: Uint8Array; suffix: Uint8Array } | undefined;

  function contributesPath(leaf: ConstraintNode): ConstraintNode | undefined {
    const roles = leaf.roles!;
    return (leaf.start && roles.right || leaf.end < limit && roles.left) ? leaf : undefined;
  }
  function advanceCarrierPaths(from: number): boolean {
    const { prefix, suffix } = carrierPaths!;
    const starts: number[] = [], ends: number[] = [];
    function forward(leaf: ConstraintNode) {
      if (contributesPath(leaf) && prefix[leaf.start] && !prefix[leaf.end]) {
        prefix[leaf.end] = 1;
        starts.push(leaf.end);
      }
    }
    function backward(leaf: ConstraintNode) {
      if (contributesPath(leaf) && suffix[leaf.end] && !suffix[leaf.start]) {
        suffix[leaf.start] = 1;
        ends.push(leaf.start);
      }
    }
    // Each newly reached endpoint opens its original native posting once.
    // The input is an actual appended leaf cut on this same carrier.
    for (let index = from; index < carrierLeaves.length; index++) {
      forward(carrierLeaves[index]);
      backward(carrierLeaves[index]);
    }
    for (let through = 0; through < starts.length; through++)
      for (const seed of graphSeeds)
        for (const leaf of seed.byStart[starts[through]] ?? []) forward(leaf);
    for (let through = 0; through < ends.length; through++)
      for (const seed of graphSeeds)
        for (const leaf of seed.byEnd[ends[through]] ?? []) backward(leaf);
    for (const at of starts) newCompleteStarts.push(at);
    for (const at of ends) newCompleteEnds.push(at);
    for (const seed of graphSeeds) seed.reach(starts, ends);
    return !!(starts.length || ends.length);
  }

  let carrierComponents: ReturnType<typeof fragmentComponents> | undefined;
  interface CarrierChange {
    node: ConstraintNode;
    partial: boolean;
    incidences?: ConstraintEdge[];
    inputs?: Map<ConstraintEdge, Set<InputWake>>;
    native?: { from: number; through: number }[];
  }
  const carrierPending: CarrierChange[] = [];
  const pendingCarrier = new WeakMap<ConstraintNode, CarrierChange>();
  let carrierThrough = 0, drainingCarrier = false, carrierPartial = false, scopePending = false;
  function invalidateNativeBounds(source: ConstraintNode, supportAdded = false): void {
    const pending = [source], seen = new Set<ConstraintNode>();
    while (pending.length) {
      const node = pending.pop()!;
      if (seen.has(node)) continue;
      seen.add(node);
      const observed = node.bound !== undefined || node.omitted !== undefined ||
        node.selection !== undefined || node.only !== undefined || node.impossible !== undefined;
      // Gates change live support, not the complete original score bound.
      // An append has already extended its native aggregate; only ancestors
      // must refold their original child aggregates.
      if (supportAdded && (node !== source || !isNativeNode(node))) {
        node.bound = undefined;
        node.rootRankChanged?.();
      }
      node.omitted = node.selection = node.only = node.impossible = undefined;
      if (!observed && node !== source) continue;
      const visit = (incidence: ConstraintIncidence) => {
        for (let edge = incidence.asLeft; edge; edge = edge.nextLeft) pending.push(edge.mother!);
        for (let edge = incidence.asRight; edge; edge = edge.nextRight) pending.push(edge.mother!);
      };
      const incidence = node.incidence;
      if (incidence instanceof Map) for (const row of incidence.values()) visit(row);
      else if (incidence) visit(incidence);
    }
  }
  function notifyCarrier(node: ConstraintNode, partial = false, incidence?: ConstraintEdge | InputWake,
    nativeFrom?: number, nativeThrough?: number): void {
    let change = pendingCarrier.get(node);
    if (change) change.partial = change.partial || partial;
    else {
      change = { node, partial };
      pendingCarrier.set(node, change);
      carrierPending.push(change);
    }
    if (incidence && "kind" in incidence) {
      const edge = incidence.kind === "source" ? incidence.edge : incidence.incidence.edge;
      const inputs = change.inputs ??= new Map();
      let wakes = inputs.get(edge);
      if (!wakes) inputs.set(edge, wakes = new Set());
      wakes.add(incidence);
    } else if (incidence) (change.incidences ??= []).push(incidence);
    if (nativeFrom !== undefined && nativeFrom < nativeThrough!) {
      const intervals = change.native ??= [];
      const previous = intervals[intervals.length - 1];
      // Adjacent appended choices share one actual interval. A reactivated
      // older index keeps its own interval; unchanged middle choices are
      // never reread to connect it to a later append.
      if (previous && previous.through === nativeFrom) previous.through = nativeThrough!;
      else intervals.push({ from: nativeFrom, through: nativeThrough! });
    }
  }
  function drainCarrier(partial = false) {
    consumeNativeChanges();
    carrierPartial = carrierPartial || partial;
    if (drainingCarrier) return;
    drainingCarrier = true;
    try {
      for (;;) {
        if (scopePending) {
          scopePending = false;
          for (const family of families) family.wakeScope();
        }
        advanceBoundaries();
        if (carrierThrough === carrierPending.length) {
          // Rank each actual new root after its original child incidences
          // have reached the current carrier closure.
          for (const family of families) family.enrollRoots();
          if (carrierThrough === carrierPending.length) {
            if (scopePending) continue;
            break;
          }
        }
        const change = carrierPending[carrierThrough++], node = change.node;
        // A later edge or child query class may notify this same source again.
        pendingCarrier.delete(node);
        const includeFragments = carrierPartial || change.partial;
        for (const receive of graphFeeds) receive(node, includeFragments);
        // Source query rows must see this original edge before any live
        // incidence can inspect/cache a selected proof from that edge.
        if (change.incidences)
          for (const edge of change.incidences) edge.mother!.producer!.receiveEdge(edge);
        if (change.inputs) for (const [edge, inputs] of change.inputs)
          edge.mother!.producer!.receiveEdge(edge, undefined, inputs);
        if (change.native) {
          const receiving = originalRequests.get(node)?.receiving;
          if (node.nativeDemanded || receiving) {
            const incidence = node.incidence;
            for (const interval of change.native) for (let index = interval.from; index < interval.through; index++) {
              const value = nativeInput(node, index);
              if (!value.live) continue;
              // Existing static edges have no source-handle notification.
              // Wake their original rows with only this actual arrival.
              // Each row retains its native cursor and captured query cut.
              if (node.nativeDemanded) {
                const publish = (heads: ConstraintIncidence) => {
                  for (let edge = heads.asLeft; edge; edge = edge.nextLeft)
                    heads.producer.receiveEdge(edge, value);
                  for (let edge = heads.asRight; edge; edge = edge.nextRight)
                    heads.producer.receiveEdge(edge, value);
                };
                if (incidence instanceof Map) for (const heads of incidence.values()) publish(heads);
                else if (incidence) publish(incidence);
              }
              // Native operands retain their original index and live epoch;
              // they do not enter the constructed node.live source index.
              if (receiving) publishSources(value);
            }
          }
        }
        if (outputRequests.has(node)) {
          const additional: ConstraintRequest[] = [];
          collectOutputNodes([node], includeFragments, requested, additional);
          if (prepared) {
            if (additional.length) {
              lastEvent = undefined;
              requestNodes(additional);
            }
          }
          else for (const request of additional) initialRequests.push(request);
        }
        if (!isNativeNode(node) && includeFragments && prepared) node.producer!.discover(node);
      }
    } finally {
      if (carrierThrough === carrierPending.length) {
        carrierPending.length = 0;
        carrierThrough = 0;
      }
      drainingCarrier = false;
      carrierPartial = false;
    }
  }

  interface GoalBounds {
    sources: ({ left: number; right: number } | undefined)[][];
  }
  let graphGoalBounds: GoalBounds | undefined;
  function readGoalBounds(): GoalBounds {
    const sources = graphSeeds.map(receiver => graphSeeds.map(source => {
      const roles = receiver.constructedRoles?.(source.production);
      if (!roles) return;
      // Copy actual answers: a provider may return the same mutable object.
      return { left: roles.left, right: roles.right };
    }));
    return { sources };
  }
  function sameGoalBounds(next: GoalBounds): boolean {
    if (!graphGoalBounds || graphGoalBounds.sources.length !== next.sources.length) return false;
    return graphGoalBounds.sources.every((row, i) => row.length === next.sources[i].length &&
      row.every((role, j) => role === undefined ? next.sources[i][j] === undefined :
        role.left === next.sources[i][j]?.left && role.right === next.sources[i][j]?.right));
  }
  function requestedSpan(seed: CarrierSeed, start: number, end: number, partial: boolean): boolean {
    if (!partial && (!carrierPaths!.prefix[start] || !carrierPaths!.suffix[end])) return false;
    const row = partial ? seed.boundaryGoals : seed.goals;
    return !!row && (row.has(start * (limit + 1) + end) ||
      end <= (row.prefixes.get(start)?.end ?? start) || start >= (row.suffixes.get(end)?.start ?? end));
  }




  function requestGraphGoals(roots: Iterable<{ start: number; end: number; neighborsOnLeft?: boolean }>, partial = false,
    additions: Iterable<ConstraintNode> = []): boolean {
    const stride = limit + 1;
    const { sources } = graphGoalBounds ??= readGoalBounds();
    const requests: GraphGoal[] = [];
    function goals(family: number, local: boolean): GraphGoals {
      const seed = graphSeeds[family];
      return local ? seed.boundaryGoals ??= graphGoals() : seed.goals ??= graphGoals();
    }
    function record(family: number, start: number, end: number, local: boolean, open: boolean,
      backwards = false): GraphGoal {
      return { family, start, end, partial: local, open, backwards, inputThrough: 0, rightThrough: 0,
        granted: backwards ? end : start, predicted: false, indexed: false, readLeft: false, readRight: false,
        queued: false, children: new Map(), pending: [] };
    }
    function queue(goal: GraphGoal): void {
      if (!goal.queued) { goal.queued = true; requests.push(goal); }
    }
    function index(goal: GraphGoal): void {
      queue(goal);
      stats.graphGoalActivations++;
      if (goal.partial) {
        if (goal.open) stats.boundaryRangeActivations++;
        else stats.boundaryGoalExpansions++;
      }
    }
    function activate(goal: GraphGoal): void {
      const { family, start, end, partial: local } = goal;
      if (!local) {
        const wait = !carrierPaths!.prefix[start] ? completeGoalStarts :
          !carrierPaths!.suffix[end] ? completeGoalEnds : undefined;
        if (wait) {
          const at = wait === completeGoalStarts ? start : end;
          let row = wait.get(at);
          if (!row) wait.set(at, row = []);
          row.push(goal);
          return;
        }
      }
      goals(family, local).add(start * stride + end);
      index(goal);
      graphSeeds[family].grant(start, end, local);
    }
    function request(family: number, start: number, end: number, local = partial): void {
      if (start >= end || admits?.sealed?.admits(start, end) === false) return;
      const row = goals(family, local), span = start * stride + end;
      // An existing anchored obligation grants the exact span and follows
      // its actual first-daughter incidences. Every binary proof has that
      // boundary path; this fixed request would discover the same children
      // by walking the opposite endpoint again.
      if (end <= (row.prefixes.get(start)?.end ?? start) ||
          start >= (row.suffixes.get(end)?.start ?? end) || row.known.has(span)) return;
      row.known.add(span);
      activate(record(family, start, end, local, false));
    }
    function anchored(family: number, start: number, end: number, local: boolean, backwards = false): GraphGoal {
      if (!backwards && admits?.sealed) end = Math.min(end, admits.sealed.end(start));
      const row = goals(family, local), axis = backwards ? row.suffixes : row.prefixes;
      const key = backwards ? end : start;
      let goal = axis.get(key);
      if (!goal) {
        goal = record(family, start, end, local, true, backwards);
        axis.set(key, goal);
        index(goal);
      } else if (backwards ? start < goal.start : end > goal.end) {
        if (backwards) goal.start = start; else goal.end = end;
        queue(goal);
      }
      return goal;
    }
    function imply(parent: GraphGoal, family: number, at: number, trim: number): void {
      const child = parent.backwards
        ? anchored(family, parent.start + trim, at, parent.partial, true)
        : anchored(family, at, parent.end - trim, parent.partial);
      if (child !== parent) {
        const prior = parent.children.get(child);
        if (prior === undefined || trim < prior) parent.children.set(child, trim);
      }
    }
    function roles(family: number, node: ConstraintNode): { left: number; right: number } | undefined {
      stats.graphGoalSourceVisits++;
      const seed = graphSeeds[family];
      if (isNativeNode(node)) return node.producer === seed.owner ? seed.roles(node) : undefined;
      const source = graphSeeds.findIndex(value => value.owner === node.producer);
      if (source < 0) throw new TypeError("Constructed goal input has no original producer");
      // Optional family bounds only exclude candidate source obligations.
      // An actual same-owner node uses its declared producing/receiving I;
      // a foreign unresolved interface still fails at its real demand.
      // Once the original node exists, its actual receiving projection can
      // prove exclusion even when the optional family bound was broad.
      return seed.roles(node);
    }
    function extend(goal: GraphGoal, input: GoalInput): void {
      const observed = roles(goal.family, input.node);
      const mask = goal.backwards ? observed?.right : observed?.left;
      if (!mask) return;
      const masks = sources[goal.family];
      for (let source = 0; source < masks.length; source++) {
        stats.graphGoalRoleProbes++;
        const bound = masks[source];
        if (bound !== undefined && !(mask & (goal.backwards ? bound.left : bound.right))) continue;
        if (goal.open) imply(goal, source, goal.backwards ? input.node.start : input.node.end, 0);
        else request(source, input.node.end, goal.end, goal.partial);
      }
    }
    if (!partial) for (const [positions, waiting] of [
      [newCompleteStarts, completeGoalStarts], [newCompleteEnds, completeGoalEnds]
    ] as const) {
      for (const at of positions) {
        const row = waiting.get(at);
        waiting.delete(at);
        for (const goal of row ?? []) activate(goal);
      }
      positions.length = 0;
    }
    for (const { start, end, neighborsOnLeft } of roots) {
      if (start >= end) continue;
      for (let family = 0; family < graphSeeds.length; family++) {
        if (partial) anchored(family, start, end, true, !!neighborsOnLeft);
        else request(family, start, end);
      }
    }
    for (const node of additions) for (let family = 0; family < graphSeeds.length; family++) {
      const row = partial ? graphSeeds[family].boundaryGoals : graphSeeds[family].goals;
      for (const goal of row?.byStart.get(node.start) ?? []) queue(goal);
      for (const goal of row?.byEnd.get(node.end) ?? []) queue(goal);
    }
    for (let through = 0; through < requests.length; through++) {
      const goal = requests[through], { family, start, end, partial: local } = goal;
      goal.queued = false;
      if (start >= end) continue;
      const masks = sources[family];
      if (!goal.indexed) {
        goal.indexed = true;
        goal.readLeft = !goal.backwards && masks.some(mask => mask === undefined || !!mask.right);
        goal.readRight = (!goal.open || goal.backwards) && masks.some(mask => mask === undefined || !!mask.left);
        const row = goals(family, local);
        if (goal.readLeft) {
          let values = row.byStart.get(start);
          if (!values) row.byStart.set(start, values = []);
          values.push(goal);
        }
        if (goal.readRight) {
          let values = row.byEnd.get(end);
          if (!values) row.byEnd.set(end, values = []);
          values.push(goal);
        }
      }
      if (!goal.predicted) {
        goal.predicted = true;
        let right = 0, unknown = false;
        if (!goal.open) for (const mask of masks) {
          stats.graphGoalRoleProbes++;
          if (mask === undefined) unknown = true;
          else right |= mask.right;
        }
        // Only a fixed original endpoint is inherited. A child's opposite
        // endpoint is supplied by a published original source node.
        for (let source = 0; source < masks.length; source++) {
          stats.graphGoalRoleProbes++;
          const mask = masks[source];
          const possible = mask === undefined || (goal.open
            ? !!(goal.backwards ? mask.right : mask.left)
            : !!mask.left && (unknown || !!(mask.left & right)));
          if (!possible) continue;
          stats.graphPrefixPredictions++;
          if (goal.open) imply(goal, source, goal.backwards ? end : start, 1);
          else anchored(source, start, end - 1, local);
        }
      }
      if (goal.open && (goal.backwards ? start < goal.granted : end > goal.granted)) {
        const previous = goal.granted;
        goal.granted = goal.backwards ? start : end;
        graphSeeds[family].grant(start, end, local, goal.backwards ? "suffix" : "prefix", previous);
        for (const [child, trim] of goal.children) {
          stats.graphGoalDependencyVisits++;
          if (goal.backwards) {
            if (start + trim < child.start) { child.start = start + trim; queue(child); }
          } else {
            const edge = admits?.sealed ? Math.min(end - trim, admits.sealed.end(child.start)) : end - trim;
            if (edge > child.end) { child.end = edge; queue(child); }
          }
        }
      }
      const splits = !goal.open && admits?.sealed?.splits?.(start, end);
      if (splits && exactBoundary) {
        // The declaration closes every other dependency for this root.
        // Observe its actual incident source rows with per-port cursors,
        // not every other prefix ending anywhere in the input.
        const read = (left: boolean, through: number[]) => {
          const arrivals: GoalInput[] = [];
          for (let i = 0; i < splits.length; i++) {
            const split = splits[i];
            const key = left ? start * stride + split : split * stride + end;
            const values = exactBoundary.get(key);
            if (!values) continue;
            let at = through[i] ?? 0;
            for (; at < values.length; at++) arrivals.push(values[at]);
            through[i] = at;
          }
          arrivals.sort((a, b) => a.at - b.at);
          for (const input of arrivals) {
            stats.graphGoalInputVisits++;
            if (left) { extend(goal, input); continue; }
            const right = roles(family, input.node)?.right;
            if (!right) continue;
            for (let source = 0; source < masks.length; source++) {
              stats.graphGoalRoleProbes++;
              if (masks[source] === undefined || masks[source]!.left & right)
                request(source, start, input.node.start, local);
            }
          }
        };
        if (goal.readRight) read(false, goal.rightSplits ??= []);
        if (goal.readLeft) read(true, goal.leftSplits ??= []);
        continue;
      }
      if (!goal.open && goal.readRight) {
        const values = boundaryEnds[end] ?? [];
        for (; goal.rightThrough < values.length; goal.rightThrough++) {
          const node = values[goal.rightThrough];
          stats.graphGoalInputVisits++;
          if (node.start <= start) continue;
          const right = roles(family, node)?.right;
          if (!right) continue;
          for (let source = 0; source < masks.length; source++) {
            stats.graphGoalRoleProbes++;
            if (masks[source] === undefined || masks[source]!.left & right)
              request(source, start, node.start, local);
          }
        }
      }
      if (goal.backwards ? !goal.readRight : !goal.readLeft) continue;
      const ready: GoalInput[] = [], bound = goal.backwards ? -start : end;
      while (goal.pending.length && goal.pending[0].far < bound) ready.push(takeGoalInput(goal.pending));
      const values = (goal.backwards ? boundaryEnds[end] : boundaryStarts[start]) ?? [];
      for (; goal.inputThrough < values.length; goal.inputThrough++) {
        const node = values[goal.inputThrough];
        stats.graphGoalInputVisits++;
        const input = { node, at: goal.inputThrough, far: goal.backwards ? -node.start : node.end };
        if (input.far < bound) ready.push(input);
        else if (goal.open) holdGoalInput(goal.pending, input);
      }
      ready.sort((a, b) => a.at - b.at);
      for (const input of ready) extend(goal, input);
    }
    return requests.length > 0;
  }

  let fragmentsOpen = false;
  function openCarrierFragments() {
    if (fragmentsOpen) return;
    fragmentsOpen = true;
    // This explicit all-fragment consumer requests every original native
    // start. The same endpoint DAG grants only its actual reachable spans.
    for (const leaf of carrierLeaves) {
      const state = boundaryState(leaf.start, false);
      if (!state.requested) {
        state.requested = true;
        pendingBoundaryRequests.add(state);
      }
    }
    drainCarrier(true);
  }
  let completeInterfaces = true;
  let incompleteInterface: { source: string; receiver: string; start: number; end: number } | undefined;
  function requireInterfaces(): void {
    if (completeInterfaces) return;
    const missing = incompleteInterface!;
    throw new TypeError(`Unresolved grammar interface ${missing.source} -> ${missing.receiver} at ${missing.start}:${missing.end}`);
  }
  let extendClosed: ((nativeOnly?: boolean) => boolean) | undefined;
  let replaceBlocked: DeferredLeaves["replaceBlocked"];
  let through = 0;
  const queue: Work[] = [], deferredContinuations: Work[] = [];
  const cursorReleases: { producer: ConstraintProducer; node?: ConstraintNode; cursor: Cursor }[] = [];
  const requested = new Set<ConstraintNode>();
  const originalRequests = new Map<ConstraintNode, {
    whole?: RequestedSource; domains: WeakMap<InputDomain, RequestedSource>; all: RequestedSource[];
    receiving?: ReceivingSources;
    activated: WeakMap<object, ConstraintQueryDomain>;
  }>();
  let incidenceRequests = new WeakMap<ConstraintEdge, IncidenceRequests>();
  let incidenceScopes = new WeakMap<ConstraintEdge, Map<object, Map<object, IncidenceRequest[]>>>();
  let requestActivation = 0;
  const initialRequests: ConstraintRequest[] = [];
  const outputRequests = new Map<ConstraintNode, RequestedOutput>();
  function wholeRequested(node: ConstraintNode): boolean {
    return !!originalRequests.get(node)?.whole?.complete;
  }
  function originalRequest(request: ConstraintRequest): RequestedSource {
    const { node, domain } = request;
    if (domain && domain.node !== node) throw new TypeError("Source request changed its original node");
    let state = originalRequests.get(node);
    if (!state) originalRequests.set(node, state = { domains: new WeakMap(), activated: new WeakMap(), all: [] });
    let found = domain ? state.domains.get(domain) : state.whole;
    if (!found) {
      found = { node, domain, incidences: [], byEdge: new Map(), unsubscribe: [], through: 0 };
      if (domain) state.domains.set(domain, found); else state.whole = found;
      state.all.push(found);
    }
    return found;
  }
  // Registration records the original scope and its chronology. Build the
  // paired-support index only when a proof, posting or selector first reads
  // it. Until then no activations could have been lost: every such path
  // obtains this same index before publishing its first point.
  function demandedOwnership(clauses: IncidenceRequests): NativeIncidenceOwnership<IncidenceActivation> {
    if (clauses.ownership) return clauses.ownership;
    const ownership = clauses.ownership = new NativeIncidenceOwnership<IncidenceActivation>(stats);
    for (const incidence of clauses.clauses) {
      const first = incidence.history[0];
      ownership.register(incidence, first, !first.inputs.left, !first.inputs.right);
    }
    return ownership;
  }
  function selectableOwnership(clauses: IncidenceRequests): NativeIncidenceOwnership<IncidenceActivation> | undefined {
    const first = clauses.clauses[0].history[0].inputs;
    // An original whole source contains every later observation.
    return first.left || first.right ? demandedOwnership(clauses) : undefined;
  }
  function incidencePosting(clauses: IncidenceRequests, proof: Operand, left: boolean): IncidencePosting {
    const side = left ? clauses.left ??= new WeakMap() : clauses.right ??= new WeakMap();
    stats.requestActivationReads++;
    let posting = side.get(proof);
    if (!posting) {
      posting = { id: left ? clauses.leftCount++ : clauses.rightCount++, members: new Set() };
      side.set(proof, posting);
      stats.requestActivationWrites++;
    }
    return posting;
  }
  function activateInput(incidence: IncidenceRequest, proof: Operand, left: boolean): void {
    const domain = left ? incidence.left : incidence.right;
    // Whole support remains symbolic in the same native ownership relation.
    if (!domain) return;
    const clauses = incidenceRequests.get(incidence.edge)!;
    const posting = incidencePosting(clauses, proof, left);
    stats.requestActivationReads++;
    if (posting.members.has(incidence)) return;
    stats.requestActivationProofs++;
    const revision = proofSupport(domain, proof).revision;
    if (revision === undefined || revision > domain.revision)
      throw new TypeError("Original incidence input has no proof in its captured source cut");
    // All history entries extend the same directional scope. One actual
    // typed proof position determines its first cut; no other clause is read.
    const history = incidence.history;
    let low = 0, high = history.length - 1;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      const cut = left ? history[mid].inputs.left : history[mid].inputs.right;
      stats.requestActivationHistoryChecks++;
      if (!cut || cut.revision >= revision) high = mid;
      else low = mid + 1;
    }
    const entry = history[low];
    posting.members.add(incidence);
    stats.requestActivationWrites++;
    demandedOwnership(clauses).activate(incidence, left, posting.id, entry);
    incidence.ownershipPending = true;
    stats.requestActivationWrites++;
  }
  function ownsIncidence(incidence: IncidenceRequest, left: Operand, right: Operand): boolean {
    const clauses = incidenceRequests.get(incidence.edge)!;
    stats.requestOwnershipChecks++;
    if (clauses.clauses.length === 1) return true;
    const ap = incidencePosting(clauses, left, true), bp = incidencePosting(clauses, right, false);
    return demandedOwnership(clauses).owns(incidence, ap.id, bp.id);
  }
  const postingLifetime: NativePostingLifetime<Operand> = {
    live(value) { return value.live; },
    watch(value, changed) {
      if (!value.postingChanged) { value.postingChanged = new Set(); stats.requestActivationWrites++; }
      value.postingChanged.add(changed);
      stats.requestActivationWrites++;
    },
    inspect() { stats.requestOwnershipProbes++; },
    retain() { stats.requestActivationWrites++; }
  };
  function incidenceOrderSupport(clauses: IncidenceRequests, left: boolean): NativePostingSupport<Operand> {
    stats.requestActivationReads++;
    let support = left ? clauses.leftOrder : clauses.rightOrder;
    if (support) return support;
    const ownership = clauses.ownership!;
    support = {
      axis: {},
      point(value) { return ownership.point(incidencePosting(clauses, value.witness ?? value, left).id); },
      union(first, second) { return ownership.union(first, second); },
      ...postingLifetime
    };
    if (left) clauses.leftOrder = support; else clauses.rightOrder = support;
    stats.requestActivationWrites++;
    return support;
  }
  function incidencePairSelection(incidence: IncidenceRequest | undefined): NativePostingPairSelection<Operand> | undefined {
    if (!incidence) return;
    const clauses = incidenceRequests.get(incidence.edge)!;
    stats.requestOwnershipChecks++;
    const ownership = selectableOwnership(clauses);
    if (!ownership) return;
    let classify: NativePostingPairSelection<Operand>["classify"] =
      (left, right) => ownership.classify(incidence!, left, right);
    if (clauses.clauses.length === 1) {
      const original = classify;
      classify = (left, right) => {
        stats.requestOwnershipChecks++;
        return clauses.clauses.length === 1 ? "all" : original(left, right);
      };
    }
    return {
      left: incidenceOrderSupport(clauses, true), right: incidenceOrderSupport(clauses, false),
      revision() { stats.requestActivationReads++; return clauses.ownershipVersion; }, classify
    };
  }
  function incidenceSelection(incidence: IncidenceRequest | undefined, fixed: Operand,
    onLeft: boolean): NativePostingSelection<Operand> | undefined {
    if (!incidence) return;
    const clauses = incidenceRequests.get(incidence.edge)!;
    stats.requestOwnershipChecks++;
    const ownership = selectableOwnership(clauses);
    if (!ownership) return;
    let witness: Operand | undefined, selector: NativeIncidenceSelector | undefined;
    const current = (): NativeIncidenceSelector => {
      const actual = fixed.witness ?? fixed;
      stats.requestOwnershipProbes++;
      if (witness !== actual) {
        witness = actual;
        selector = ownership.selector(incidence!, !onLeft, incidencePosting(clauses, actual, !onLeft).id);
      }
      return selector!;
    };
    let selected: NativeIncidenceSelector = {
      classify(support) { return current().classify(support); },
      contains(id) { return current().contains(id); }
    };
    // Retain the actual registered axis on its first posting. Later clauses
    // must not make a new right membership rebuild this captured left prefix.
    // The same selector starts consulting ownership if another clause arrives.
    if (clauses.clauses.length === 1) {
      const original = selected;
      selected = {
        classify(support) {
          stats.requestOwnershipChecks++;
          return clauses.clauses.length === 1 ? "all" : original.classify(support);
        },
        contains(id) {
          stats.requestOwnershipChecks++;
          return clauses.clauses.length === 1 || original.contains(id);
        }
      };
    }
    return { support: incidenceOrderSupport(clauses, onLeft), selector: selected };
  }
  function attachSourceReceiver(source: RequestedSource): void {
    const state = originalRequests.get(source.node)!;
    const receiving = state.receiving ??= { order: 0, wildcard: new Set(), queries: new Map(), publishing: new Set() };
    const anchor = source.receiverAnchor = sourceAnchor(source.domain);
    const order = source.receiverOrder = ++receiving.order;
    if (anchor) {
      const observation = anchor.proofObservation;
      let keys = receiving.queries.get(observation);
      if (!keys) receiving.queries.set(observation, keys = new Map());
      let sources = keys.get(anchor.active!.key);
      if (!sources) keys.set(anchor.active!.key, sources = new Set());
      sources.add(source);
    } else receiving.wildcard.add(source);
    for (const publish of receiving.publishing) publish(source, order);
  }
  function detachSourceReceiver(source: RequestedSource): void {
    const receiving = originalRequests.get(source.node)?.receiving, anchor = source.receiverAnchor;
    source.receiverOrder = undefined;
    if (!receiving) return;
    if (!anchor) receiving.wildcard.delete(source);
    else {
      const keys = receiving.queries.get(anchor.proofObservation), key = anchor.active!.key;
      const sources = keys?.get(key);
      sources?.delete(source);
      if (sources && !sources.size) keys!.delete(key);
      if (keys && !keys.size) receiving.queries.delete(anchor.proofObservation);
    }
  }
  function recordRequestArm(current: RequestedSource, edge: ConstraintEdge,
    arm: InputDomains): IncidenceRequest | undefined {
    let own = current.byEdge.get(edge);
    if (!own) current.byEdge.set(edge, own = new Set());
    let scopes = incidenceScopes.get(edge);
    if (!scopes) incidenceScopes.set(edge, scopes = new Map());
    const leftScope = arm.left?.scope ?? unrestrictedInputs;
    const rightScope = arm.right?.scope ?? unrestrictedInputs;
    const leftScopes = arm.left ? [leftScope, unrestrictedInputs] : [leftScope];
    const rightScopes = arm.right ? [rightScope, unrestrictedInputs] : [rightScope];
    // A previously requested containing source already owns its native
    // support. Observer cuts remain on RequestedSource; this index shares
    // activation of the same original incidence, never observer membership.
    for (const left of leftScopes) for (const right of rightScopes) {
      stats.requestActivationReads += 2;
      for (const prior of scopes.get(left)?.get(right) ?? []) {
        if (covers(prior.left, arm.left) && covers(prior.right, arm.right)) {
          attach(prior);
          return;
        }
      }
    }
    let rights = scopes.get(leftScope);
    if (!rights) scopes.set(leftScope, rights = new Map());
    let pairs = rights.get(rightScope);
    if (!pairs) rights.set(rightScope, pairs = []);
    for (const prior of pairs) {
      if (!covers(arm.left, prior.left) || !covers(arm.right, prior.right)) continue;
      // Both child cuts extend together. Incomparable pairs retain separate
      // original clauses; independent maxima would widen their correlation.
      prior.left = arm.left;
      prior.right = arm.right;
      prior.history.push({ incidence: prior, inputs: arm, at: ++requestActivation });
      attach(prior);
      return prior;
    }
    const incidence: IncidenceRequest = { edge, request: current, left: arm.left, right: arm.right, history: [] };
    incidence.history.push({ incidence, inputs: arm, at: ++requestActivation });
    pairs.push(incidence);
    attach(incidence);
    let all = incidenceRequests.get(edge);
    if (!all) incidenceRequests.set(edge, all = {
      clauses: [], leftCount: 0, rightCount: 0, ownershipVersion: 0
    });
    all.clauses.push(incidence);
    // A sole whole source contains every later arm and needs no ownership index.
    // Every competing or restricted source registers its same original event.
    if (arm.left || arm.right || all.clauses.length > 1) {
      all.ownership?.register(incidence, incidence.history[0], !arm.left, !arm.right);
      all.ownershipVersion++;
      stats.requestActivationWrites++;
    }
    stats.requestArms++;
    return incidence;
    function attach(incidence: IncidenceRequest) {
      stats.requestActivationReads++;
      if (own!.has(incidence)) return;
      own!.add(incidence);
      current.incidences.push(incidence);
      stats.requestActivationWrites += 2;
    }
    function covers(outer?: InputDomain, inner?: InputDomain): boolean {
      stats.requestActivationReads++;
      return !outer || !!inner && outer.scope === inner.scope && outer.revision >= inner.revision;
    }
  }
  function watchRequestInputs(current: RequestedSource, edge: ConstraintEdge): void {
    if (current.domain || !edge.leftSource && !edge.rightSource || current.watched?.has(edge)) return;
    (current.watched ??= new WeakSet()).add(edge);
    // Invalidation only queues the original incidence. Its immutable input
    // snapshots are recaptured after the existing carrier drain publishes
    // the complete pure source change, never during recursive invalidation.
    const wake: InputWake = { kind: "source", request: current, edge };
    const changed = () => notifyCarrier(edge.mother!, carrierPartial, wake);
    if (edge.leftSource) current.unsubscribe.push(edge.leftSource.onChange(changed));
    if (edge.rightSource) current.unsubscribe.push(edge.rightSource.onChange(changed));
  }
  let allowContinuation = true;
  let lastEvent: AgendaOrder | undefined;
  // The admission callback is an actual dependency of these attempted Work
  // objects. An explicit callback replacement invalidates that owner, without
  // reopening source relations or redelivering their already-seen operands.
  const admissionWork = new Set<Work>();
  // Only the original sign-producing path retains opaque admission. Native
  // Work cannot enter this renewal set without its actual read owner.
  const ordinaryAdmissionWork = new Set<Work>();
  function cancelWork(work: Work): void {
    if (work.cancelled) return;
    work.cancelled = true;
    work.observation?.close();
    work.observation = undefined;
    admissionWork.delete(work);
    ordinaryAdmissionWork.delete(work);
    work.left.admissions?.delete(work);
    work.right.admissions?.delete(work);
    if (work.accepted) retireOperand(work.accepted);
  }
  function renewWork(work: Work): void {
    if (work.cancelled || !work.left.live || !work.right.live) return;
    if (work.accepted) retireOperand(work.accepted);
    if (work.queued) return;
    // A real read/admission event begins a new frontier. Every queued Work
    // retains its original rank; no cursor or source inventory is restarted.
    lastEvent = undefined;
    work.queued = true;
    push(queue, work);
  }
  let preparing = false, prepared = false;
  function firstWork() {
    consumeNativeChanges();
    if (scopePending || carrierThrough < carrierPending.length) drainCarrier();
    // A caller may stop after the current result. Open a cursor's next
    // original pair only when the common frontier is requested again.
    for (const release of cursorReleases) release.producer.resume(release.node, release.cursor);
    cursorReleases.length = 0;
    return queue[0];
  }
  function hasWork() { return !!firstWork(); }
  function takeWork() {
    firstWork();
    return pop(queue);
  }
  function stepWork(work = takeWork()): LiveValue | undefined { return work.producer.step(work); }
  function prepareFrontier(): void {
    if (prepared || preparing) return;
    preparing = true;
    for (const family of families) family.prepare();
    // Every original request and correlated incidence is registered before
    // the first producer opens its native input relation.
    let requestThrough = 0;
    do {
      const end = initialRequests.length;
      requestNodes(initialRequests, requestThrough, end);
      requestThrough = end;
      drainCarrier();
    } while (requestThrough < initialRequests.length);
    initialRequests.length = 0;
    for (const family of families) family.start();
    prepared = true;
    preparing = false;
  }
  function operandSource(value: Operand): HpsgSign | NativeUnificationSource {
    const source = value.payload ?? value.sign;
    if (!source) throw new TypeError("Original operand has no native source");
    return source;
  }
  function operandOrder(value: Operand): SignAgendaOrder {
    const order = value.rank ?? (value.sign && orders.get(value.sign));
    if (!order) throw new TypeError("Original operand has no agenda order");
    return order;
  }
  /** Only an actual ordinary consumer asks the owning operation for its Sign.
   * Publication preserves the accepted value, support and exact rank object. */
  function payloadSign(payload: NativeUnificationSource, owner: HpsgNativePayload): HpsgSign {
    const known = payload.sign;
    const sign = owner.materialize(payload);
    if (!known) stats.payloadPublications++;
    return sign;
  }
  function operandSign(value: Operand): HpsgSign {
    if (value.sign) return value.sign;
    if (!value.payload || !value.payloadOwner)
      throw new TypeError("Original operand has no producing materializer");
    const sign = payloadSign(value.payload, value.payloadOwner);
    orders.set(sign, operandOrder(value));
    value.sign = sign;
    return sign;
  }
  function observeOperand(value: Operand, source: ConstraintProducer): void {
    if (value.payload && value.payloadOwner !== source.plan.constraint?.nativePayload) operandSign(value);
  }
  function withdraw(offer: Operand): void {
    if (!offer.live) return;
    // Only a witness already published when the representative withdraws
    // can inherit this consumer's pending demand. Accepted Work retains
    // its actual witness; rebinding an offer cannot transfer that proof.
    const state = offer.support;
    const next = state?.current(state.witnesses.length);
    if (!next) {
      retireOperand(offer);
      return;
    }
    offer.witness = next;
    for (const changed of offer.postingChanged ?? []) changed();
    (next.offers ??= []).push(offer);
  }
  interface ResultWitness {
    current(observe?: HpsgMotherAcceptance["observeLive"]): boolean;
    value?: Operand;
  }
  // Track only native results that an original consumer asks to reuse as
  // a witness. In particular, do not keep a side inventory of all Work.
  let resultWitnesses: WeakMap<object, ResultWitness> | undefined;
  function retainResultWitness(source: HpsgSign | NativeUnificationSource): ResultWitness {
    const map = resultWitnesses ??= new WeakMap();
    let witness = map.get(source);
    if (!witness) map.set(source, witness = {
      current(observe) {
        const value = this.value;
        if (!value?.live) return false;
        observe?.(() => value.live, value, "live");
        return true;
      }
    });
    return witness;
  }
  function retireOperand(original: Operand): void {
    const pending = [original];
    while (pending.length) {
      const value = pending.pop()!;
      if (!value.live) continue;
      value.live = false;
      if ("slot" in value && typeof value.slot === "number" && value.slot >= 0)
        value.node.producer!.retireOutput(value.slot, value);
      for (const changed of value.postingChanged ?? []) changed();
      value.postingChanged = undefined;
      currentPair?.writeLiveProperty?.(value, "live", true, false);
      const offers = value.offers;
      value.offers = undefined;
      for (const offer of offers ?? []) withdraw(offer);
      retireDaughter(value);
      if (value.source) {
        value.source.left.dependents?.delete(value);
        value.source.right.dependents?.delete(value);
        if (value.source.accepted === value) value.source.accepted = undefined;
      }
      const admissions = value.admissions;
      value.admissions = undefined;
      if (admissions) for (const work of admissions) cancelWork(work);
      const dependents = value.dependents;
      value.dependents = undefined;
      if (dependents) for (const dependent of dependents) pending.push(dependent);
    }
  }
  function publishValue(value: LiveValue): void {
    (value.node.live ??= []).push(value);
    const witness = resultWitnesses?.get(value.payload ?? value.sign!);
    if (witness) witness.value = value;
    const owner = value.node.producer!, incidence = value.node.incidence;
    owner.receive(value);
    if (incidence instanceof Map) {
      for (const consumer of incidence.keys()) if (consumer !== owner) consumer.receive(value);
    } else if (incidence && incidence.producer !== owner) incidence.producer.receive(value);
    publishSources(value);
  }
  function publishSources(value: LiveValue): void {
    const receiving = originalRequests.get(value.node)?.receiving;
    if (!receiving) return;
    type Candidate = { source: RequestedSource; order: number };
    let candidates: Candidate[] = [];
    const appended: Candidate[] = [];
    const through = receiving.order;
    const append = (source: RequestedSource, order: number) => { appended.push({ source, order }); };
    receiving.publishing.add(append);
    function collect(sources: Set<RequestedSource>) {
      for (const source of sources) {
        stats.sourceReceiverIndexVisits++;
        const order = source.receiverOrder!;
        if (order <= through) candidates.push({ source, order });
      }
    }
    try {
      collect(receiving.wildcard);
      for (const [observation, keys] of receiving.queries) {
        stats.sourceReceiverQueryVisits++;
        const active = observeSource(observation, value);
        if (active === null) for (const sources of keys.values()) collect(sources);
        else if (active !== false) {
          const sources = keys.get(active.key);
          if (sources) collect(sources);
        }
      }
      let next = 0;
      for (;;) {
        candidates.sort((a, b) => { stats.sourceReceiverOrderComparisons++; return a.order - b.order; });
        for (const { source, order } of candidates) {
          // A removed and re-attached source occupies its new Set position.
          if (source.receiverOrder !== order) continue;
          stats.sourceReceiverCandidates++;
          if (source.domain && !domainIncludes(source.domain, value)) continue;
          for (const receiver of source.receivers!) receiveSource(receiver, value);
        }
        if (next === appended.length) break;
        candidates = [];
        const end = appended.length;
        for (; next < end; next++) {
          const candidate = appended[next], { source, order } = candidate;
          stats.sourceReceiverAppendVisits++;
          if (source.receiverOrder !== order) continue;
          const anchor = source.receiverAnchor;
          const active = anchor && observeSource(anchor.proofObservation, value);
          if (!anchor || active === null || active !== false && active!.key === anchor.active!.key)
            candidates.push(candidate);
        }
      }
    } finally { receiving.publishing.delete(append); }
  }
  function receiveSource(receiver: SourceReceiver, value: Operand): void {
    stats.sourceReceiverAttempts++;
    if (!receiver.active || !value.live) return;
    const sign = operandSign(value);
    if (receiver.seen.has(sign)) return;
    receiver.seen.add(sign);
    useNative(value);
    stats.sourceReceiverDeliveries++;
    receiver.receive(sign);
  }
  type InputDomain = ConstraintQueryDomain;
  function nativeInput(node: ConstraintNode, nativeChoice: number): LiveValue {
    const values = node.nativeValues ??= [];
    let value = values[nativeChoice];
    if (value) return value;
    const sign = nativeSigns(node)?.[nativeChoice];
    if (!sign) throw new TypeError("Requested native choice is outside its original source snapshot");
    value = { sign, node, nativeChoice, live: allowedNative(sign), slot: -1 };
    values[nativeChoice] = value;
    stats.indexedNativeChoices++;
    return value;
  }
  function liveInputs(node: ConstraintNode): readonly LiveValue[] {
    if (!isNativeNode(node)) return node.live ?? [];
    if (!node.nativeDemanded) return [];
    const choices = nativeSigns(node)!;
    for (let i = 0; i < choices.length; i++) nativeInput(node, i);
    return node.nativeValues!;
  }
  const proofAccess: ConstraintProofAccess<Operand> = {
    node: proof => proof.node,
    nativeIndex: proof => proof.nativeChoice,
    edge(proof) {
      const edge = proof.source?.edge;
      if (!edge) throw new TypeError("Demanded current input has no original producing incidence");
      return edge;
    },
    left: proof => proof.source?.left,
    right: proof => proof.source?.right
  };
  const proofDomains = new Map<object, InputDomain>();
  const proofObservations = new Set<ConstraintQueryProofObservation>();
  function observeSource(observation: ConstraintQueryProofObservation, proof: Operand) {
    // Register before classification can exclude this proof. A conjunction's
    // anchor may belong to a different factory from its domain's own reader.
    proofObservations.add(observation);
    stats.sourceObservationReads++;
    return observation.observe(proof, proofAccess);
  }
  function sourceAnchor(domain?: InputDomain): ConstraintQueryRow | undefined {
    for (const row of domain?.rows ?? []) {
      stats.sourceInputAnchorVisits++;
      if (row.active) return row;
    }
  }
  function proofSupport(domain: InputDomain, proof: Operand): ConstraintProofSupport {
    if (!proofDomains.has(domain.scope)) proofDomains.set(domain.scope, domain);
    stats.inputDomainProofVisits++;
    return domain.proofSupport(proof, proofAccess);
  }
  function domainIncludes(domain: InputDomain, proof: Operand): boolean {
    const revision = proofSupport(domain, proof).revision;
    return revision !== undefined && revision <= domain.revision;
  }
  interface LiveObservationIndex {
    through: number;
    readonly known: Map<string, number[]>;
    readonly unknown: number[];
  }
  interface LiveSourceIndex {
    through: number;
    edges: Map<ConstraintEdge, number[]>;
    observations?: Map<ConstraintQueryProofObservation, LiveObservationIndex>;
  }
  let liveSourceIndexes = new WeakMap<ConstraintNode, LiveSourceIndex>();
  function originalLiveIndex(node: ConstraintNode): LiveSourceIndex {
    let index = liveSourceIndexes.get(node);
    if (!index) liveSourceIndexes.set(node, index = { through: 0, edges: new Map() });
    return index;
  }
  function liveSourceIndex(node: ConstraintNode): LiveSourceIndex {
    const index = originalLiveIndex(node);
    const values = node.live ?? [];
    while (index.through < values.length) {
      const at = index.through++, value = values[at], edge = value.source?.edge;
      if (!edge) throw new TypeError("Accepted current input lost its original producing incidence");
      let entries = index.edges.get(edge);
      if (!entries) index.edges.set(edge, entries = []);
      entries.push(at); stats.inputSourceIndexVisits++;
    }
    return index;
  }
  function* sourceValues(node: ConstraintNode, selected: Map<ConstraintEdge, number>,
    anchor?: ConstraintQueryRow, changedEdge?: ConstraintEdge, from = 0): Iterable<number> {
    const values = node.live ?? [], source = liveSourceIndex(node);
    let count = 0;
    if (changedEdge) count = selected.get(changedEdge)! - from;
    else for (const through of selected.values()) count += through;
    if (!count) return;
    const changedPositions = changedEdge && source.edges.get(changedEdge)!;
    const firstPosition = changedPositions ? changedPositions[from] : 0;
    const lastPosition = changedPositions ? changedPositions[selected.get(changedEdge!)! - 1] : Infinity;
    function lowerBound(positions: readonly number[], minimum: number): number {
      let low = 0, high = positions.length;
      while (low < high) {
        const middle = Math.floor((low + high) / 2);
        stats.sourceValueIndexVisits++;
        if (positions[middle] < minimum) low = middle + 1;
        else high = middle;
      }
      return low;
    }
    function selectedPosition(position: number): boolean {
      const edge = values[position].source!.edge!;
      return changedEdge ? edge === changedEdge && position >= firstPosition && position <= lastPosition : selected.has(edge);
    }
    const observation = anchor?.proofObservation;
    const indexed = observation && source.observations?.get(observation);
    const known = indexed?.known.get(anchor!.active!.key) ?? [], unknown = indexed?.unknown ?? [];
    const knownFrom = firstPosition ? lowerBound(known, firstPosition) : 0;
    const unknownFrom = firstPosition ? lowerBound(unknown, firstPosition) : 0;
    const knownTo = changedEdge ? lowerBound(known, lastPosition + 1) : known.length;
    const unknownTo = changedEdge ? lowerBound(unknown, lastPosition + 1) : unknown.length;
    const matches = knownTo - knownFrom + unknownTo - unknownFrom;
    const remaining = Math.max(0, (changedEdge ? lastPosition + 1 : values.length) - (indexed?.through ?? 0));
    if (count < matches + remaining) {
      interface Posting { readonly positions: number[]; readonly through: number; at: number }
      const pending: Posting[] = [];
      function add(edge: ConstraintEdge, through: number, start: number): void {
        if (start === through) return;
        const posting: Posting = { positions: source.edges.get(edge)!, through, at: start };
        let at = pending.length;
        pending.push(posting);
        while (at) {
          const parent = Math.floor((at - 1) / 2), prior = pending[parent];
          if (prior.positions[prior.at] < posting.positions[start]) break;
          pending[at] = prior; at = parent;
        }
        pending[at] = posting;
      }
      if (changedEdge) add(changedEdge, selected.get(changedEdge)!, from);
      else for (const [edge, through] of selected) add(edge, through, 0);
      while (pending.length) {
        const first = pending[0], position = first.positions[first.at++];
        const next = first.at < first.through ? first : pending.pop()!;
        if (pending.length) {
          let at = 0;
          for (;;) {
            let child = at * 2 + 1;
            if (child >= pending.length) break;
            if (child + 1 < pending.length &&
                pending[child + 1].positions[pending[child + 1].at] < pending[child].positions[pending[child].at]) child++;
            const smaller = pending[child];
            if (next.positions[next.at] < smaller.positions[smaller.at]) break;
            pending[at] = smaller; at = child;
          }
          pending[at] = next;
        }
        if (changedEdge) { stats.sourceInputChangedVisits++; stats.sourceInputAdvanceVisits++; }
        if (anchor) {
          const active = observeSource(observation!, values[position]);
          if (active !== null && (active === false || active.key !== anchor.active!.key)) continue;
        }
        yield position;
      }
      return;
    }
    if (!anchor) {
      for (let at = firstPosition; at <= lastPosition && at < values.length; at++)
        if (selectedPosition(at)) {
          if (changedEdge) { stats.sourceInputChangedVisits++; stats.sourceInputAdvanceVisits++; }
          yield at;
        }
      return;
    }
    const observations = source.observations ??= new Map();
    let index = observations.get(observation!);
    if (!index) observations.set(observation!, index = { through: 0, known: new Map(), unknown: [] });
    let knownThrough = knownFrom, unknownThrough = unknownFrom;
    for (;;) {
      const known = index.known.get(anchor.active!.key) ?? [], unknown = index.unknown;
      const nextKnown = known[knownThrough] ?? Infinity, nextUnknown = unknown[unknownThrough] ?? Infinity;
      const a = nextKnown <= lastPosition ? nextKnown : Infinity;
      const b = nextUnknown <= lastPosition ? nextUnknown : Infinity;
      if (a !== Infinity || b !== Infinity) {
        const position = a < b ? known[knownThrough++] : unknown[unknownThrough++];
        if (selectedPosition(position)) {
          if (changedEdge) { stats.sourceInputChangedVisits++; stats.sourceInputAdvanceVisits++; }
          yield position;
        }
        continue;
      }
      if (index.through >= (changedEdge ? lastPosition + 1 : values.length)) return;
      // Extend the SAME original observation index only as far as this read
      // needs. A callback closing its cursor must not inspect the old tail.
      const at = index.through++, active = observeSource(observation!, values[at]);
      stats.sourceValueIndexVisits++;
      if (active === null) index.unknown.push(at);
      else if (active !== false) {
        let positions = index.known.get(active.key);
        if (!positions) index.known.set(active.key, positions = []);
        positions.push(at);
      }
    }
  }
  /** One actual input observer. The caller retains it only while observing
   * the same original scope, and closes it on actual detachment. */
  function readSourceInputs(node: ConstraintNode, changed?: () => void,
    subscribe?: (edge?: ConstraintEdge) => void) {
    interface Input { readonly position: number; readonly revision?: number; readonly firstSupport?: true }
    interface Future { readonly position: number; readonly revision: number }
    let active = true, initialized = false, inputThrough = 0;
    let cut: InputDomain | undefined;
    const sourceThrough = new Map<ConstraintEdge, number>();
    const supportSeen = new WeakSet<LiveValue>();
    const supportPending = new Map<LiveValue, number>();
    const supportWaiting = new Map<LiveValue, () => void>();
    const future: Future[] = [];
    return {
      read(domain: InputDomain | undefined, receive: (value: LiveValue) => void, arrival?: LiveValue): void {
        if (!active) return;
        if (isNativeNode(node)) {
          const choices = domain?.leafChoices(), end = choices ? choices.length : nativeSigns(node)!.length;
          while (active && inputThrough < end) {
            const at = inputThrough++;
            stats.inputPrimingVisits++;
            receive(nativeInput(node, choices ? choices.values[at] : at));
          }
          // A returning original index has a fresh live operand epoch.
          // Observe only that arrival through this same captured native cut.
          if (active && arrival?.node === node && arrival.nativeChoice !== undefined && arrival.live &&
              (!domain || domainIncludes(domain, arrival))) receive(arrival);
          return;
        }
        const values = node.live ?? [];
        if (!domain) {
          if (!initialized) { initialized = true; subscribe?.(); }
          const end = values.length;
          while (active && inputThrough < end) {
            const value = values[inputThrough++];
            stats.inputPrimingVisits++; if (!subscribe) stats.sourceReceiverCandidates++;
            if (value.live) receive(value);
          }
          return;
        }
        const previous = cut, index = liveSourceIndex(node), anchor = sourceAnchor(domain);
        cut = domain;
        const ready: Input[] = [];
        if (!initialized) {
          initialized = true;
          for (const change of domain.changesSince()) {
            const edge = change.edge;
            if (sourceThrough.has(edge)) continue;
            sourceThrough.set(edge, index.edges.get(edge)?.length ?? 0);
            subscribe?.(edge);
          }
          const inputs = sourceValues(node, sourceThrough, anchor)[Symbol.iterator]();
          while (active) {
            const next = inputs.next();
            if (next.done) break;
            const position = next.value, value = values[position];
            if (supportSeen.has(value)) continue;
            supportSeen.add(value); stats.inputPrimingVisits++;
            observe(position);
          }
        } else {
          if (previous !== domain) for (const change of domain.changesSince(previous)) {
            stats.sourceInputDeltaVisits++;
            visit(change.edge);
          }
          const edge = arrival?.node === node && arrival.source?.edge;
          if (edge && sourceThrough.has(edge)) visit(edge);
        }
        for (const [value, position] of supportPending) {
          supportPending.delete(value);
          supportWaiting.get(value)?.(); supportWaiting.delete(value);
          stats.inputSupportRechecks++; stats.sourceInputAdvanceVisits++;
          queue({ position, firstSupport: true });
        }
        while (future.length && future[0].revision <= domain.revision) {
          const first = future[0], last = future.pop()!;
          if (future.length) {
            let at = 0;
            for (;;) {
              let child = at * 2 + 1;
              if (child >= future.length) break;
              if (child + 1 < future.length && future[child + 1].revision < future[child].revision) child++;
              if (last.revision <= future[child].revision) break;
              future[at] = future[child]; at = child;
            }
            future[at] = last;
          }
          stats.sourceInputAdvanceVisits++;
          queue(first);
        }
        while (active && ready.length) {
          const first = ready[0], last = ready.pop()!;
          if (ready.length) {
            let at = 0;
            for (;;) {
              let child = at * 2 + 1;
              if (child >= ready.length) break;
              if (child + 1 < ready.length && ready[child + 1].position < ready[child].position) child++;
              if (last.position <= ready[child].position) break;
              ready[at] = ready[child]; at = child;
            }
            ready[at] = last;
          }
          observe(first.position, first.revision, first.firstSupport);
        }
        function visit(edge: ConstraintEdge): void {
          if (edge.mother !== node) throw new TypeError("Input source changed its original producing edge");
          const entries = index.edges.get(edge) ?? [], before = sourceThrough.get(edge) ?? 0;
          if (!sourceThrough.has(edge)) subscribe?.(edge);
          sourceThrough.set(edge, entries.length);
          // A typed publication may skip unrelated earlier values on this
          // same edge. Intersect its new range with the existing observation
          // postings instead of rescanning that skipped prefix per receiver.
          for (const position of sourceValues(node, sourceThrough, anchor, edge, before)) {
            const value = values[position];
            if (supportSeen.has(value)) continue;
            supportSeen.add(value);
            stats.inputPrimingVisits++;
            queue({ position });
          }
        }
        function queue(input: Input): void {
          let at = ready.length;
          ready.push(input);
          while (at) {
            const parent = Math.floor((at - 1) / 2);
            if (ready[parent].position <= input.position) break;
            ready[at] = ready[parent]; at = parent;
          }
          ready[at] = input;
        }
        function observe(position: number, knownRevision?: number, firstSupport = false): void {
          const value = values[position];
          if (!value.live) return;
          if (!subscribe && knownRevision === undefined) stats.sourceReceiverCandidates++;
          const support = knownRevision === undefined ? proofSupport(domain!, value) : undefined;
          const revision = knownRevision ?? support!.revision;
          if (revision === undefined) {
            const stop = support!.onChange(() => {
              supportPending.set(value, position);
              changed?.();
            });
            supportWaiting.set(value, stop);
          } else if (revision > domain!.revision) {
            const item = { position, revision };
            let at = future.length;
            future.push(item);
            while (at) {
              const parent = Math.floor((at - 1) / 2);
              if (future[parent].revision <= revision) break;
              future[at] = future[parent]; at = parent;
            }
            future[at] = item;
          } else if (!previous || arrival || firstSupport || revision > previous.revision) receive(value);
        }
      },
      close(): void {
        active = false;
        for (const stop of supportWaiting.values()) stop();
        supportWaiting.clear(); supportPending.clear(); sourceThrough.clear(); future.length = 0;
      }
    };
  }
  function useNative(value: Operand): void {
    if (!isNativeNode(value.node) || value.nativeUsed) return;
    value.nativeUsed = true;
    stats.usedNativeChoices++;
    if (value.node.nativeDeferred) stats.releasedLeaves++;
  }
  function requestNodes(requests: readonly ConstraintRequest[], from = 0, to = requests.length): void {
    const sources = new Map<ConstraintProducer, ConstraintRequest[]>();
    for (let i = from; i < to; i++) {
      const request = requests[i];
      const source = request.node.producer!;
      let batch = sources.get(source);
      if (!batch) sources.set(source, batch = []);
      batch.push(request);
    }
    for (const [source, batch] of sources) source.request(batch);
  }

  // Complete consumers observe each requested output through its original
  // producing operation. Other consumers retain their own
  // exact raw/current requests. Even an empty output keeps this original
  // goal so a later source change can reopen it without widening an old cut.
  function collectOutputNodes(nodes: Iterable<ConstraintNode>, partial: boolean,
    target: Set<ConstraintNode>, additional = initialRequests): void {
    const requests: ConstraintRequest[] = [];
    for (const node of nodes) {
      target.add(node);
      requested.add(node);
      let state = outputRequests.get(node);
      if (!state) outputRequests.set(node, state = {
        partial, through: 0, cuts: new Map(), pending: new Set(), unsubscribe: []
      });
      state.partial = state.partial || partial;
      const sources = node.producer!.currentSources?.(node, state.partial);
      if (!sources) {
        requests.push({ node });
        continue;
      }
      while (state.through < sources.length) {
        const source = sources[state.through++];
        if (source.node !== node) throw new TypeError("Output observation changed its original source");
        if (state.cuts.has(source)) continue;
        const domain = source.snapshot();
        state.cuts.set(source, domain);
        requests.push({ node, domain });
        const current = state;
        current.unsubscribe.push(source.onChange(() => {
          current.pending.add(source);
          notifyCarrier(node, current.partial);
        }));
      }
      for (const source of state.pending) {
        state.pending.delete(source);
        const domain = source.snapshot();
        if (state.cuts.get(source) === domain) continue;
        state.cuts.set(source, domain);
        requests.push({ node, domain });
      }
    }
    collectTierNodes(requests, target, additional);
  }

  // Requests retain the immutable source cut. A packed node is only its
  // identity; it cannot authorize the other alternatives in that cell.
  function collectTierNodes(tierRoots: readonly ConstraintRequest[], target: Set<ConstraintNode>,
    additional = initialRequests): void {
    // An unrestricted source request includes every original producing
    // edge. A lower-scoring edge can establish the first priority of a
    // result which later improves. Ranking orders root requests; it cannot
    // silently narrow their source support to maximum-score descendants.
    const pending: ConstraintRequest[] = tierRoots.slice();
    while (pending.length) {
      const current = originalRequest(pending.pop()!);
      const { node, domain } = current;
      target.add(node);
      requested.add(node);
      if (current.expanded && (domain || current.complete && current.through === node.edges.length)) continue;
      let announced = !current.expanded;
      if (announced) additional.push(current);
      current.expanded = true;
      if (domain) {
        const activated = originalRequests.get(node)!.activated;
        const previous = activated.get(domain.scope);
        // Earlier activated incidences stay on the same original graph.
        // The next immutable cut contributes only its actual paired changes;
        // an older requested cut still tests its own exact proof membership.
        if (!previous || previous.revision < domain.revision) activated.set(domain.scope, domain);
        for (const change of domain.changesSince(previous)) {
          stats.requestEdgeVisits++;
          if (change.edge.mother !== node) throw new TypeError("Source request changed its original producing edge");
          add(change.edge, change.current);
        }
      } else {
        for (let i = current.complete ? current.through : 0; i < node.edges.length; i++) {
          const edge = node.edges[i];
          stats.requestEdgeVisits++;
          if (edge.mother !== node) throw new TypeError("Source request changed its original producing edge");
          if (!node.producer!.supportsEdge(edge)) continue;
          const arm = node.producer!.inputs(edge);
          watchRequestInputs(current, edge);
          if (arm) add(edge, arm);
        }
      }
      current.complete = true;
      current.through = node.edges.length;
      function add(edge: ConstraintEdge, arm: InputDomains): void {
        if (!recordRequestArm(current, edge, arm)) return;
        if (!announced) { additional.push(current); announced = true; }
        // Keep the two child scopes together on the original incidence.
        // Each original producer receives its own immutable child request.
        pending.push({ node: edge.left, domain: arm.left }, { node: edge.right, domain: arm.right });
      }
    }
  }

  /** An ordinary caller requests original source support, then resumes
   * the same ordered Work frontier used by complete/fragment consumers. */
  function requestSources(requests: readonly ConstraintRequest[], receive: (sign: HpsgSign) => void,
    onSourceChange?: (request: ConstraintRequest) => void) {
    const receiver: SourceReceiver = { receive, seen: new WeakSet(), active: true };
    const attached = new Set<RequestedSource>();
    const attachments = new Map<ConstraintNode, Map<InputDomain | undefined, RequestedSource>>();
    interface SourceInput {
      source: RequestedSource;
      readonly cursor: ReturnType<typeof readSourceInputs>;
      reading?: boolean;
    }
    const inputs = new Map<RequestedSource, SourceInput>();
    const pendingInputs = new Set<SourceInput>();
    let refreshing = false;
    const deliver = (value: LiveValue) => receiveSource(receiver, value);
    function attach(key: ConstraintRequest): RequestedSource {
      const source = originalRequest(key);
      if (attached.has(source)) return source;
      attached.add(source);
      let domains = attachments.get(source.node);
      if (!domains) attachments.set(source.node, domains = new Map());
      domains.set(source.domain, source);
      // Construction is inert. Store the native cursor before any read can
      // call its consumer and detach this exact source from inside delivery.
      let input: SourceInput;
      const cursor = readSourceInputs(source.node, () => {
        if (!receiver.active || inputs.get(input.source) !== input) return;
        pendingInputs.add(input);
        onSourceChange?.(input.source);
      });
      input = { source, cursor };
      inputs.set(source, input);
      const receivers = source.receivers ??= new Set();
      const first = !receivers.size;
      receivers.add(receiver);
      if (first) attachSourceReceiver(source);
      return source;
    }
    function activate(keys: readonly ConstraintRequest[]) {
      const additional: ConstraintRequest[] = [];
      collectTierNodes(keys, requested, additional);
      prepareFrontier();
      if (additional.length) {
        lastEvent = undefined;
        requestNodes(additional);
      }
    }
    for (const key of requests) attach(key);
    if (requests.length) activate(requests);
    function read(source: RequestedSource): void {
      const input = inputs.get(source);
      if (!input) return;
      if (input.reading) {
        pendingInputs.add(input);
        onSourceChange?.(source);
        return;
      }
      pendingInputs.delete(input);
      input.reading = true;
      try {
        input.cursor.read(source.domain, value => {
          // A callback may advance this same observer to a later source cut.
          // Its remaining old-cut values remain licensed by that live binding.
          if (receiver.active && attached.has(input.source) && inputs.get(input.source) === input) deliver(value);
        });
      } finally { input.reading = false; }
    }
    function refresh(): void {
      if (!receiver.active || refreshing || !pendingInputs.size) return;
      refreshing = true;
      try {
        // The original proof notification identifies this exact input.
        // Drain its native source update before reading the retained cursor.
        for (const input of pendingInputs) {
          if (input.reading) continue;
          pendingInputs.delete(input);
          drainCarrier();
          if (inputs.get(input.source) === input) read(input.source);
        }
      } finally { refreshing = false; }
    }
    for (const source of attached) read(source);
    function detachSource(source: RequestedSource): void {
      attached.delete(source);
      const input = inputs.get(source);
      if (input) { input.cursor.close(); pendingInputs.delete(input); }
      inputs.delete(source);
      const domains = attachments.get(source.node)!;
      domains.delete(source.domain);
      if (!domains.size) attachments.delete(source.node);
      source.receivers!.delete(receiver);
      if (!source.receivers!.size) detachSourceReceiver(source);
    }
    return {
      refresh,
      peek(): AgendaOrder | undefined { refresh(); return receiver.active && attached.size ? firstWork()?.order : undefined; },
      take(): boolean {
        refresh();
        if (!receiver.active || !attached.size || !hasWork()) return false;
        stepWork();
        return true;
      },
      /** Remove only this receiver's exact immutable request. Original
       * source activation and every other observer retain their own lifetime.
       * Return the remaining distinct attachments in this original batch. */
      detach(request: ConstraintRequest): number {
        const domains = attachments.get(request.node), source = domains?.get(request.domain);
        if (source) detachSource(source);
        return attached.size;
      },
      /** Continue this same consumer through its original source changes.
       * The previous cut is usable only while this reader actually observes
       * it; a new or detached source receives its full initial observation. */
      advance(updates: readonly { previous?: ConstraintRequest; request: ConstraintRequest }[]): void {
        if (!receiver.active || !updates.length) return;
        const prime = new Map<RequestedSource, InputDomain | undefined>();
        const continueFrom = new Map<RequestedSource, RequestedSource>();
        const replaced = new Set<RequestedSource>(), keys: ConstraintRequest[] = [];
        for (const update of updates) {
          const key = update.request, before = update.previous;
          const prior = before && attachments.get(before.node)?.get(before.domain);
          const previous = prior?.domain && key.domain && prior.node === key.node &&
            prior.domain.scope === key.domain.scope && prior.domain.revision <= key.domain.revision
              ? prior.domain : undefined;
          const present = attachments.get(key.node)?.has(key.domain);
          const source = attach(key);
          if (!prime.has(source)) {
            prime.set(source, previous); keys.push(source);
            if (!present && previous && prior) continueFrom.set(source, prior);
          } else if (prime.get(source) !== previous) {
            prime.set(source, undefined);
            continueFrom.delete(source);
          }
          if (prior && prior !== source) replaced.add(prior);
        }
        // Every new binding is installed before an old binding is released.
        // A cursor moves only with its actually attached forward source. A
        // branching or still-observed old cut retains its own native cursor.
        for (const [source, prior] of continueFrom) {
          if (prime.has(prior)) continue;
          const input = inputs.get(prior);
          if (!input) continue;
          const unused = inputs.get(source)!;
          unused.cursor.close();
          pendingInputs.delete(unused);
          input.source = source;
          inputs.set(source, input);
          inputs.delete(prior);
        }
        for (const prior of replaced) if (!prime.has(prior)) detachSource(prior);
        activate(keys);
        for (const source of prime.keys()) {
          if (!receiver.active) break;
          read(source);
        }
      },
      close(): void {
        if (!receiver.active) return;
        receiver.active = false;
        for (const source of attached) detachSource(source);
        attachments.clear();
        pendingInputs.clear();
      }
    };
  }

  function buildFamily(rule: HpsgPhraseRule<TContext>, ruleIndex: number) {
    const production = rule.restricted!;
    const originalEnvelope = rankEnvelope?.rule === rule ? rankEnvelope : undefined;
    let envelope = originalEnvelope;
    let scope = envelope?.scope;
    const countedCells = !!envelope?.memberCount;
    const excludedRankHeads = originalEnvelope?.localRankHeads;
    const filteredRank = !!excludedRankHeads?.size;
    const bodyStart = scope?.bodyStart, bodyEnd = scope?.bodyEnd;
    let permitsScope = bodyStart === undefined || bodyEnd === undefined ? undefined :
      (start: number, end: number) => end <= bodyEnd || start >= bodyEnd || start === bodyStart;

    // One compiled relation governs native witnesses, incremental support
    // and live delivery. Standalone forests use the same grammar compiler.
    const stable = production.stableDaughters && production.nativeConstraintEdges?.(context)
      ? production.stableDaughters : undefined;
    let retained = stable ? deductions?.get(rule) : undefined;
    const plan = relations?.get(rule) ?? retained?.plan ?? compileDaughterPlan(rule, context);
    if (rule.admission !== "exhaustive" && (plan.production !== rule || !plan.ports))
      throw new TypeError("Unbound forest daughter plan for " + rule.id);
    const binding = plan.constraint;
    if (!binding || binding.production !== production)
      throw new TypeError("Unbound forest constraint plan for " + rule.id);
    const transition = binding;
    const planAssociation = admits?.sealed?.association;
    const association = planAssociation?.production === production ? planAssociation : undefined;
    const rolesFor = production.daughterRoles && ((active: HpsgActiveConstraint) => {
      const original = production.daughterRoles!(active);
      return association ? association.roles(active, original) : original;
    });
    let delivery = new DaughterRelationIndex<Operand>(plan);
    if (stable && deductions && retained?.plan !== plan)
      deductions.set(rule, retained = { plan, actual: new WeakMap() });
    let values = retained?.actual;
    const output: LiveValue[] = [];
    const published: HpsgSign[] = [];
    // Publication follows the live occupants of the original Work slots.
    // Only a retired slot makes their compact delivery indices diverge.
    const publicationOffsets: number[] = [0];
    let publishThrough = 0;
    function invalidateOutput(slot: number): void {
      if (slot >= publishThrough) return;
      publishThrough = slot;
      published.length = publicationOffsets[slot];
    }
    function publishOutput(): HpsgSign[] {
      while (publishThrough < output.length) {
        const value = output[publishThrough++];
        if (value.live) published.push(operandSign(value));
        publicationOffsets[publishThrough] = published.length;
      }
      return published;
    }
    function retireOutput(slot: number, value: Operand): void {
      if (output[slot] === value) invalidateOutput(slot);
    }
    function publishFragment(value: LiveValue, deliver: (slots: HpsgSign[], index: number) => void): void {
      if (!value.live || output[value.slot] !== value) return;
      const slots = publishOutput();
      deliver(slots, publicationOffsets[value.slot]);
    }
    let unchangedRank: ((from: number) => boolean) | undefined;
    let nativeRankSource: HpsgNativeRankSource | undefined;
    const rankInventory = native;
    let rankThrough = native.length;
    let features = production.ranking?.memberFeatures(context, excludedRankHeads?.size
      ? native.filter(sign => !excludedRankHeads.has(sign)) : native,
      (check, source) => { unchangedRank = check; nativeRankSource = source; });
    // A certified rank source changes eligibility, never its original I mode.
    const inputFeatures = features;
    // Both planned and live cells observe the same family. A count
    // requested at a parent also distinguishes its interior operands.
    function cellKey(active: HpsgActiveConstraint): string {
      return "constructed:" + (countedCells ? active.key : active.countFreeKey ?? active.key);
    }
    const { spanStride, nodes, leaves, byStart, byEnd, getCell, setCell, record, index } =
      constraintCarrier(limit, sharedCarrier, plan);
    let producer: ConstraintProducer;
    // A receiving rule observes only its declared open interface. The
    // source node and every closed correlated edge stay unchanged.
    const receiverStates = new WeakMap<ConstraintNode, HpsgActiveConstraint | false | null>();
    function unknownInterface(node: ConstraintNode): void {
      receiverStates.set(node, null);
      completeInterfaces = false;
      incompleteInterface ??= { source: grammar.phraseRules[node.producer!.rule].id,
        receiver: rule.id, start: node.start, end: node.end };
    }
    function receiverState(node: ConstraintNode): HpsgActiveConstraint | undefined | null {
      if (!node.producer) return node.active;
      if (node.producer === producer) {
        if (isNativeNode(node) || !plan.currentQuery) return node.active;
        // Constructed own sources are projected per original incidence.
        // Their packed mother I does not discharge an inherited current query.
        return null;
      }
      const known = receiverStates.get(node);
      if (known !== undefined) return known === false ? undefined : known;
      const active = transition.project
        ? transition.project(node.producer.plan.constraint!.production, node.active, node.start, node.end)
        : null;
      receiverStates.set(node, active === undefined ? false : active);
      return active;
    }
    function activeFor(node: ConstraintNode, row?: ConstraintQueryRow): HpsgActiveConstraint | undefined {
      const active = row ? receivingQuery!.project(row) : receiverState(node);
      if (active === null) { unknownInterface(node); return; }
      return active;
    }
    interface ReceiverProjection {
      // The view owns this projection for one source node and receiver.
      // Share only its pure interface, never the support behind a join.
      term?: StructuralTerm;
      readonly active: HpsgActiveConstraint | undefined | null;
      readonly query?: ConstraintQueryRow;
      readonly source?: ConstraintSourceHandle;
    }
    interface ReceiverGroup {
      readonly projection: ReceiverProjection;
      readonly source: ConstraintSourceGroup;
    }
    interface ReceiverQueryView {
      readonly query: ConstraintQueryRow;
      readonly source: ConstraintSourceHandle;
      readonly pending: Set<ConstraintEdge>;
      readonly seen: WeakSet<ConstraintEdge>;
      readonly groups: Map<string | null, ReceiverGroup>;
    }
    interface ReceiverView {
      through: number; edgeThrough: number; requiresCurrent: boolean; partial: boolean;
      readonly values: ReceiverProjection[];
      readonly groups: Map<string, ReceiverGroup>;
      readonly pendingQueries: Set<ReceiverQueryView>;
      unproved?: ReceiverGroup;
    }
    interface ReceiverPairState {
      readonly left: ConstraintNode; readonly right: ConstraintNode; readonly partial: boolean;
      leftThrough: number; rightThrough: number;
    }
    const receiverViews = new WeakMap<ConstraintNode, ReceiverView>();
    const leftReceiverRows = new WeakMap<ConstraintNode, DaughterRoleRows>();
    const rightReceiverRows = new WeakMap<ConstraintNode, DaughterRoleRows>();
    const changedReceiverInterfaces = new WeakSet<ConstraintNode>();
    const receiverDependents = new WeakMap<ConstraintNode, ReceiverPairState[]>();
    const completeReceiverPairs = new WeakMap<ConstraintNode, WeakMap<ConstraintNode, ReceiverPairState>>();
    const fragmentReceiverPairs = new WeakMap<ConstraintNode, WeakMap<ConstraintNode, ReceiverPairState>>();
    let receiverPartial = false;
    const receivingQuery = plan.currentQuery && constraintCurrentQuery(plan, (node, _row, kind) => {
      if (kind === "interface") changedReceiverInterfaces.add(node);
      // The original carrier publishes query support before any native proof.
      notifyCarrier(node, receiverPartial);
    }, node => notifyCarrier(node, receiverPartial));
    const producingViews = new WeakMap<ConstraintNode, {
      through: number; readonly sources: ConstraintSourceHandle[];
    }>();
    function producingSources(node: ConstraintNode, partial: boolean): readonly ConstraintSourceHandle[] {
      const prior = receiverPartial;
      receiverPartial = partial;
      try {
        let view = producingViews.get(node);
        if (!view) producingViews.set(node, view = {
          through: 0, sources: []
        });
        // This explicit observer reads the same bound query through every
        // original producing edge, including edges without an inherited
        // obligation. Unknown native/producing stages have an actual row;
        // only a proved undefined transition contributes no source support.
        // Do not add an unobserved plain cut beside these current rows.
        const rows = receivingQuery!.rows(node).rows;
        while (view.through < rows.length)
          view.sources.push(receivingQuery!.source(node, [rows[view.through++]]));
        return view.sources;
      } finally { receiverPartial = prior; }
    }
    function admitReceiverProjection(node: ConstraintNode, view: ReceiverView,
      projection: ReceiverProjection, partial: boolean): void {
      if (projection.active === undefined) return;
      let admitted = false;
      const admit = () => {
        if (admitted) return;
        admitted = true;
        view.values.push(projection); stats.receiverInterfaceAdmissions++;
        changedReceiverInterfaces.add(node);
        notifyCarrier(node, view.partial || partial);
      };
      // A current I with only plain support must not become an unknown
      // required input. The same negative source fact wakes this exact row
      // once if later original support makes its required domain nonempty.
      if (!projection.source || projection.source.whenNonempty(admit)) admit();
    }
    function receiverRows(node: ConstraintNode, partial: boolean): readonly ReceiverProjection[] {
      let view = receiverViews.get(node);
      if (!view) receiverViews.set(node, view = {
        through: 0, edgeThrough: 0, requiresCurrent: false, partial,
        values: [], groups: new Map(), pendingQueries: new Set()
      });
      view.partial = view.partial || partial;
      const own = node.producer === producer && !isNativeNode(node) && !!receivingQuery;
      if (own) {
        const prior = receiverPartial;
        receiverPartial = partial;
        try {
          while (view.edgeThrough < node.edges.length) {
            const edge = node.edges[view.edgeThrough++], inputs = edge.projectionInputs;
            stats.receiverEdgeProjections++;
            const projected = edge.active && transition.project
              ? transition.project(production, edge.active, node.start, node.end, inputs) : null;
            if (projected === undefined) continue;
            const required = inputs &&
              (inputs.leftCurrent !== undefined || inputs.rightCurrent !== undefined);
            if (required) {
              // Advance the same current operation through this producing
              // stage before its output is used at the next incidence.
              view.requiresCurrent = true;
              continue;
            }
            if (inputs && projected !== null) {
              let group = view.groups.get(projected.key);
              if (!group) {
                const source = receivingQuery!.group(receivingQuery!.source(node, [], "plain"), projected.key);
                group = { source, projection: { active: projected, source } };
                view.groups.set(projected.key, group);
                if (source.include(edge)) stats.receiverGroupIncludes++;
                admitReceiverProjection(node, view, group.projection, partial);
              } else if (group.source.include(edge)) stats.receiverGroupIncludes++;
              continue;
            }
            // Missing original premises are not certified ordinary support.
            // Retain that exact edge as an unresolved source until a matched
            // nonempty receiver incidence asks for its interface.
            let unproved = view.unproved;
            if (!unproved) {
              const source = receivingQuery!.group(receivingQuery!.source(node), "unproved-original-premise");
              unproved = view.unproved = { source, projection: { active: null, source } };
              if (source.include(edge)) stats.receiverGroupIncludes++;
              admitReceiverProjection(node, view, unproved.projection, partial);
            } else if (unproved.source.include(edge)) stats.receiverGroupIncludes++;
          }
        } finally { receiverPartial = prior; }
        if (!view.requiresCurrent) return view.values;
      } else {
        const active = receiverState(node);
        if (active !== null || !receivingQuery) {
          if (!view.values.length) view.values.push({ active });
          return view.values;
        }
      }
      const prior = receiverPartial;
      receiverPartial = partial;
      let rows: readonly ConstraintQueryRow[];
      try { rows = receivingQuery!.rows(node).rows; }
      finally { receiverPartial = prior; }
      while (view.through < rows.length) {
        const query = rows[view.through++];
        const source = receivingQuery!.source(node, [query], own ? "required" : undefined);
        if (isNativeNode(node)) {
          // Native bags are classified by the complete native I key.
          admitReceiverProjection(node, view,
            { active: receivingQuery!.project(query), query, source }, partial);
          continue;
        }
        const current: ReceiverQueryView = {
          query, source, pending: new Set(), seen: new WeakSet(), groups: new Map()
        };
        for (const edge of query.arms.keys()) current.pending.add(edge);
        view.pendingQueries.add(current);
        // The existing query support relation supplies the exact changed
        // original edge. Later same-I D never rescans prior edge prefixes.
        const retainedView = view;
        (query.supportReaders ??= new Set()).add(edge => {
          if (!edge || current.seen.has(edge)) return;
          current.pending.add(edge); retainedView.pendingQueries.add(current);
          changedReceiverInterfaces.add(node);
          notifyCarrier(node, retainedView.partial || receiverPartial);
        });
      }
      for (const current of view.pendingQueries) {
        view.pendingQueries.delete(current);
        for (const edge of current.pending) {
          current.pending.delete(edge);
          if (current.seen.has(edge)) continue;
          current.seen.add(edge); stats.receiverEdgeProjections++;
          const query = current.query;
          // The packed node can contain distinct exact producing I values.
          // Preserve their joint support with the current-I row; never pass
          // an arbitrary first edge or packed mother I to this observer.
          const active = receivingQuery!.project(query, edge);
          if (active === undefined) continue;
          const key = active === null ? null : active.key;
          let group = current.groups.get(key);
          if (!group) {
            const source = receivingQuery!.group(current.source, key === null ? "?" : ":" + key);
            group = { source, projection: { active, query, source } };
            current.groups.set(key, group);
            if (source.include(edge)) stats.receiverGroupIncludes++;
            admitReceiverProjection(node, view, group.projection, partial);
          } else if (group.source.include(edge)) stats.receiverGroupIncludes++;
        }
      }
      return view.values;
    }
    function retainReceiverPair(node: ConstraintNode, state: ReceiverPairState) {
      if (!receivingQuery || receiverState(node) !== null) return;
      let dependents = receiverDependents.get(node);
      if (!dependents) receiverDependents.set(node, dependents = []);
      dependents.push(state);
    }
    const receiverRoles = new WeakMap<ConstraintNode, { left: number; right: number }>();

    const sharedSources = production.ranking?.sharedSources?.(native, features);
    // A shared source projection is specific to its current set of
    // alternatives. Only reuse independently classified native terms.
    let inventory: WeakMap<HpsgSign, StructuralTerm> | undefined;
    if (retained && projectRootRanks && features !== undefined && !sharedSources) {
      if (retained.inventory?.features !== features)
        retained.inventory = { features, leaves: new WeakMap() };
      inventory = retained.inventory.leaves;
    }
    // Native choices share only the complete declared interface at the same
    // span in this bound plan. Closed signs and their original orders remain
    // separate choices. Constructed cells keep their correlated binary edges.
    const nativeKey = (active: HpsgActiveConstraint) => "native:" + active.key;
    type NativeLocation = { node: ConstraintNode; index: number };
    // An absent interface is recorded on this original source too; reopening
    // its gate must not rerun the classifier or create another choice.
    const nativeLocations = new WeakMap<HpsgSign, NativeLocation | null>();
    let nativeIdentity = carrierNodes.length;
    for (const sign of native) {
      if (!allowedNative(sign)) continue;
      let term = inventory?.get(sign);
      const identity = nativeIdentity;
      if (term?.identity !== identity) term = undefined;
      const active = term?.active ?? transition.classify(sign, identity, nativeRankSource ? inputFeatures : features, sharedSources);
      if (!active) { nativeLocations.set(sign, null); continue; }
      nativeIdentity++;
      if (!term) term = { identity, active };
      inventory?.set(sign, term);
      const { start, end } = sign.span, key = nativeKey(active);
      const existing = getCell(start, end, key);
      if (existing) {
        const choices = existing.nativeChoices as HpsgSign[];
        nativeLocations.set(sign, { node: existing, index: choices.length });
        choices.push(sign);
        continue;
      }
      const node: ConstraintNode = { id: identity, start, end, active, term, nativeChoices: [sign], edges: [] };
      setCell(start, end, key, node);
      nativeLocations.set(sign, { node, index: 0 });
      index(node); leaves.push(node);
    }
    // Every complete binary derivation tiles [0, limit) with adjacent leaf
    // spans. A leaf can participate only if its start is reachable from 0
    // and its end can reach limit. Leave every original leaf in the live
    // inventory: these two indexes serve the preliminary proof only.
    function missingRoles(node: ConstraintNode): never {
      const source = node.producer ? grammar.phraseRules[node.producer.rule].id : "native source";
      throw new TypeError("Missing native receiving-role interface from " + source + " to " + rule.id +
        " at " + node.start + ":" + node.end);
    }
    function declaredRoles(node: ConstraintNode, active: HpsgActiveConstraint): { left: number; right: number } {
      const value = rolesFor?.(active);
      if (!value) return missingRoles(node);
      return { left: value.left, right: value.right };
    }
    const operandRoles = (node: ConstraintNode) => {
      if (!node.producer || node.producer === producer && (!receivingQuery || isNativeNode(node))) {
        const source = node.term ?? node;
        return source.roles ?? (source.roles = declaredRoles(node, node.active));
      }
      const prior = receiverRoles.get(node);
      if (prior) return prior;
      const active = receiverState(node);
      const roles = active === null
        ? transition.constructedRoles?.(node.producer!.plan.constraint!.production, node.active, node.end)
        : active ? declaredRoles(node, active) : { left: 0, right: 0 };
      if (!roles) return missingRoles(node);
      const value = { left: roles.left, right: roles.right };
      receiverRoles.set(node, value);
      return value;
    };
    let prefix: Uint8Array | undefined, suffix: Uint8Array | undefined;
    // A complete derivation tiles the same source with native leaves.
    // Their typed nonempty roles are required at every real edge. Use
    // that relaxed weighted cover as an upper bound independent of
    // binary association. An authored witness at the upper bound need
    // not build unrelated subspans to prove that the bound is tight.
    function witnessedCover(observe?: HpsgMotherAcceptance["observeLive"]):
      { sign: HpsgSign; bound: HpsgUnpackBound } | undefined {
      const rootWitness = scope?.witnessedRoots?.[0];
      const nativeRanks = production.ranking;
      if (prefix && suffix && rootWitness && scope?.certifyEffects?.(rootWitness, observe) && envelope &&
          nativeRanks && Number.isSafeInteger(nativeRanks.scoreIncrement) && nativeRanks.scoreIncrement >= 0 &&
          Number.isSafeInteger(nativeRanks.evidenceIncrement) && nativeRanks.evidenceIncrement >= 0 &&
          production.nativeConstraintEdges?.(context) && rolesFor &&
          rootWitness.span.start === 0 && rootWitness.span.end === limit &&
          rootWitness.consumedTokenIndices.length === limit) {
        const best = new Float64Array(limit + 1).fill(-Infinity);
        const evidence = new Float64Array(limit + 1).fill(Infinity);
        let integral = true;
        best[0] = 0; evidence[0] = 0;
        for (let start = 0; start < limit; start++) {
          if (best[start] === -Infinity) continue;
          for (const node of byStart[start] ?? []) {
            const role = rolesFor(node.active);
            if (!role.left && !role.right) continue;
            const end = node.end;
            for (const leaf of nativeSigns(node)!) {
              const score = best[start] + leaf.score + (start ? nativeRanks.scoreIncrement : 0);
              const proofSize = evidence[start] + evidenceLength(leaf) + (start ? nativeRanks.evidenceIncrement : 0);
              if (leaf.score < 0 || !Number.isSafeInteger(leaf.score) ||
                  !Number.isSafeInteger(score) || !Number.isSafeInteger(proofSize)) integral = false;
              if (score > best[end] || score === best[end] && proofSize < evidence[end]) {
                best[end] = score; evidence[end] = proofSize;
              }
            }
          }
        }
        const order = orders.get(native[0])?.created;
        // The representative used to establish ownership can rank below
        // another signed reading of the same complete modifier. Only a
        // tight leaf at that boundary could close this particular proof.
        // Leave unresolved competing meanings to the ranked family.
        const reaches = (sign: HpsgSign) => sign.score > best[limit] ||
          sign.score === best[limit] && evidenceLength(sign) <= evidence[limit];
        let proved = rootWitness;
        if (integral && !reaches(proved)) {
          // All of these roots were already built during native admission.
          // Keep the source order of members, links and choice assignments.
          let direct: HpsgSign | undefined;
          for (const candidate of scope.witnessedRoots!) {
            if (!reaches(candidate) || !scope.certifyEffects(candidate, observe)) continue;
            if (direct && !sameSign(direct, candidate)) return;
            direct = candidate;
          }
          if (direct) proved = direct;
        }
        if (integral && !reaches(proved) && !scope.chooseObserved && scope.completeScope && scope.witnesses) {
          const start = scope.bodyEnd, end = scope.complete;
          let choice: HpsgSign | undefined;
          choiceScan: for (const node of byStart[start] ?? []) {
            if (node.end !== end || !rolesFor(node.active).right) continue;
            for (const sign of nativeSigns(node)!) {
              if (sign.consumedTokenIndices.length !== end - start ||
                  best[start] + sign.score + nativeRanks.scoreIncrement !== best[end] ||
                  evidence[start] + evidenceLength(sign) + nativeRanks.evidenceIncrement !== evidence[end] ||
                  !scope.witnesses.some(w => w.span.start === start && w.span.end === end && w.type === sign.type)) continue;
              if (choice && !sameSign(choice, sign)) { choice = undefined; break choiceScan; }
              choice ??= sign;
            }
          }
          if (choice) {
            const candidate = scope.completeScope(choice);
            if (candidate && candidate.span.start === 0 && candidate.span.end === limit &&
                candidate.consumedTokenIndices.length === limit && reaches(candidate) &&
                scope.certifyEffects(candidate, observe)) proved = candidate;
          }
        }
        if (order && integral && best[limit] > -Infinity && reaches(proved)) {
          return { sign: proved, bound: { rule, score: best[limit], evidence: evidence[limit],
            ownedSource: envelope.ownedSource, features: envelope.features,
            maximumFeatures: envelope.features, first: order } };
        }
      }
    }
    return buildCoveredFamily();

    function edgeInputDomains(edge: ConstraintEdge): InputDomains | undefined {
      if (!edge.leftSource && !edge.rightSource && !edge.leftQuery && !edge.rightQuery) return unrestrictedInputs;
      if (!receivingQuery && (!edge.leftSource && edge.leftQuery || !edge.rightSource && edge.rightQuery))
        throw new TypeError("Original receiving incidence has no bound current query");
      const left = edge.leftSource?.snapshot() ?? (edge.leftQuery && receivingQuery!.domain([edge.leftQuery]));
      const right = edge.rightSource?.snapshot() ?? (edge.rightQuery && receivingQuery!.domain([edge.rightQuery]));
      if (edge.leftQuery && !left || edge.rightQuery && !right) return;
      return { left, right };
    }
    function buildCoveredFamily() {
    let finished: ReturnType<typeof finishFamily> | undefined;
    let rootCreated: ((node: ConstraintNode) => void) | undefined;
    let nativeOrderAdded: ((sign: HpsgSign) => void) | undefined;
    let realizeSource: ConstraintProducer["realize"];
    let continueSource: ConstraintProducer["continues"];
    let deferSource: HpsgMotherAcceptance["deferMother"];
    const finish = () => finished ?? (finished = finishFamily());
    function realize(left: HpsgSign, right: HpsgSign, accept: HpsgMotherAcceptance,
      pending?: { called: boolean }, order?: AgendaOrder): HpsgSign | undefined;
    function realize(left: HpsgSign | Operand, right: HpsgSign | Operand, accept: HpsgMotherAcceptance,
      pending?: { called: boolean }, order?: AgendaOrder): HpsgSign | NativeUnificationSource | undefined;
    function realize(left: HpsgSign | Operand, right: HpsgSign | Operand, accept: HpsgMotherAcceptance,
      pending?: { called: boolean }, order?: AgendaOrder) {
      finish();
      return realizeSource(left, right, accept, pending, order);
    }
    producer = {
      plan, rule: ruleIndex, ranking: production.ranking, output, publishOutput, retireOutput, publishFragment,
      currentSources: receivingQuery ? (node, partial) => producingSources(node, !!partial) : undefined,
      get delivery() { return delivery; },
      receive(value) { finish().receive(value); },
      receiveEdge(edge, arrival, inputs) { finish().receiveEdge(edge, arrival, inputs); },
      discover(node) { finish().discover(node); },
      request(requests) { finish().request(requests); },
      inputs: edgeInputDomains,
      supportsEdge(edge) {
        if (!selection || !isNativeNode(edge.left) || isNativeNode(edge.right)) return true;
        const excluded = selection.incompatibleRight(project(edge.left));
        return !excluded || excluded !== project(edge.right);
      },
      step(work) { return finish().step(work); },
      resume(node, cursor) { finish().resume(node, cursor); },
      get failures() { return failures; },
      get deferMother() { finish(); return values ? deferSource : undefined; },
      prior: stable ? (left, right) => {
        finish();
        return values && stable(left, right) ? values.get(delivery.deduction(left, right)) : undefined;
      } : undefined,
      continues(sign, left, right) { finish(); return continueSource(sign, left, right); },
      admits: (left, right) => delivery.admits(left, right),
      port: (sign, left) => delivery.port(sign, left),
      needsNativeLeft: production.needsNativeLeft ? right => production.needsNativeLeft!(right) : undefined,
      realize
    };
    for (const leaf of leaves) leaf.producer = producer;
    // Active daughter terms of this native family completely determine
    // structural composition. Keep each correlated edge as one obligation
    // both for mother demand and for the two directions of live delivery.
    const direct = Boolean(production.nativeConstraintEdges?.(context));
    // A selection property is an entailment of the entire inside domain.
    // In particular, an optimal-only traversal cannot infer it by ignoring a
    // lower-ranked edge. No SYNSEM, edge decision or rank is stored here.
    const selection = direct ? production.selection : undefined;
    const receiverSelections = new WeakMap<ConstraintNode, number>();
    function project(node: ConstraintNode): number {
      // This whole foreign result is one constituent of its receiver.
      // Never apply the receiving mother equation to another rule's children.
      if (node.producer && node.producer !== producer) {
        const staticActive = receiverState(node);
        if (staticActive !== null || !receivingQuery) {
          const previous = receiverSelections.get(node);
          if (previous !== undefined) return previous;
          const value = staticActive ? selection!.leaf(staticActive) : 0;
          receiverSelections.set(node, value);
          return value;
        }
        // This property must hold for every supported current row. Unknown
        // or mixed rows establish no common selection property.
        let common = 0;
        for (const row of receiverRows(node, false)) {
          if (row.active === undefined) continue;
          const value = row.active ? selection!.leaf(row.active) : 0;
          if (!value || common && common !== value) return 0;
          common = value;
        }
        return common;
      }
      if (node.selection !== undefined) return node.selection;
      if (isNativeNode(node)) return node.selection = selection!.leaf(node.active);
      let common = 0;
      for (const edge of node.edges) {
        const left = project(edge.left);
        if (!left) return node.selection = 0;
        const right = project(edge.right);
        if (!right) return node.selection = 0;
        const value = selection!.mother(node.active, left, right);
        if (!value || common && common !== value) return node.selection = 0;
        common = value;
      }
      return node.selection = common;
    }
    const roles = production.nativeConstraintEdges?.(context) ? rolesFor : undefined;
    for (const leaf of leaves) leaf.roles = leaf.start === 0 && leaf.end === limit
      ? { left: 0, right: 0 } : operandRoles(leaf);
    // In a reopened connected domain all arms of a cell must be known
    // before it can propagate a witness. Every binary mother is strictly
    // wider than both daughters. A later fragment has its own new support.
    const widths: ConstraintNode[][] | undefined = retained && direct ? [] : undefined;
    // Permanent grammatical failures are independent of demand ranking.
    // Partial and unranked callers use the same immutable input states.
    const failures = retained?.failures?.advance();
    // The receiver's pure terms are indexed by the full projected interface
    // and exact span, independently of the source producer's closed support.
    // This is the same StructuralTerm join table for native and foreign inputs.
    const projectedTerms = new Map<number, Map<string, StructuralTerm>>();
    function projectedTerm(node: ConstraintNode, active: HpsgActiveConstraint): StructuralTerm {
      const span = node.start * spanStride + node.end;
      let at = projectedTerms.get(span);
      if (!at) projectedTerms.set(span, at = new Map());
      let term = at.get(active.key);
      if (!term) {
        // A source cover's association decisions never enter join tables
        // shared with another cover or with an unrestricted parse.
        term = !association && (!node.producer || node.producer === producer) && node.term?.active.key === active.key
          ? node.term : { active };
        at.set(active.key, term);
      }
      return term;
    }
    let graphSeed: CarrierSeed | undefined;


    interface DeferredCountProposal {
      readonly leftRow: ReceiverProjection; readonly rightRow: ReceiverProjection;
      readonly active: HpsgActiveConstraint; readonly term?: StructuralTerm;
      readonly partial: boolean;
    }
    interface DeferredPair {
      readonly left: ConstraintNode; readonly right: ConstraintNode; readonly at: number;
      complete: boolean; partial: boolean;
      counts?: Set<DeferredCountProposal>;
    }
    interface DeferredSpan {
      readonly start: number;
      readonly end: number;
      readonly pairs: Set<DeferredPair>;
      readonly following: Map<ConstraintNode, Map<ConstraintNode, DeferredPair>>;
      active: boolean;
      admitted?: boolean;
      observation?: ConstraintSpanObservation;
    }
    interface DeferredBranch {
      left?: DeferredBranch;
      right?: DeferredBranch;
      span?: DeferredSpan;
    }
    interface DeferredWidthRow {
      high: number;
      root: DeferredBranch | undefined;
    }
    // A prefix/suffix asks for one original endpoint. Index only the
    // dependency widths admitted at that endpoint, not the square of
    // the complete input length. Fixed-width constituent scopes retain
    // the same update and query depth as unrelated scopes are added.
    const deferredForward = new Map<number, DeferredWidthRow>();
    const deferredReverse = new Map<number, DeferredWidthRow>();
    let deferredSequence = 0;
    const deferredSpans = new Map<number, DeferredSpan>();
    const deferredStarts = new Map<number, Set<DeferredSpan>>(), deferredEnds = new Map<number, Set<DeferredSpan>>();
    const changedScopeSpans = new Set<DeferredSpan>();
    // This receipt owns references to the existing deferred pair records.
    const receiptPairs = new Set<DeferredPair>();
    let receiptBinding = currentPair;
    let receiptObservation: ConstraintWorkObservation | undefined;
    // The queue retains an actually observed withdrawal even if a caller
    // attempts to restore that receipt before the current reader resumes.
    let receiptChange: ForestRankEnvelope<TContext> | null | undefined;
    const receiptAcceptance: HpsgMotherAcceptance = () => true;
    const waitingStarts = new Map<number, ConstraintNode[]>(), waitingEnds = new Map<number, ConstraintNode[]>();
    const waitingNodes = new WeakSet<ConstraintNode>();
    function editDeferred(branch: DeferredBranch | undefined, low: number, high: number,
      width: number, span?: DeferredSpan): DeferredBranch | undefined {
      stats.deferredSpanProbes++;
      if (!branch && !span) return;
      if (low === high) return span ? { span } : undefined;
      branch ??= {};
      const middle = Math.floor((low + high) / 2);
      if (width <= middle) branch.left = editDeferred(branch.left, low, middle, width, span);
      else branch.right = editDeferred(branch.right, middle + 1, high, width, span);
      return branch.left || branch.right ? branch : undefined;
    }
    function indexDeferred(rows: Map<number, DeferredWidthRow>, endpoint: number,
      width: number, span?: DeferredSpan): void {
      let row = rows.get(endpoint);
      if (!row) {
        if (!span) return;
        rows.set(endpoint, row = { high: 1, root: undefined });
      }
      while (row.high < width) {
        if (!span) return;
        if (row.root) row.root = { left: row.root };
        row.high = 2 * row.high + 1;
      }
      row.root = editDeferred(row.root, 0, row.high, width, span);
      if (!row.root) rows.delete(endpoint);
    }
    function unindexDeferred(span: DeferredSpan): void {
      const width = span.end - span.start;
      indexDeferred(deferredForward, span.start, width);
      indexDeferred(deferredReverse, span.end, width);
    }
    function originalSpan(start: number, end: number): DeferredSpan {
      const key = start * spanStride + end;
      let span = deferredSpans.get(key);
      if (!span) {
        span = { start, end, pairs: new Set(), following: new Map(), active: false };
        deferredSpans.set(key, span);
      }
      return span;
    }
    function permitsSpan(start: number, end: number): boolean {
      const key = start * spanStride + end;
      let span = deferredSpans.get(key);
      if (!admits && !span?.observation) return true;
      if (!currentPair?.observeSpan) return !admits || admits(start, end);
      span ??= originalSpan(start, end);
      if (!span.observation) {
        const original = span;
        span.observation = currentPair.observeSpan(rule, span, start, end, () => {
          original.admitted = undefined;
          changedScopeSpans.add(original);
          scopePending = true;
          extendClosed = replaceBlocked = undefined;
        });
      }
      return span.admitted ??= span.observation.read();
    }
    function activateDeferred(span: DeferredSpan): void {
      if (span.active) return;
      span.active = true;
      let starts = deferredStarts.get(span.start), ends = deferredEnds.get(span.end);
      if (!starts) deferredStarts.set(span.start, starts = new Set());
      if (!ends) deferredEnds.set(span.end, ends = new Set());
      starts.add(span); ends.add(span);
      const width = span.end - span.start;
      indexDeferred(deferredForward, span.start, width, span);
      indexDeferred(deferredReverse, span.end, width, span);
    }
    function deactivateDeferred(span: DeferredSpan): void {
      span.active = false;
      const starts = deferredStarts.get(span.start), ends = deferredEnds.get(span.end);
      starts?.delete(span); ends?.delete(span);
      if (!starts?.size) deferredStarts.delete(span.start);
      if (!ends?.size) deferredEnds.delete(span.end);
    }
    function deferredPair(left: ConstraintNode, right: ConstraintNode): DeferredPair {
      const span = originalSpan(left.start, right.end);
      activateDeferred(span);
      let following = span.following.get(left);
      if (!following) span.following.set(left, following = new Map());
      let pair = following.get(right);
      if (!pair) {
        pair = { left, right, at: ++deferredSequence, complete: false, partial: false };
        following.set(right, pair);
        span.pairs.add(pair);
      }
      return pair;
    }
    function finishDeferredPair(pair: DeferredPair): void {
      const span = originalSpan(pair.left.start, pair.right.end);
      const following = span.following.get(pair.left);
      if (!following || following.get(pair.right) !== pair) return;
      if (pair.complete || pair.partial || pair.counts?.size) {
        activateDeferred(span);
        return;
      }
      following.delete(pair.right);
      if (!following.size) span.following.delete(pair.left);
      span.pairs.delete(pair);
      receiptPairs.delete(pair);
      if (!span.pairs.size && span.active) {
        deactivateDeferred(span);
        unindexDeferred(span);
      }
    }
    function deferPair(left: ConstraintNode, right: ConstraintNode, partial: boolean): DeferredPair {
      const pair = deferredPair(left, right);
      if (partial) pair.partial = true;
      else pair.complete = true;
      return pair;
    }
    function deferReceiptPair(left: ConstraintNode, right: ConstraintNode, partial: boolean): void {
      receiptPairs.add(deferPair(left, right, partial));
    }
    function deferComposedPair(left: ConstraintNode, right: ConstraintNode,
      proposal: DeferredCountProposal, receipt: boolean): void {
      const pair = deferredPair(left, right);
      (pair.counts ??= new Set()).add(proposal);
      if (receipt) receiptPairs.add(pair);
    }
    function resumeDeferredPair(waiting: DeferredPair, partial: boolean, all: boolean): void {
      const complete = waiting.complete, fragment = waiting.partial;
      // Keep the original continuations in their owner while pair() receives
      // any new projected rows; resume only the earlier composed proposals.
      let remaining = waiting.counts?.size ?? 0;
      if (all) waiting.complete = waiting.partial = false;
      else if (partial) waiting.partial = false;
      else waiting.complete = false;
      stats.deferredPairWakes++;
      if (all) {
        if (complete) pair(waiting.left, waiting.right, false);
        if (fragment) pair(waiting.left, waiting.right, true);
      } else pair(waiting.left, waiting.right, partial);
      if (remaining) for (const proposal of waiting.counts!) {
        if (!remaining--) break;
        waiting.counts!.delete(proposal);
        continueComposedPair(waiting.left, waiting.right, proposal.partial,
          proposal.leftRow, proposal.rightRow, proposal.active, proposal.term, proposal);
      }
      finishDeferredPair(waiting);
    }
    function readReceipt(observe?: HpsgMotherAcceptance["observeLive"]): boolean {
      if (!originalEnvelope) return false;
      const receipt = originalEnvelope.receipt;
      if (!receipt?.source) throw new TypeError("Missing original native rank-receipt owner for " + rule.id);
      observe?.(() => receipt.source.provisional, receipt.source, "provisional");
      const current = receipt.source.provisional;
      if (current !== undefined && current !== receipt.original)
        throw new TypeError("Missing original native rank-receipt replacement delta for " + rule.id);
      if (current !== undefined && !envelope)
        throw new TypeError("Missing original native rank-receipt restoration delta for " + rule.id);
      return current !== undefined;
    }
    function receiptChanged(): void {
      receiptChange ??= null;
      if (envelope && originalEnvelope!.receipt.source.provisional === undefined)
        receiptChange = envelope;
      scopePending = true;
      extendClosed = replaceBlocked = undefined;
    }
    function closeReceiptObservation(): void {
      receiptObservation?.close();
      receiptObservation = undefined;
    }
    function bindReceiptObservation(): boolean | undefined {
      if (!originalEnvelope) return false;
      if (receiptBinding !== currentPair) {
        closeReceiptObservation();
        receiptBinding = currentPair;
      }
      // Standalone callers publish through their explicit reopen. A chart
      // instead binds its existing observation for automatic source wake.
      if (!currentPair) return readReceipt();
      if (!receiptObservation) {
        const receipt = originalEnvelope.receipt;
        if (!receipt?.source) throw new TypeError("Missing original native rank-receipt owner for " + rule.id);
        receiptObservation = currentPair?.observeScope?.(rule, receipt.original, receiptChanged);
        if (!receiptObservation)
          throw new TypeError("Missing original native rank-receipt observation for " + rule.id);
      }
      const present = receiptObservation.run(() => readReceipt(receiptAcceptance.observeLive), receiptAcceptance);
      if (receiptObservation.current()) return present;
      receiptChanged();
    }
    function consumeReceiptChange(): void {
      const change = receiptChange;
      if (change === undefined) return;
      receiptChange = undefined;
      const present = bindReceiptObservation();
      if (present === undefined) {
        if (change) receiptChange = change;
        return;
      }
      if (present) {
        if (change) throw new TypeError("Missing original native rank-receipt restoration delta for " + rule.id);
        return;
      }
      if (!envelope) return;
      if (!nativeRankSource) {
        if (filteredRank)
          throw new TypeError("Missing original filtered native rank-receipt mode delta for " + rule.id);
        if (!unchangedRank || !unchangedRank(rankThrough))
          throw new TypeError("Changed native rank-receipt mode requires its original provider delta for " + rule.id);
      } else if (excludedRankHeads?.size) {
        // Only the original omitted members join this certified source.
        // Identity withdrawal and replacement are already in nativeLive;
        // a DeferredLeaves gate does not erase original rank support.
        for (const sign of excludedRankHeads)
          if (nativeLive.has(sign)) nativeRankSource.publish(undefined, sign);
        const previous = features;
        features = nativeRankSource.bound;
        if (previous === undefined && features !== undefined) stats.rankEligible++;
      }
      const previous = envelope;
      envelope = undefined;
      scope = undefined;
      permitsScope = undefined;
      // This actual source release opens a new ordered frontier while
      // every queued Work, row, cursor and original agenda rank survives.
      lastEvent = undefined;
      finished?.closeScopeQueries();
      finished?.releaseRankEnvelopeCaps(previous);
      for (const waiting of receiptPairs) {
        receiptPairs.delete(waiting);
        resumeDeferredPair(waiting, false, true);
      }
    }
    function wakeScope(): void {
      consumeReceiptChange();
      for (const span of changedScopeSpans) {
        changedScopeSpans.delete(span);
        if (permitsSpan(span.start, span.end) && span.active)
          releaseDeferred(span.start, span.end, false, undefined, -1, true);
      }
    }
    function releaseDeferred(start: number, end: number, partial: boolean,
      shape?: "prefix" | "suffix", after = -1, scopeChanged = false): void {
      const ready: DeferredPair[] = [], removed: DeferredSpan[] = [];
      const reverse = shape === "suffix", endpoint = reverse ? end : start;
      const minWidth = reverse ? end - after + 1 : after - start + 1;
      const maxWidth = end - start;
      function release(span: DeferredSpan) {
        deactivateDeferred(span);
        removed.push(span);
        for (const edge of span.pairs) ready.push(edge);
        // Each pair remains interned until its actual span and receipt
        // reasons discharge. A wake cannot erase saved receiver proposals.
      }
      function select(branch: DeferredBranch | undefined, low: number, high: number): DeferredBranch | undefined {
        stats.deferredSpanProbes++;
        if (!branch || high < minWidth || low > maxWidth) return branch;
        if (low === high) {
          const span = branch.span!;
          if (!partial && !requestedSpan(graphSeed!, span.start, span.end, false)) return branch;
          release(span); return;
        }
        const middle = Math.floor((low + high) / 2);
        branch.left = select(branch.left, low, middle);
        branch.right = select(branch.right, middle + 1, high);
        return branch.left || branch.right ? branch : undefined;
      }
      if (shape) {
        const rows = reverse ? deferredReverse : deferredForward;
        const row = rows.get(endpoint);
        if (!row) return;
        row.root = select(row.root, 0, row.high);
        if (!row.root) rows.delete(endpoint);
        for (const span of removed) {
          const width = span.end - span.start;
          if (reverse) indexDeferred(deferredForward, span.start, width);
          else indexDeferred(deferredReverse, span.end, width);
        }
      } else {
        const span = deferredSpans.get(start * spanStride + end);
        if (!span?.active) return;
        release(span);
        unindexDeferred(span);
      }
      if (shape) ready.sort((a, b) => a.at - b.at);
      for (const edge of ready) resumeDeferredPair(edge, partial, scopeChanged);
    }
    function wakeComplete(starts: readonly number[], ends: readonly number[]): void {
      for (const [positions, rows, waiting] of [
        [starts, deferredStarts, waitingStarts], [ends, deferredEnds, waitingEnds]
      ] as const) for (const position of positions) {
        const nodes = waiting.get(position);
        waiting.delete(position);
        for (const node of nodes ?? []) {
          stats.nativeGoalWakeVisits++;
          waitingNodes.delete(node);
          register(node, false);
        }
        const spans = rows.get(position);
        rows.delete(position);
        for (const span of spans ?? []) {
          stats.deferredEndpointVisits++;
          if (span.active && carrierPaths!.prefix[span.start] && carrierPaths!.suffix[span.end] &&
              requestedSpan(graphSeed!, span.start, span.end, false))
            releaseDeferred(span.start, span.end, false);
        }
      }
    }
    const completeStaticPairs = new WeakMap<ConstraintNode, WeakSet<ConstraintNode>>();
    const fragmentStaticPairs = new WeakMap<ConstraintNode, WeakSet<ConstraintNode>>();
    const pair = (left: ConstraintNode, right: ConstraintNode, partial = false) => {
      if (admits?.sealed?.admits(left.start, right.end) === false ||
          admits?.sealed?.admitsOperation?.(rule, left.start, left.end, right.end) === false) return;
      const splits = admits?.sealed?.splits?.(left.start, right.end);
      if (splits && splits.indexOf(left.end) < 0) return;
      if (permitsScope && !permitsScope(left.start, right.end)) {
        deferReceiptPair(left, right, partial);
        return;
      }
      if (!permitsSpan(left.start, right.end) ||
          !requestedSpan(graphSeed!, left.start, right.end, partial)) {
        deferPair(left, right, partial);
        return;
      }
      // This domain proved the actual consequent supplies the external
      // modifier. A fragment ending before it cannot select the body.
      if (!partial && scope && left.end === scope.bodyEnd && right.end < scope.complete) {
        deferReceiptPair(left, right, partial);
        return;
      }
      if (!partial && direct && scope && bodyStart !== undefined && left.start === bodyStart && left.end === bodyEnd &&
          singleNative(right) && right.end >= scope.complete && production.admitsSealedRight?.(context, singleNative(right)!) === false) {
        deferReceiptPair(left, right, partial);
        return;
      }
      const waiting = deferredSpans.get(left.start * spanStride + right.end)?.following.get(left)?.get(right);
      if (waiting) {
        if (partial) waiting.partial = false;
        else waiting.complete = false;
      }
      try {
        // Here only native leaves are actual signs. A projected mother
        // still needs the same check once its real daughter is known.
        const nativeLeft = singleNative(left), nativeRight = singleNative(right);
        if (nativeLeft && nativeRight && !delivery.admits(nativeLeft, nativeRight)) return;
        const leftActive = receiverState(left), rightActive = receiverState(right);
        if (leftActive === undefined || rightActive === undefined) return;
        if (receivingQuery && (leftActive === null || rightActive === null)) {
          // The complete and fragment obligations have different scope guards.
          // Retain only a cursor through new query I, never concrete D products.
          const pairs = partial ? fragmentReceiverPairs : completeReceiverPairs;
          let following = pairs.get(left);
          if (!following) pairs.set(left, following = new WeakMap());
          let state = following.get(right);
          if (!state) {
            state = { left, right, partial, leftThrough: 0, rightThrough: 0 };
            following.set(right, state);
            retainReceiverPair(left, state); retainReceiverPair(right, state);
          }
          const leftRows = receiverRows(left, partial), rightRows = receiverRows(right, partial);
          const oldLeft = state.leftThrough, oldRight = state.rightThrough;
          const newLeft = state.leftThrough = leftRows.length;
          const newRight = state.rightThrough = rightRows.length;
          if (!newLeft || !newRight || oldLeft === newLeft && oldRight === newRight) return;
          const visit = (proof: NativePairProof<"receiver">, i: number, j: number, matched = false) => {
            stats.receiverRowPairs++;
            composeReceiverPair(proof, left, right, partial, leftRows[i], rightRows[j], matched);
          };
          if (roles && newLeft > 1 && newRight > 1) {
            const roleFor = roles;
            const index = (node: ConstraintNode, rows: readonly ReceiverProjection[],
              length: number, onLeft: boolean) => {
              const owners = onLeft ? leftReceiverRows : rightReceiverRows;
              let index = owners.get(node);
              if (!index) owners.set(node, index = new DaughterRoleRows());
              index.extend(length, i => {
                stats.receiverRoleRows++;
                const active = rows[i].active;
                if (active === undefined) return 0;
                const ports = active ? roleFor(active) : operandRoles(node);
                return onLeft ? ports.left : ports.right;
              });
              return index;
            };
            nativeCombinationStrategies.receiverRoleDelta.run(index(left, leftRows, newLeft, true),
              index(right, rightRows, newRight, false), { oldLeft, oldRight, newLeft, newRight },
              (proof, i, j) => visit(proof, i, j, true));
          } else {
            const relation = roles ? nativeCombinationStrategies.singletonReceiverDelta :
              nativeCombinationStrategies.declaredReceiverDelta;
            relation.run({ oldLeft, oldRight, newLeft, newRight }, visit);
          }
          return;
        }
        // A new native port can revive an originally refused incidence, but
        // cannot duplicate the same already-composed structural pair.
        const pairs = partial ? fragmentStaticPairs : completeStaticPairs;
        let following = pairs.get(left);
        if (following?.has(right)) return;
        if (!following) pairs.set(left, following = new WeakSet());
        following.add(right);
        nativeCombinationStrategies.observedReceiverPair.run(proof =>
          composeReceiverPair(proof, left, right, partial, { active: leftActive }, { active: rightActive }));
      } finally {
        if (waiting) finishDeferredPair(waiting);
      }
    };
    function composeReceiverPair(proof: NativePairProof<"receiver">, left: ConstraintNode, right: ConstraintNode,
      partial: boolean, leftRow: ReceiverProjection, rightRow: ReceiverProjection, matchedRoles = false) {
      requireNativePairProof(proof, "receiver");
      const a = leftRow.active, b = rightRow.active;
      if (a === undefined || b === undefined) return;
      // A query is obligated only at this actual permitted receiver incidence.
      // A disjoint or excluded row cannot make another supported row unknown.
      if (roles && !matchedRoles) {
        const leftRoles = a ? roles(a) : operandRoles(left);
        const rightRoles = b ? roles(b) : operandRoles(right);
        if (!(leftRoles.left & rightRoles.right)) return;
      }
      if (a === null || b === null) {
        if (a === null) unknownInterface(left);
        if (b === null) unknownInterface(right);
        return;
      }
      // Only the pure relation on the same two daughter terms is stable.
      const leftTerm = direct ? leftRow.term ??= projectedTerm(left, a) : undefined;
      const rightTerm = direct ? rightRow.term ??= projectedTerm(right, b) : undefined;
      const row = leftTerm ? leftTerm.joins ?? (leftTerm.joins = new WeakMap()) : undefined;
      let term = row?.get(rightTerm!);
      if (term === false) return;
      let active = term?.active;
      if (!active) {
        stats.filteringPairs++;
        const retain = association?.retain(a, b);
        active = retain === false ? undefined :
          transition.compose(a, b, left.start, left.end, right.end, retain === true ? undefined : true);
        if (row) row.set(rightTerm!, active ? term = { active } : false);
        if (!active) return;
      }
      continueComposedPair(left, right, partial, leftRow, rightRow, active, term);
    }
    function continueComposedPair(left: ConstraintNode, right: ConstraintNode, partial: boolean,
      leftRow: ReceiverProjection, rightRow: ReceiverProjection, active: HpsgActiveConstraint,
      term?: StructuralTerm, proposal?: DeferredCountProposal): void {
      const a = leftRow.active, b = rightRow.active;
      if (a === undefined || a === null || b === undefined || b === null)
        throw new TypeError("Missing retained native receiver projection");
      // A resumed proposal keeps its exact original rows and pure term.
      // A different current span demand can still defer that same proposal.
      if (proposal && (!permitsSpan(left.start, right.end) ||
          !requestedSpan(graphSeed!, left.start, right.end, partial))) {
        deferComposedPair(left, right, proposal, false);
        return;
      }
      const count = partial ? undefined : envelope?.memberCount?.(left.start, right.end);
      if (count !== undefined && production.ranking?.memberCount(active) !== count) {
        deferComposedPair(left, right, proposal ?? { leftRow, rightRow, active, term, partial }, true);
        return;
      }
      const key = cellKey(active);
      let node = getCell(left.start, right.end, key);
      if (!node) {
        node = { id: nodes.length, start: left.start, end: right.end, active, term, producer, edges: [] };
        setCell(left.start, right.end, key, node); record(node); stats.nodes++;
        rootCreated?.(node);
        if (widths && !partial) (widths[right.end - left.start] ??= []).push(node);
      }
      const projectionInputs: HpsgDaughterProjectionInputs = Object.freeze({
        left: a, right: b,
        leftCurrent: leftRow.query ? leftRow.query.active ?? null : undefined,
        rightCurrent: rightRow.query ? rightRow.query.active ?? null : undefined
      });
      const edge: ConstraintEdge = {
        left, right, mother: node, active, position: node.edges.length, projectionInputs,
        leftQuery: leftRow.query, rightQuery: rightRow.query,
        leftSource: leftRow.source, rightSource: rightRow.source
      };
      if (direct) {
        // A failed edge still supplies the original rank bound and hence
        // the first ordinal of tied alternatives. Retire only its live
        // delivery, never the abstract edge used to order demand.
        if (widths && !partial) {
          let impossible = left.impossible || right.impossible;
          let only: HpsgSign | undefined;
          const a = singleNative(left) ?? left.only, b = singleNative(right) ?? right.only;
          if (a && b && stable!(a, b)) {
            const key = plan.deductions.get(delivery.port(a, true), delivery.port(b, false));
            const fact = key && values!.get(key);
            if (fact === false) impossible = true;
            if (fact && fact.left === a && fact.right === b && typeof fact.mother !== "function")
              only = fact.mother;
          }
          if (impossible) {
            if (!node.edges.length) node.impossible = true;
            // The current witnesses can be permanently refused without
            // erasing this original structural incidence. Another native
            // choice in either cell can invalidate the singleton proof.
            const leftHeads = addIncidence(left, producer), rightHeads = addIncidence(right, producer);
            edge.nextLeft = leftHeads.asLeft; leftHeads.asLeft = edge;
            edge.nextRight = rightHeads.asRight; rightHeads.asRight = edge;
            node.edges.push(edge); stats.edges++; stats.excludedEdges++;
            if (finished || node.bound) invalidateNativeBounds(node, true);
            notifyCarrier(node, partial);
            return;
          }
          if (!node.edges.length || node.impossible) {
            node.impossible = false;
            node.only = only;
          } else if (node.only !== only) node.only = undefined;
        }
        // Either operand can arrive first, including an already admitted
        // complete-domain value next to a newly requested fragment.
        const leftHeads = addIncidence(left, producer), rightHeads = addIncidence(right, producer);
        if (failures && !partial) {
          const a = singleNative(left) ?? left.only, b = singleNative(right) ?? right.only;
          if (a && !b) edge.failedLeft = failures.run(delivery.port(a, true), true, rightHeads.asRight);
          if (b && !a) edge.failedRight = failures.run(delivery.port(b, false), false, leftHeads.asLeft);
        }
        edge.nextLeft = leftHeads.asLeft; leftHeads.asLeft = edge;
        edge.nextRight = rightHeads.asRight; rightHeads.asRight = edge;
      }
      node.edges.push(edge); stats.edges++;
      if (finished || node.bound) invalidateNativeBounds(node, true);
      notifyCarrier(node, partial, partial && prepared && direct ? edge : undefined);
    }
    // Each split stores contiguous runs of equal roles in registration
    // order. Each distinct consumer tests each run once. A run may keep
    // growing after a reader has selected it. Reading its current prefix
    // delivers each partner once even with several common roles.
    interface RoleRun<T> { mask: number; values: T[] }
    interface RoleReader<T> { through: number; selected: T[][] }
    interface Posting<T> { runs: RoleRun<T>[]; readers?: Map<number, RoleReader<T>> }
    const ending: Posting<ConstraintNode>[] = [], starting: Posting<ConstraintNode>[] = [];
    function append<T>(rows: Posting<T>[], at: number, mask: number, node: T) {
      if (!mask) return;
      const row: Posting<T> = rows[at] ??= { runs: [] };
      const runs = row.runs, last = runs[runs.length - 1];
      if (last?.mask === mask) last.values.push(node);
      else {
        stats.roleEntries++;
        runs.push({ mask, values: [node] });
      }
    }
    function runsFor<T>(row: Posting<T>, mask: number): T[][] {
      const readers = row.readers ??= new Map<number, RoleReader<T>>();
      let reader = readers.get(mask);
      if (!reader) readers.set(mask, reader = { through: 0, selected: [] });
      while (reader.through < row.runs.length) {
        stats.roleProbes++;
        const run = row.runs[reader.through++];
        if (run.mask & mask) reader.selected.push(run.values);
      }
      return reader.selected;
    }
    function match(row: Posting<ConstraintNode>, mask: number, node: ConstraintNode, prior: boolean, partial: boolean) {
      for (const run of runsFor(row, mask)) for (const other of run) {
        stats.roleMatches++;
        if (prior) pair(other, node, partial);
        else pair(node, other, partial);
      }
    }
    // Native supports stay in the leaf inventory. At each boundary the
    // grammar sees one structural operand per port, separately for each
    // direction. An internal leaf can be equivalent on just one side.
    const leftLeaves = plan.ports && new WeakSet<object>();
    const rightLeaves = plan.ports && new WeakSet<object>();
    function publishLeaf(sign: HpsgSign, left: boolean): boolean {
      const axis = left ? leftLeaves : rightLeaves;
      if (!axis) return true;
      const port = delivery.port(sign, left);
      if (axis.has(port)) return false;
      axis.add(port);
      return true;
    }
    const registered = new WeakMap<ConstraintNode, { through: number; left: boolean; right: boolean }>();
    // Use a foreign source's declared upper bound until the first actual
    // permitted incidence observes its projection. Once observed, the
    // exact receiving roles can narrow later postings without demanding
    // interfaces on unrelated source spans.
    function postingRoles(node: ConstraintNode) {
      if (!node.producer || node.producer === producer) return operandRoles(node);
      const known = receiverStates.get(node);
      if (known !== undefined && known !== null) return operandRoles(node);
      return transition.constructedRoles?.(node.producer.plan.constraint!.production) ?? operandRoles(node);
    }
    function register(node: ConstraintNode, partial: boolean) {
      // A full source interval has no adjacent positive-width daughter.
      if (node.start === 0 && node.end === limit) return;
      if (!partial && carrierPaths &&
          (!carrierPaths.prefix[node.start] || !carrierPaths.suffix[node.end])) {
        if (!waitingNodes.has(node)) {
          const rows = !carrierPaths.prefix[node.start] ? waitingStarts : waitingEnds;
          const at = rows === waitingStarts ? node.start : node.end;
          let values = rows.get(at);
          if (!values) rows.set(at, values = []);
          values.push(node); waitingNodes.add(node);
        }
        return;
      }
      const choices = nativeSigns(node);
      let state = registered.get(node);
      if (state && (!choices || state.through === choices.length)) return;
      if (!state) registered.set(node, state = { through: 0, left: false, right: false });
      const role = postingRoles(node);
      let left = role.left, right = role.right;
      if (choices && plan.ports) {
        let publishLeft = !state.left && !byStart[node.end];
        let publishRight = !state.right && !byEnd[node.start];
        for (let at = state.through; at < choices.length; at++) {
          const sign = choices[at];
          if (left && byStart[node.end] && publishLeaf(sign, true)) publishLeft = true;
          if (right && byEnd[node.start] && publishLeaf(sign, false)) publishRight = true;
        }
        if (!publishLeft) left = 0;
        if (!publishRight) right = 0;
      } else if (state.through && !(state.through === 1 && choices!.length > 1)) {
        left = right = 0;
      }
      // Only the singleton-to-bag transition can change the original
      // concrete two-leaf exclusion. Already registered multi-choice cells
      // wake their own source incidences without matching old neighbours.
      if (state.through > 1) {
        if (state.left) left = 0;
        if (state.right) right = 0;
      }
      if (choices) state.through = choices.length;
      const priors = ending[node.start], following = starting[node.end];
      if (right && priors) match(priors, right, node, true, partial);
      if (left && following) match(following, left, node, false, partial);
      // A real earlier neighbour may have resolved the initially broad
      // role at this very registration. Publish only that proved subset.
      const resolved = postingRoles(node);
      left &= resolved.left;
      right &= resolved.right;
      // Every possible neighbour inherits this boundary from a
      // classified leaf. Compaction leaves its bucket allocated even
      // if every such leaf is waiting for a fragment request.
      if (left && !state.left) { append(ending, node.end, left, node); state.left = true; }
      if (right && !state.right) { append(starting, node.start, right, node); state.right = true; }
    }
    // Register each side after visiting earlier compatible neighbours.
    // A newly constructed mother follows every existing operand.
    let seededLeaves = 0;
    function seedGraph() {
      prefix = carrierPaths!.prefix;
      suffix = carrierPaths!.suffix;
      const initial = widths ? leaves : nodes;
      for (const node of initial) {
        register(node, false);
      }
      if (widths) for (let width = 2; width < widths.length; width++) {
        for (const node of widths[width] ?? []) register(node, false);
      }
      seededLeaves = leaves.length;
    }
    graphSeeds.push(graphSeed = {
      production: transition.production, owner: producer, byStart, byEnd,
      roles: operandRoles,
      constructedRoles: transition.constructedRoles, seed: seedGraph,
      grant: releaseDeferred, reach: wakeComplete,
      advance() {
        for (; seededLeaves < leaves.length; seededLeaves++) {
          const node = leaves[seededLeaves];
          if (node.roles!.left || node.roles!.right) register(node, false);
        }
      },
      boundary(native) {
        for (const node of native) if (node.producer === producer) register(node, true);
      }
    });
    graphFeeds.push((node, partial) => {
      const prior = receiverPartial;
      receiverPartial = partial;
      try {
        // Publish each new original edge into its existing projected-I
        // group before an inherited query observes that source incidence.
        if (receiverViews.has(node) && node.producer === producer && !isNativeNode(node))
          receiverRows(node, partial);
        receivingQuery?.sourceEdge(node);
      } finally { receiverPartial = prior; }
      if (changedReceiverInterfaces.has(node)) {
        changedReceiverInterfaces.delete(node);
        for (const state of receiverDependents.get(node) ?? [])
          pair(state.left, state.right, state.partial);
      }
      if (!isNativeNode(node) || node.producer === producer) register(node, partial);
    });
    // All producer/receiver incidences close before any rank or demand
    // traversal. New edges on an existing cell remain visible through the
    // original pointer, so descendants never require history expansion.
    let incomingNative: { sign: HpsgSign; term?: StructuralTerm; source?: NativeLocation }[] | undefined;
    if (originalEnvelope && bindReceiptObservation() === false) receiptChanged();
    return {
      output, publishOutput,
      retireNative(sign: HpsgSign): void {
        const source = nativeLocations.get(sign);
        if (!source) return;
        const value = source.node.nativeValues?.[source.index];
        if (value?.live) retireOperand(value);
        invalidateNativeBounds(source.node);
      },
      canReopen(input: HpsgSign[], nextRelations?: ForestDaughterRelations<TContext>,
        publications?: readonly NativePublication[]) {
        if ((nextRelations?.get(rule) ?? plan) !== plan ||
            Boolean(production.nativeConstraintEdges?.(context)) !== direct) return false;
        const ranking = production.ranking, changes = publications ?? nativePublications;
        const updatedShared = sharedSources && changes.length && ranking?.sharedSources
          ? ranking.sharedSources(input, features) : sharedSources;
        const sharedChanged = !!sharedSources && !!changes.length &&
          (!updatedShared || updatedShared.length !== sharedSources.length ||
            updatedShared.some((range, index) => range.start !== sharedSources[index].start ||
              range.end !== sharedSources[index].end));
        if (ranking && (input !== rankInventory || sharedChanged))
          throw new TypeError("Missing original native rank-delta proof for " + rule.id);
        if (envelope && filteredRank && !nativeRankSource && changes.length)
          throw new TypeError("Missing original filtered native rank-delta certificate for " + rule.id);
        finished?.advanceSourceBounds(changes);
        if (!ranking) return true;
        if (nativeRankSource) {
          for (const change of changes) {
            const previous = change.previous && (!envelope || !excludedRankHeads?.has(change.previous)) ? change.previous : undefined;
            const next = change.next && (!envelope || !excludedRankHeads?.has(change.next)) ? change.next : undefined;
            if (previous || next) nativeRankSource.publish(previous, next);
          }
          const previous = features;
          features = nativeRankSource.bound;
          if (previous === undefined && features !== undefined) stats.rankEligible++;
          rankThrough = input.length;
          return true;
        }
        // A gate retains the inventory, but the original proof must still
        // observe any scalar premise on which its rank conclusion depends.
        if (publications && publications.length === 0) {
          if (!unchangedRank || !unchangedRank(rankThrough))
            throw new TypeError("Changed native rank premise requires its original provider delta for " + rule.id);
          return true;
        }
        if (!unchangedRank)
          throw new TypeError("Missing original native rank-delta proof for " + rule.id);
        for (const change of changes) {
          if (!change.previous) continue;
          if (change.index === undefined)
            throw new TypeError("Missing original native rank publication index for " + rule.id);
          // Replacements inside the unread suffix belong to the suffix proof.
          if (change.index >= rankThrough) continue;
          // An unavailable bound is itself an original rank observation.
          // The provider can certify that the replacement preserves it.
          if (!change.next ||
              ranking.sameMemberRankInput?.(change.previous, change.next, context, features) !== true)
            throw new TypeError("Missing original native rank replacement proof for " + rule.id);
        }
        if (!unchangedRank(rankThrough))
          throw new TypeError("Changed original native rank bound requires its provider delta for " + rule.id);
        rankThrough = input.length;
        return true;
      },
      prepareNative(changes: ReadonlySet<HpsgSign>): void {
        incomingNative = undefined;
        let identity = nativeIdentity;
        for (const sign of changes) {
          if (!allowedNative(sign)) continue;
          const source = nativeLocations.get(sign);
          if (source) {
            (incomingNative ??= []).push({ sign, source });
            continue;
          }
          if (nativeLocations.has(sign)) continue;
          const active = transition.classify(sign, identity, nativeRankSource ? inputFeatures : features, sharedSources);
          if (!active) { nativeLocations.set(sign, null); continue; }
          const mask = rolesFor?.(active);
          if (!mask) throw new TypeError("Missing native-source-delta daughter roles for " + rule.id);
          const { start, end } = sign.span;
          if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= end || end > limit)
            throw new TypeError("Native factor leaf must occupy a positive source interval");
          (incomingNative ??= []).push({ sign, term: { active, roles: mask, identity: identity++ } });
        }
      },
      advanceNative(): void {
        for (const { sign, term, source } of incomingNative ?? []) {
          if (!allowedNative(sign)) continue;
          if (source) {
            const { node, index } = source;
            const previous = node.nativeValues?.[index];
            if (previous?.live) continue;
            // This actual source admission opens a new ordered frontier.
            // Retain every pending event and its original agenda rank.
            lastEvent = undefined;
            // The dead epoch belongs to old Work. A later demand obtains a
            // fresh operand at this same original source index.
            if (node.nativeValues) delete node.nativeValues[index];
            invalidateNativeBounds(node);
            notifyCarrier(node, false, undefined, index, index + 1);
            continue;
          }
          // A new original source can precede pending or accepted Work.
          // Its birth opens the frontier without resetting that Work.
          lastEvent = undefined;
          inventory?.set(sign, term!);
          nativeIdentity++;
          const { start, end } = sign.span, key = nativeKey(term!.active);
          let node = getCell(start, end, key);
          if (node) {
            const choices = node.nativeChoices as HpsgSign[], from = choices.length;
            nativeLocations.set(sign, { node, index: from });
            choices.push(sign);
            if (node.bound) includeNativeBound(node.bound, sign);
            invalidateNativeBounds(node, true);
            notifyCarrier(node, false, undefined, from, from + 1);
          } else {
            node = { id: nodes.length, start, end, active: term!.active, term, producer,
              roles: term!.roles, nativeChoices: [sign], edges: [] };
            setCell(start, end, key, node);
            nativeLocations.set(sign, { node, index: 0 });
            index(node); leaves.push(node);
            stats.appendedNativeNodes++;
            notifyCarrier(node, false, undefined, 0, 1);
          }
          stats.appendedNativeChoices++;
          nativeOrderAdded?.(sign);
        }
        incomingNative = undefined;
      },
      enrollRoots() { finished?.enrollRoots(); },
      closeScopeQueries() { closeReceiptObservation(); finished?.closeScopeQueries(); },
      bindRankEnvelope(nextEnvelope: ForestRankEnvelope<TContext> | undefined): void {
        if (!originalEnvelope) return;
        const present = bindReceiptObservation();
        if (present === false && envelope) receiptChanged();
        if (present && nextEnvelope?.rule === rule) {
          envelope = nextEnvelope;
          scope = nextEnvelope.scope;
        }
      },
      wakeScope,
      prepare() { finish().prepare(); },
      start() { finish().start(); },
      complete(...args: Parameters<ReturnType<typeof finishFamily>["complete"]>): RootSelection | undefined {
        return finish().complete(...args);
      },
      fragments() { return finish().fragments(); }
    };

    // These are observations of the original scope queries, not another
    // producing Work lifetime. A changed source invalidates only the query's
    // own conclusion; existing cells, incidences and accepted Work remain.
    function observeScopeQuery(owner: object, invalidated: () => void = () => {}) {
      let binding = currentPair;
      let observation: ConstraintWorkObservation | undefined;
      const acceptance: HpsgMotherAcceptance = () => true;
      function close(): void {
        observation?.close();
        observation = undefined;
        invalidated();
      }
      return {
        read<T>(compute: (observe?: HpsgMotherAcceptance["observeLive"]) => T): T | undefined {
          if (!scope) return compute();
          if (binding !== currentPair) { close(); binding = currentPair; }
          if (currentPair && !observation) {
            observation = currentPair.observeScope?.(rule, owner, invalidated);
            if (!observation) throw new TypeError("Missing original native scope-query observation for " + rule.id);
          }
          // Re-evaluation replaces this query's previous conclusion only.
          invalidated();
          if (!observation) return readReceipt() ? compute() : undefined;
          const result = observation.run(() => readReceipt(acceptance.observeLive)
            ? compute(acceptance.observeLive) : undefined, acceptance);
          if (observation.current()) return result;
          // A publication during the query cannot certify its old witness.
          invalidated();
        },
        current: () => !observation || observation.current(),
        close
      };
    }

    function finishFamily() {
    realizeSource = derive;
    continueSource = continueMother;
    deferSource = resume => { deferredMother = resume; };
    const originalFeatureBound = (node: ConstraintNode) => production.ranking!.featureBound?.(node.active) ??
      (inputFeatures === undefined ? Infinity : production.ranking!.memberCount(node.active) * inputFeatures);
    const nodeOwnedSourceBound = production.ranking?.ownedSourceBound;
    let retainedSource: HpsgSourceBoundProof | undefined;
    let familyOwnedSourceBound = production.ranking?.familyOwnedSourceBound?.(
      context, native, inputFeatures, proof => { retainedSource = proof; });
    const sourceBoundRoots = new Set<ConstraintNode>();
    const receiptOwnedRoots = new Set<ConstraintNode>();
    const receiptFeatureRoots = new Set<ConstraintNode>();
    function boundedOwnedSource(active: HpsgActiveConstraint, family: number | undefined,
      receipt: number | undefined): number | undefined {
      let bound = nodeOwnedSourceBound?.(active);
      if (family !== undefined) bound = bound === undefined ? family : Math.min(bound, family);
      if (receipt !== undefined) bound = bound === undefined ? receipt : Math.min(bound, receipt);
      return bound;
    }
    function ownedSourceBound(active: HpsgActiveConstraint): number | undefined {
      return boundedOwnedSource(active, familyOwnedSourceBound, envelope?.ownedSource);
    }
    function rootOwnedSourceBound(root: ConstraintNode): number | undefined {
      const bound = nodeOwnedSourceBound?.(root.active), receipt = envelope?.ownedSource;
      if (familyOwnedSourceBound !== undefined && (bound === undefined || familyOwnedSourceBound < bound) &&
          (receipt === undefined || familyOwnedSourceBound <= receipt)) sourceBoundRoots.add(root);
      else sourceBoundRoots.delete(root);
      if (receipt !== undefined && (bound === undefined || receipt < bound) &&
          (familyOwnedSourceBound === undefined || receipt <= familyOwnedSourceBound)) receiptOwnedRoots.add(root);
      else receiptOwnedRoots.delete(root);
      return ownedSourceBound(root.active);
    }
    function rootFeatureBound(root: ConstraintNode): number {
      const bound = originalFeatureBound(root), receipt = envelope?.features;
      if (receipt !== undefined && receipt < bound) receiptFeatureRoots.add(root);
      else receiptFeatureRoots.delete(root);
      return receipt === undefined ? bound : Math.min(bound, receipt);
    }
    function advanceSourceBounds(changes: readonly NativePublication[]): void {
      if (!retainedSource) {
        if (changes.length && production.ranking?.familyOwnedSourceBound)
          throw new TypeError("Missing original native source-bound publication for " + rule.id);
        return;
      }
      for (const change of changes) if (change.next) retainedSource.publish(change.next);
      const next = retainedSource.bound, previous = familyOwnedSourceBound;
      if (next === previous) return;
      familyOwnedSourceBound = next;
      extendClosed = undefined;
      for (const root of sourceBoundRoots) {
        const before = boundedOwnedSource(root.active, previous, envelope?.ownedSource);
        if (rootOwnedSourceBound(root) !== before) root.rootRankChanged?.();
      }
    }
    function releaseRankEnvelopeCaps(previous: ForestRankEnvelope<TContext>): void {
      extendClosed = undefined;
      // The original receipt source has released, and its typed mode proof
      // still holds. Rebind only roots that actually read one of its caps.
      for (const root of receiptFeatureRoots) {
        const oldFeature = Math.min(originalFeatureBound(root), previous.features);
        const oldOwned = boundedOwnedSource(root.active, familyOwnedSourceBound, previous.ownedSource);
        const feat = rootFeatureBound(root), own = rootOwnedSourceBound(root);
        maximumFeatures = Math.max(maximumFeatures, feat);
        if (feat !== oldFeature || own !== oldOwned) root.rootRankChanged?.();
      }
      for (const root of receiptOwnedRoots) {
        const before = boundedOwnedSource(root.active, familyOwnedSourceBound, previous.ownedSource);
        if (rootOwnedSourceBound(root) !== before) root.rootRankChanged?.();
      }
      sourceTiers = maximumFeatures === Infinity && countFreeRoots === closedRoots.length;
      if (features !== undefined) stats.maximumFeatures = Math.max(stats.maximumFeatures, maximumFeatures);
    }
    const isPending = production.ranking?.isPending;
    const roots: ConstraintNode[] = [];
    const closedRoots: ConstraintNode[] = [];
    let arrivingRoots: ConstraintNode[] = [];
    const changedRootRanks = new Map<ConstraintNode, { requested: boolean; projected?: ProjectedRoot }>();
    rootCreated = node => {
      if (node.producer === producer && !isNativeNode(node) && node.start === 0 && node.end === limit && limit > 0)
        arrivingRoots.push(node);
    };
    let maximumFeatures = 0, countFreeRoots = 0;
    for (const node of nodes) if (!isNativeNode(node) && node.start === 0 && node.end === limit) {
      roots.push(node);
      if (isPending?.(node.active)) continue;
      closedRoots.push(node);
      if (node.active.countFreeKey !== undefined) countFreeRoots++;
      if (features !== undefined || nativeRankSource) {
        const fb = rootFeatureBound(node);
        if (fb > maximumFeatures) maximumFeatures = fb;
      }
    }
    if (features !== undefined) { stats.rankEligible++; stats.maximumFeatures = Math.max(stats.maximumFeatures, maximumFeatures); }
    // A continuation filter cannot help when the abstract family has no
    // closed complete goal. Keep the original partial path directly.
    let canContinue = closedRoots.length
      ? production.prepareContinuation?.(context, native, nativeRankSource ? inputFeatures : features) : undefined;
    // During interval release a closed query can acquire new leaves.
    // Continue its actual role postings while the connected paths and the
    // complete support graph stay fixed. The first new viable edge needs
    // ordinary packing and rank competition, even when it shares a cell.
    // The same proof preserves an empty set of complete roots until
    // a new span connects or a compatible edge enters the family.
    const tested: HpsgSynsem[] = [];
    const liveAdmits = production.liveAdmits;
    const unchangedPair = currentPair?.unchanged?.(rule);
    let unchangedAdmission: (() => boolean) | undefined;
    let guarded = false;
    let observations: { left: HpsgSign; right: HpsgSign; eligible: boolean }[] | undefined;
    let immutable = true;
    const coverScopeQuery = observeScopeQuery(witnessedCover);
    const nativeScopeQuery = { failed: undefined as Set<ConstraintNode> | undefined };
    const nativeScopeReads = observeScopeQuery(tryFirstNative, () => { nativeScopeQuery.failed = undefined; });
    // Only a source-owned current-pair proof can retain this closure.
    // Opaque predicates still use the same forest with fresh live checks.
    if ((!currentPair || unchangedPair) && inventory && roles && prefix && suffix && !envelope &&
        stagedRules.size === 1) {
      // A hidden leaf contributed no node. The member rank proof still
      // saw it. A suffix-only check needs the old contribution unchanged.
      // Without a suffix proof extendClosed re-evaluates the full rank.
      if (deferredLeaves?.replaceBlocked) {
        const source = deferredLeaves, move = source.replaceBlocked!;
        replaceBlocked = (prior, next) => source.has(prior) &&
          (!unchangedRank || production.ranking!.sameMemberRankInput?.(prior, next, context, features) === true) &&
          (!retainedSource || retainedSource.sameInput(prior, next)) &&
          move(prior, next);
      }
      through = native.length;
      const closedExtension = extendClosed = (nativeOnly = false) => {
        // An actual source event retires this exact selected closure even
        // when its mutation has already reached an active source reader.
        if (extendClosed !== closedExtension) return false;
        if (unchangedPair && !unchangedPair()) return false;
        // A new complete native sign joins the chart's ordered fold. That
        // fold can advance independently only if no staged root can enter
        // between its readings. Edges created below invalidate this proof.
        if (nativeOnly && roots.length) return false;
        if ((nativeRankSource ? nativeRankSource.bound !== features
            : !unchangedRank || !unchangedRank(through)) || sharedSources ||
            production.ranking!.familyOwnedSourceBound && !retainedSource ||
            retainedSource && retainedSource.bound !== familyOwnedSourceBound)
          return false;
        // A changed source invalidates this selected result. Reopen advances
        // the same carrier from its original publication events before ranking.
        if (pendingNative.size) return false;
        // A continuation can observe even a disconnected intervening
        // clock. Revalidate each dependency actually used by this reader.
        if (observations && !unchangedAdmission?.()) {
          for (const { left, right, eligible } of observations) {
            if (liveAdmits!(context, left, right) !== eligible) return false;
          }
          unchangedAdmission = production.unchangedAdmission?.(context);
        }
        if (tested.length) {
          const accepts = production.prepareContinuation?.(context, native, nativeRankSource ? inputFeatures : features);
          if (accepts && !tested.every(accepts)) return false;
        }
        return true;
      };
    }
    // Score and evidence remain bounds over the complete original support.
    function bound(node: ConstraintNode): { score: number; evidence: number; minimumEvidence: number; integral: boolean } {
      if (node.bound) {
        return node.bound;
      }
      const choices = nativeSigns(node);
      if (choices) {
        const original = { score: -Infinity, evidence: Infinity, minimumEvidence: Infinity, integral: true };
        for (const sign of choices) includeNativeBound(original, sign);
        return node.bound = original;
      }
      let score = -Infinity, evidence = Infinity, minimumEvidence = Infinity, integral = true;
      for (const edge of node.edges) {
        const a = bound(edge.left), b = bound(edge.right);
        const ranking = node.producer?.ranking;
        if (!ranking) {
          return node.bound = { score: Infinity, evidence: 0, minimumEvidence: 0, integral: false };
        }
        const sum = a.score + b.score, increment = ranking.scoreIncrement;
        const candidate = sum + increment;
        if (!a.integral || !b.integral || !Number.isSafeInteger(sum) ||
            !Number.isSafeInteger(increment) || !Number.isSafeInteger(candidate)) integral = false;
        const proofs = a.evidence + b.evidence + ranking.evidenceIncrement;
        // A lower child score can round into the parent's top score. Keep
        // evidence from every closed alternative when exact addition is not proved.
        minimumEvidence = Math.min(minimumEvidence,
          a.minimumEvidence + b.minimumEvidence + ranking.evidenceIncrement);
        if (candidate > score || candidate === score && proofs < evidence) { score = candidate; evidence = proofs; }
      }
      if (!integral) evidence = minimumEvidence;
      return node.bound = { score, evidence, minimumEvidence, integral };
    }
    // Demand the highest-bound complete root tier first. Each requested root
    // retains its complete original support and first-priority history.
    interface RootTier {
      own: number; feat: number; score: number; evidence: number;
      roots: Set<ConstraintNode>; pending: Set<ConstraintNode>; ordinal: number;
    }
    let tierOrdinal = 0, tierCount = 0;
    let activeTier: RootTier | undefined, leadingTier: RootTier | undefined;
    const rankBefore = (a: Pick<RootTier, "own" | "feat" | "score" | "evidence">,
      b: Pick<RootTier, "own" | "feat" | "score" | "evidence">) =>
      a.own !== b.own ? a.own > b.own : a.feat !== b.feat ? a.feat > b.feat :
      a.score !== b.score ? a.score > b.score : a.evidence < b.evidence;
    // This is the original pending rank order. A requested tier transfers
    // to existing Work; each later root enters this same order directly.
    const tiers = new ObligationAgenda<RootTier, RootTier>((a, b) =>
      rankBefore(a, b) || !rankBefore(b, a) && a.ordinal < b.ordinal);
    function takeTier(tier: RootTier): void {
      if (!tier.pending.size) return;
      tiers.delete(tier); tierCount--;
      if (!activeTier || rankBefore(activeTier, tier)) activeTier = tier;
      tier.pending.clear();
    }
    function watchRootTier(tier: RootTier, root: ConstraintNode): void {
      root.rootRankChanged = () => {
        if (changedRootRanks.has(root)) return;
        const pending = tier.pending.delete(root);
        tier.roots.delete(root);
        if (pending && !tier.pending.size) { tiers.delete(tier); tierCount--; }
        // A requested root retains its source notification for later raw
        // ownership, without reopening any already-owned Work.
        changedRootRanks.set(root, { requested: !pending });
      };
    }
    // No finite feature count can dominate the unbounded feature tier by
    // score or evidence. Demand that source tier in the original agenda
    // order, so a later, higher-scoring alias cannot preempt its first slot.
    let sourceTiers = maximumFeatures === Infinity && countFreeRoots === closedRoots.length;
    interface ProjectedRoot { root: ConstraintNode; own: number; feat: number; requested?: boolean }
    let deferredRanks: Set<ProjectedRoot> | undefined;
    function watchProjectedRoot(item: ProjectedRoot): void {
      item.root.rootRankChanged = () => {
        item.own = rootOwnedSourceBound(item.root) ?? Infinity;
        item.feat = rootFeatureBound(item.root);
        // Move only this original pending rank row into the existing update
        // queue. Later publications can still update this same row in place.
        if (!deferredRanks?.delete(item)) return;
        if (!deferredRanks.size) deferredRanks = undefined;
        changedRootRanks.set(item.root, { requested: !!item.requested, projected: item });
      };
    }
    function appendTiers(scored: (ProjectedRoot & { score: number; evidence: number })[],
      alreadyRequested = false): RootTier | undefined {
      scored.sort((a, b) =>
        (b.own === a.own ? 0 : b.own > a.own ? 1 : -1) ||
        (b.feat === a.feat ? 0 : b.feat > a.feat ? 1 : -1) ||
        (b.score - a.score) ||
        (a.evidence - b.evidence));
      let previous: RootTier | undefined;
      for (const item of scored) {
        const rank = { own: item.own, feat: item.feat, score: item.score, evidence: item.evidence };
        let tier = previous && sameTierRank(previous, rank) ? previous
          : leadingTier && sameTierRank(leadingTier, rank) ? leadingTier : undefined;
        if (!tier) tier = { ...rank, roots: new Set(), pending: new Set(), ordinal: tierOrdinal++ };
        const queued = tier.pending.size > 0;
        if (rankBefore(rank, tier)) { tier.score = rank.score; tier.evidence = rank.evidence; }
        tier.roots.add(item.root);
        if (!alreadyRequested && !item.requested) tier.pending.add(item.root);
        watchRootTier(tier, item.root);
        if (tier.pending.size) {
          tiers.set(tier, tier);
          if (!queued) tierCount++;
        }
        if (!leadingTier || !leadingTier.roots.size || rankBefore(tier, leadingTier)) leadingTier = tier;
        previous = tier;
      }
      return previous;
    }
    function sameTierRank(a: Pick<RootTier, "own" | "feat" | "score" | "evidence">,
      b: Pick<RootTier, "own" | "feat" | "score" | "evidence">): boolean {
      return a.own === b.own && a.feat === b.feat &&
        (sourceTiers || a.score === b.score && a.evidence === b.evidence);
    }
    function scoreRoot(item: ProjectedRoot) {
      const b = bound(item.root);
      return { root: item.root, own: item.own, feat: item.feat, requested: item.requested,
        score: b.score, evidence: b.evidence };
    }
    if ((features !== undefined || nativeRankSource) && closedRoots.length) {
      if (!projectRootRanks || closedRoots.length === 1) {
        appendTiers(closedRoots.map(root => {
          const b = bound(root);
          const own = rootOwnedSourceBound(root);
          return { root, own: own ?? Infinity, feat: rootFeatureBound(root), score: b.score, evidence: b.evidence };
        }));
      } else {
        // Source and feature bounds strictly precede score. Compute only the
        // leading block's score proofs; retain every other root for release.
        let maxOwned = -Infinity, maxFeatures = -Infinity;
        const projected = closedRoots.map(root => {
          const own = rootOwnedSourceBound(root) ?? Infinity, feat = rootFeatureBound(root);
          if (own > maxOwned || (own === maxOwned && feat > maxFeatures)) {
            maxOwned = own; maxFeatures = feat;
          }
          return { root, own, feat };
        });
        const leading = [];
        for (const item of projected) {
          if (item.own === maxOwned && item.feat === maxFeatures) leading.push(scoreRoot(item));
          else {
            (deferredRanks ??= new Set()).add(item);
            watchProjectedRoot(item);
          }
        }
        appendTiers(leading);
      }
    }
    let preferred: Set<ConstraintNode> | undefined;
    let completeRequested = false, fragmentRootsRequested = false;
    function requestCompleteRoots(raw = false): void {
      if (raw ? fragmentRootsRequested : completeRequested) return;
      if (raw) fragmentRootsRequested = true;
      else completeRequested = true;
      const tier = features !== undefined ? raw ? leadingTier : tiers.first() : undefined;
      const rootsToRequest = tier ? raw ? tier.roots : tier.pending : closedRoots;
      const additional: ConstraintRequest[] = [];
      preferred = new Set<ConstraintNode>();
      if (raw) collectTierNodes(Array.from(rootsToRequest, node => ({ node })), preferred, additional);
      else collectOutputNodes(rootsToRequest, false, preferred, additional);
      if (preferred.size === nodes.length && !deferredRanks && tierCount === 1 && closedRoots.length === roots.length) {
        preferred = undefined;
      } else stats.goalNodes += preferred.size;
      if (tier) {
        takeTier(tier);
        if (!raw) for (let next = tiers.first(); next && sameTierRank(tier, next); next = tiers.first()) {
          collectOutputNodes(next.pending, false, preferred ?? requested, additional);
          takeTier(next);
        }
      } else if (nativeRankSource && features === undefined) {
        // An unranked request has taken every original root. Keep their
        // rank rows, but never request that Work again when eligibility grows.
        for (let next = tiers.first(); next; next = tiers.first()) takeTier(next);
        if (deferredRanks) for (const item of deferredRanks) item.requested = true;
      }
      if (prepared) {
        lastEvent = undefined;
        requestNodes(additional);
      } else for (const request of additional) initialRequests.push(request);
    }
    let earliestNative: AgendaOrder | undefined;
    if (features !== undefined || nativeRankSource) for (const node of leaves) {
      for (const sign of nativeSigns(node)!) {
        const order = orders.get(sign)!.first;
        if (!earliestNative || compareAgendaOrder(order, earliestNative) < 0) earliestNative = order;
      }
    }
    nativeOrderAdded = sign => {
      if (features === undefined && !nativeRankSource) return;
      const order = orders.get(sign)!.first;
      if (!earliestNative || compareAgendaOrder(order, earliestNative) < 0) earliestNative = order;
    };
    function openArrivingTier(tier: RootTier, additional: ConstraintRequest[]): void {
      if (!completeRequested || activeTier &&
          !rankBefore(tier, activeTier) && !sameTierRank(tier, activeTier)) return;
      // New support within the already opened rank frontier joins its
      // original Work queue before any old/new equal-rank event is taken.
      collectOutputNodes(tier.pending, false, preferred ?? requested, additional);
      takeTier(tier);
    }
    function enrollRoots(): void {
      if (nativeRankSource && features !== undefined)
        stats.maximumFeatures = Math.max(stats.maximumFeatures, maximumFeatures);
      if (!arrivingRoots.length && !changedRootRanks.size) return;
      const arrivals = arrivingRoots;
      arrivingRoots = [];
      const additional: ConstraintRequest[] = [];
      for (const node of arrivals) {
        roots.push(node);
        if (isPending?.(node.active)) continue;
        const first = !closedRoots.length;
        closedRoots.push(node);
        if (node.active.countFreeKey !== undefined) countFreeRoots++;
        if (features !== undefined || nativeRankSource) {
          const feat = rootFeatureBound(node);
          maximumFeatures = Math.max(maximumFeatures, feat);
          sourceTiers = maximumFeatures === Infinity && countFreeRoots === closedRoots.length;
          stats.maximumFeatures = Math.max(stats.maximumFeatures, maximumFeatures);
          const tier = appendTiers([scoreRoot({ root: node, own: rootOwnedSourceBound(node) ?? Infinity, feat })],
            features === undefined && (completeRequested || fragmentRootsRequested))!;
          if (features !== undefined) openArrivingTier(tier, additional);
        }
        if (features === undefined && completeRequested)
          collectOutputNodes([node], false, preferred ?? requested, additional);
        if (first) canContinue = production.prepareContinuation?.(context, native, nativeRankSource ? inputFeatures : features);
        if (fragmentRootsRequested && (features === undefined || leadingTier?.roots.has(node)))
          collectTierNodes([{ node }], preferred ?? requested, additional);
      }
      for (const [node, change] of changedRootRanks) {
        changedRootRanks.delete(node);
        const item = change.projected ?? {
          root: node, own: rootOwnedSourceBound(node) ?? Infinity, feat: rootFeatureBound(node)
        };
        maximumFeatures = Math.max(maximumFeatures, item.feat);
        sourceTiers = maximumFeatures === Infinity && countFreeRoots === closedRoots.length;
        if (features !== undefined) stats.maximumFeatures = Math.max(stats.maximumFeatures, maximumFeatures);
        const tier = appendTiers([scoreRoot(item)], change.requested)!;
        if (!change.requested && features !== undefined) openArrivingTier(tier, additional);
        if (fragmentRootsRequested && leadingTier?.roots.has(node))
          collectTierNodes([{ node }], preferred ?? requested, additional);
      }
      if (additional.length) {
        if (prepared) { lastEvent = undefined; requestNodes(additional); }
        else for (const request of additional) initialRequests.push(request);
      }
    }
    // A complete reader never needs leaves in a separate component.
    // Delay classifying components until a disconnected leaf is present.
    const detached = carrierComponents ?? (carrierComponents = fragmentComponents(carrierLeaves, limit, key => { stats[key]++; }));
    // A direct rank witness and the live agenda ask the same production.
    // Verify admission before use. The direct reader accepts all mothers,
    // so only a ranked competition can leave an unmaterialized proposal.
    let deferredMother: ((consumer: HpsgMotherAcceptance) => HpsgSign | undefined) | undefined;
    function continueMother(sign: HpsgSign, left: HpsgSign, right: HpsgSign): boolean {
      if (extendClosed && production.prepareContinuation) tested.push(sign.synsem);
      if (!canContinue || canContinue(sign.synsem)) return true;
      extendClosed = undefined;
      if (!values && stable?.(left, right)) {
        values = new WeakMap();
        values.set(delivery.deduction(left, right), { left, right, mother: sign });
      }
      return false;
    }
    function derive(leftSource: HpsgSign, rightSource: HpsgSign, accept: HpsgMotherAcceptance,
      pendingAccept?: { called: boolean }, order?: AgendaOrder): HpsgSign | undefined;
    function derive(leftSource: HpsgSign | Operand, rightSource: HpsgSign | Operand, accept: HpsgMotherAcceptance,
      pendingAccept?: { called: boolean }, order?: AgendaOrder): HpsgSign | NativeUnificationSource | undefined;
    function derive(leftSource: HpsgSign | Operand, rightSource: HpsgSign | Operand, accept: HpsgMotherAcceptance,
      pendingAccept?: { called: boolean }, order?: AgendaOrder): HpsgSign | NativeUnificationSource | undefined {
      const operation = binding?.nativePayload;
      if (operation && "node" in leftSource && "node" in rightSource) {
        // This registered operation has no retained dense deduction or
        // SYNSEM continuation observer. A changed declaration must bind its
        // actual source observation before it can execute on this value.
        if (stable || liveAdmits || production.prepareContinuation || production.needsNativeLeft)
          throw new TypeError("Native payload operation has an unbound lifecycle observer");
        const left = leftSource.payloadOwner === operation ? leftSource.payload : operation.native(operandSign(leftSource));
        const right = rightSource.payloadOwner === operation ? rightSource.payload : operation.native(operandSign(rightSource));
        if (!left || !right) throw new TypeError("Original Work source lacks its producing payload certificate");
        if (currentPair) {
          if (!currentPair.native) throw new TypeError("Missing current native daughter admission");
          if (!currentPair.native(rule, left, right, accept)) { immutable = false; return; }
        }
        extendClosed = undefined;
        immutable = false;
        if (!delivery.admits(leftSource, rightSource)) return;
        const active = transition.compose(left.producing, right.producing,
          left.span.start, left.span.end, right.span.end);
        if (!active) throw new TypeError("Original Work lost its actual native producing equation");
        stats.constructivePairs++;
        const result = operation.compose(active, left, right, left.span.start, left.span.end, right.span.end, accept);
        if (result) stats.payloads++;
        return result;
      }
      const left = "node" in leftSource ? operandSign(leftSource) : leftSource;
      const right = "node" in rightSource ? operandSign(rightSource) : rightSource;
      if (currentPair && !currentPair(rule, left, right, accept)) {
        immutable = false;
        return;
      }
      // Live admission belongs to this exact Work evaluation. A retained
      // semantic deduction does not certify a later admission.
      if (liveAdmits) {
        if (!guarded) {
          guarded = true;
          unchangedAdmission = production.unchangedAdmission?.(context);
        }
        const eligible = liveAdmits(context, left, right);
        if (extendClosed) (observations ??= []).push({ left, right, eligible });
        if (!eligible) { immutable = false; return; }
      }
      const table = values && stable?.(left, right) ? values : undefined;
      if (!table) { extendClosed = undefined; immutable = false; }
      const key = delivery.deduction(left, right);
      const proof = table?.get(key);
      if (proof === false) return;
      // Success carries the provenance of a concrete proof. If that proof
      // has withdrawn, realize the surviving witness on its own graph.
      if (proof && proof.left === left && proof.right === right) {
        const prior = proof.mother;
        // Compare before continuation filtering, just as in the production.
        if (typeof prior === "function") {
          const result = prior(accept);
          if (result) proof.mother = result;
          return result;
        }
        if (!accept(prior.type, prior.span.start, prior.span.end, prior.synsem,
            prior.consumedTokenIndices.length, prior.score, evidenceLength(prior), undefined, prior, prior)) return;
        return prior;
      }
      stats.constructivePairs++;
      const sign = delivery.combine(left, right, accept, liveAdmits);
      // Only an immutable grammar failure is permanent. A packed proposal
      // can compete again without rebuilding the utterance or its source graph.
      const deduction = sign ?? (pendingAccept?.called ? deferredMother : false);
      deferredMother = undefined;
      if (table && deduction !== undefined) {
        if (deduction === false && retained)
          (retained.failures ??= new FailedPairs()).record(delivery.port(left, true), delivery.port(right, false));
        table.set(key, deduction === false ? false : { left, right, mother: deduction });
      }
      return sign;
    }
    function execute(initialWanted?: Set<ConstraintNode>) {
      const wanted = direct ? requested : initialWanted;
      const executionLeaves = leaves;
      const executionNodes = nodes;
      const deferred = new NativeDemandLedger<ConstraintNode | ConstraintEdge | IncidenceRequest, Work, Operand>();
      const deferredEdges = new Map<ConstraintNode, Set<ConstraintEdge | IncidenceRequest>>();
      function deferAt(node: ConstraintNode, edge?: ConstraintEdge,
        incidence?: IncidenceRequest): ConstraintNode | ConstraintEdge | IncidenceRequest {
        if (!edge) return node;
        let edges = deferredEdges.get(node);
        if (!edges) deferredEdges.set(node, edges = new Set());
        const key = incidence ?? edge;
        edges.add(key);
        return key;
      }
      let postings: NativePostingOrder<Operand> | undefined;
      const actualStarts: Posting<Operand>[] = [], actualEnds: Posting<Operand>[] = [];
      const needsNativeLeft = features !== undefined ? production.needsNativeLeft : undefined;
      // Only a constructed operand with this slot needs a separate leaf
      // posting. A later leaf can also supply an already open slot.
      const nativeEnds: Posting<Operand>[] = [], needsLeaf: Posting<Operand>[] = [];
      const deferredLeaves = new Set<ConstraintNode>();
      // Native SYNSEM is immutable. Its field hashes can follow the
      // deductions, but live competitors belong to this agenda alone.
      const hashes = retained ? (retained.hashes ??= meaningHashes) : meaningHashes;
      type PhraseCell = LiveValue[] | Map<number, LiveValue[]>;
      const phraseMeaningCells: (PhraseCell | undefined)[] | undefined =
        limit <= 256 ? new Array<PhraseCell | undefined>(spanStride * spanStride) : undefined;
      const phraseMeaningMap = phraseMeaningCells ? undefined : new Map<number, PhraseCell>();
      const otherMeanings = new Map<string, Map<number, LiveValue[]>>();
      const demanded = new Set<ConstraintNode>(), completed: LiveValue[] = [];
      interface PendingAcceptState {
        producer: ConstraintProducer;
        called: boolean;
        bucket?: LiveValue[];
        cell?: Map<number, LiveValue[]>;
        hash: number;
        replacement?: LiveValue;
        replacementIndex: number;
        order: AgendaOrder | undefined;
      }
      const pendingAccept: PendingAcceptState = { producer, called: false, hash: 0, replacementIndex: -1, order: undefined };
      function resetPendingAccept(state: PendingAcceptState, order: AgendaOrder): void {
        state.order = order;
        state.called = false;
        state.bucket = undefined;
        state.cell = undefined;
        state.replacement = undefined;
        state.replacementIndex = -1;
      }
      const prepareAccept = (type: HpsgType, start: number, end: number,
          synsem: HpsgSynsem | NativeUnificationSource, consumed: number, score: number, evidence: number,
          _view?: Parameters<HpsgMotherAcceptance>[7],
          support?: Parameters<HpsgMotherAcceptance>[8] | NativeUnificationSource,
          traits?: Parameters<HpsgMotherAcceptance>[9] | NativeUnificationSource, observed?: HpsgFeatureValue): boolean => {
        if (!traits || !support && consumed !== end - start) return true;
        // Advance this source's original immutable prefix observations even
        // when its first meaning has no rival yet. Later competition must
        // never reopen a dense history merely to establish its first hash.
        const nativeHash = "producing" in synsem ? hashes.packingHash(synsem) : undefined;
        stats.admissionRequests++;
        pendingAccept.called = true;
        const isPhrase = type === "phrase-sign" || HPSG_TYPE_SYSTEM.isSubtype(type, "phrase-sign");
        let cell: Map<number, LiveValue[]> | undefined;
        if (isPhrase) {
          const spanKey = start * spanStride + end;
          const prior = phraseMeaningCells ? phraseMeaningCells[spanKey] : phraseMeaningMap!.get(spanKey);
          if (prior && !Array.isArray(prior)) cell = prior;
          else if (direct && !prior?.length) {
            // A first meaning has no competitor to partition. The bucket
            // remains empty until materialization and continuation succeed.
            const first: LiveValue[] = prior ?? [];
            if (!prior) {
              if (phraseMeaningCells) phraseMeaningCells[spanKey] = first;
              else phraseMeaningMap!.set(spanKey, first);
            }
            pendingAccept.bucket = first;
            pendingAccept.cell = undefined;
            pendingAccept.replacement = undefined;
            pendingAccept.replacementIndex = -1;
            return true;
          } else {
            // Restore the exact hash bucket before the first comparison.
            cell = new Map<number, LiveValue[]>();
            if (prior) {
              const source = operandSource(prior[0]);
              const meaning = "producing" in source ? source : source.synsem;
              cell.set(hashes.typedHash(source.type, source, hashes.packingHash(meaning) ^ hashes.signSource(source)), prior);
            }
            if (phraseMeaningCells) phraseMeaningCells[spanKey] = cell;
            else phraseMeaningMap!.set(spanKey, cell);
          }
        } else {
          const cellKey = `${type}:${start}:${end}`;
          cell = otherMeanings.get(cellKey);
          if (!cell) { cell = new Map<number, LiveValue[]>(); otherMeanings.set(cellKey, cell); }
        }
        const source = hashes.source(start, end, support);
        const hash = hashes.typedHash(type, traits, (nativeHash ?? hashes.packingHash(synsem)) ^ source);
        const bucket = cell.get(hash);
        pendingAccept.cell = cell;
        pendingAccept.hash = hash;
        pendingAccept.bucket = bucket;
        pendingAccept.replacement = undefined;
        pendingAccept.replacementIndex = -1;
        if (bucket) for (let index = 0; index < bucket.length; index++) {
          const prior = bucket[index], existing = operandSource(prior);
          const priorMeaning = "producing" in existing ? existing : existing.synsem;
          if (!prior.live || prior.node.producer !== pendingAccept.producer || !hashes.sameTraits(existing, type, traits) ||
              projectedFeatures && !equalFeatureGraphs(projectedFeatures(operandSign(prior)), observed) ||
              !hashes.equal(priorMeaning, synsem) || hashes.signSource(existing) !== source) continue;
          let cmp: number;
          if ("producing" in synsem || "producing" in existing) {
            if (!compare.native) throw new TypeError("Missing native derivation rank observer");
            cmp = compare.native(type, synsem, consumed, score, evidence, existing);
          } else cmp = compare(type, synsem, consumed, score, evidence, existing);
          const priorOrder = operandOrder(prior);
          const order = pendingAccept.order!;
          if (cmp < 0 || cmp === 0 && (!priorOrder || compareAgendaOrder(order, priorOrder.created) >= 0)) {
            // This refusal is current only while its actual winner remains live.
            accept.observeLive?.(() => prior.live, prior, "live");
            if (priorOrder && compareAgendaOrder(order, priorOrder.first) < 0) priorOrder.first = order;
            stats.duplicateRefusals++;
            return false;
          }
          pendingAccept.replacement = prior; pendingAccept.replacementIndex = index; break;
        }
        return true;
      };
      // An opaque formal projection is available only on the actual mother.
      // Its native proposal cannot discard a distinct later-observed binding.
      let producingObservation: ConstraintWorkObservation | undefined;
      const accept: HpsgMotherAcceptance = (...args: Parameters<HpsgMotherAcceptance>) => {
        const admitted = projectedFeatures ? true : prepareAccept(...args);
        return admitted && (producingObservation?.accepted() ?? true);
      };
      Object.assign(accept, {
        sharedDaughterDemand: true as const,
        retainResultWitness,
        native(payload: NativeUnificationSource): boolean {
          const operation = pendingAccept.producer.plan.constraint?.nativePayload;
          if (!operation) throw new TypeError("Native mother has no original producing operation");
          // An explicitly supplied opaque grammar projection is itself a real
          // ordinary consumer; the original packing still observes D directly.
          const observed = projectedFeatures?.(payloadSign(payload, operation));
          const admitted = prepareAccept(payload.type, payload.span.start, payload.span.end, payload,
            payload.coverage.length, payload.score, payload.history.proof.length, undefined, payload, payload, observed);
          return admitted && (producingObservation?.accepted() ?? true);
        }
      });
      Object.defineProperty(accept, "deferMother", {
        get: () => pendingAccept.producer.deferMother
      });
      function resolveMother(left: Operand, right: Operand): ConstraintNode | undefined {
        if (admits && !admits(left.node.start, right.node.end) ||
            permitsScope && !permitsScope(left.node.start, right.node.end)) return;
        stats.actualFilteringPairs++;
        const a = activeFor(left.node), b = activeFor(right.node);
        if (!a || !b) return;
        const active = transition.compose(a, b,
          left.node.start, left.node.end, right.node.end);
        if (!active) return;
        const key = cellKey(active);
        let node = getCell(left.node.start, right.node.end, key);
        if (!node) {
          // Unranked operands can compose on demand. A precomputed
          // domain must already contain every supported mother.
          if (features !== undefined && (!prefix || prefix[left.node.start] && suffix![right.node.end]))
            throw new Error("Constructive input escaped its declared partial constraint domain");
          node = { id: nodes.length, start: left.node.start, end: right.node.end, active, producer, edges: [] };
          setCell(left.node.start, right.node.end, key, node); record(node); stats.nodes++;
          rootCreated?.(node);
        }
        return node;
      }
      // Actual source incidences nominate original Work. Retained semantic
      // failures are independent of admission; accepted visits are not replayed.
      let fragmentLimit = limit + 1;
      function schedule(left: Operand, right: Operand, node: ConstraintNode | undefined, cursor?: Cursor,
        edge = cursor?.edge, incidence = cursor?.incidence): boolean {
        // The original cursor has just projected this exact live nomination.
        // Keep the assertion for any caller that has not used that selection.
        if (incidence && !cursor?.selection && !ownsIncidence(incidence, left.witness ?? left, right.witness ?? right))
          throw new Error("Missing native incidence ownership projection before ordered nomination");
        const source = node?.producer ?? producer;
        const proof = source.prior?.(operandSign(left), operandSign(right));
        // A stable failed deduction has no mother, rank or continuation
        // to reconsider. Its port covers all interchangeable witnesses.
        if (proof === false) { stats.retainedFailures++; return false; }
        // A ranked demand needs the destination key for deferral. Otherwise
        // resolve a live posting only when the caller reads its next event.
        if (!node && wanted) {
          node = resolveMother(left, right);
          if (!node) return false;
        }
        const order = pairAgendaOrder(operandOrder(left).created, operandOrder(right).created, source.rule);
        if (wanted && node && !wanted.has(node) && !(fragmentLimit <= limit && (!direct && (!detached || detached.width(node) >= fragmentLimit)))) {
          deferred.event(deferAt(node, edge, incidence), { producer: source, left, right, node, edge, incidence, order }); stats.deferredConstructions++;
          return false;
        }
        if (lastEvent && compareAgendaOrder(order, lastEvent) < 0)
          throw new Error("A deferred construction was offered before its original admission event");
        push(queue, { producer: source, left, right, node, edge, incidence, order, cursor }); stats.queuedConstructions++;
        if (cursor?.resumed) { stats.deferredConstructions++; stats.releasedConstructions++; }
        return true;
      }
      interface DomainRow {
        readonly incidence?: IncidenceRequest;
        values: Operand[];
        domain?: InputDomain;
        scopes?: WeakMap<object, DomainRow>;
        constructed?: Operand[];
        offers: WeakMap<LiveValue, Operand | false>;
        offer?: Operand;
        inputs?: ReturnType<typeof readSourceInputs>;
      }
      interface ProducerDomains { left: (DomainRow | undefined)[]; right: (DomainRow | undefined)[] }
      const domains = direct ? new WeakMap<ConstraintProducer, ProducerDomains>() : undefined;
      // A constructed cell can contain several distinct live states.
      // Partition its append-only posting once by identical proven misses.
      // Every entry belongs to one part, even when new successes arrive
      // interleaved with old failures. No per-demand pair lists.
      interface Part { row?: FailureRow; prefix?: FailurePrefix; items: Operand[] }
      interface Parts { through: number; groups: Map<FailurePrefix | undefined, Part> }
      let partitions: WeakMap<Operand[], Parts> | undefined;
      function connect(value: Operand, entries: Operand[], onLeft: boolean,
        target?: ConstraintNode | ConstraintEdge | IncidenceRequest, pendingInput = false, through = entries.length) {
        // Original source incidence and immutable consuming clause survive
        // every queued cursor. A bounded posting never copies its prefix.
        const incidence = target && "edge" in target ? target : undefined;
        const edge = incidence?.edge ?? (target && !("edges" in target) ? target as ConstraintEdge : undefined);
        const mother = edge ? edge.mother : target as ConstraintNode | undefined;
        const source = mother?.producer ?? producer;
        const delivery = source.delivery, failures = source.failures;
        if (mother && nativeScopeQuery.failed?.has(mother)) return;
        if (failures && through === entries.length) {
          const port = delivery.port(value, !onLeft);
          if (failures.row(port, !onLeft)) {
            if (entries.length === 1) {
              const row = failures.row(delivery.port(entries[0], onLeft), onLeft);
              if (row?.partners.has(port)) {
                stats.excludedRuns++; stats.excludedPartners++;
                return;
              }
            } else {
              let parts = partitions?.get(entries);
              if (!parts) (partitions ??= new WeakMap()).set(entries, parts = { through: 0, groups: new Map() });
              while (parts.through < entries.length) {
                const item = entries[parts.through++];
                const row = failures.row(delivery.port(item, onLeft), onLeft);
                const prefix = row?.prefix;
                let part = parts.groups.get(prefix);
                if (!part) parts.groups.set(prefix, part = { row, prefix, items: [] });
                part.items.push(item);
              }
              // A cursor may resume after another selection recorded more
              // failures. A changed representative cannot certify its part.
              for (const part of parts.groups.values()) {
                if (part.row && part.row.prefix === part.prefix && part.row.partners.has(port)) {
                  stats.excludedRuns++; stats.excludedPartners += part.items.length;
                } else delivery.select(value, onLeft, part.items, post);
              }
              return;
            }
          }
        }
        delivery.select(value, onLeft, entries, post, through);
        function post(group: Operand[], length = group.length) {
          if (!length) return;
          if (mother && (pendingInput || wanted && !wanted.has(mother))) {
            const ready = pendingInput && !!wanted?.has(mother);
            deferred.factor(deferAt(mother, edge, incidence), value, group, length, onLeft, ready);
            if (ready) {
              stats.inputCohorts++; stats.inputCohortUpper += length;
            } else {
              stats.deferredCohorts++; stats.deferredCohortUpper += length;
            }
          } else if (length === 1 && !incidence) {
            const neighbor = group[0];
            if (neighbor.live && (onLeft || !neighbor.nativePrior || isNativeNode(value.node)))
              schedule(onLeft ? neighbor : value, onLeft ? value : neighbor, mother, undefined, edge, incidence);
          } else {
            publishCohort(mother, { value, rows: group, through: length, onLeft }, false, edge, incidence);
          }
        }
      }
      function publishDeferred(work: Work): void {
        if (!work.left.live || !work.right.live) return;
        push(queue, work); stats.queuedConstructions++; stats.releasedConstructions++;
      }
      function request(keys: readonly ConstraintRequest[]) {
        const pending: (ConstraintNode | ConstraintEdge | IncidenceRequest)[] = [];
        for (const { node } of keys) {
          pending.push(node);
          const edges = deferredEdges.get(node);
          if (edges) {
            deferredEdges.delete(node);
            for (const edge of edges) pending.push(edge);
          }
        }
        deferred.request(pending, publishDeferred, (target, group) => {
          const incidence = "edge" in target ? target : undefined;
          const edge = incidence?.edge ?? ("edges" in target ? undefined : target as ConstraintEdge);
          const node = edge ? edge.mother! : target as ConstraintNode;
          const { fixed, rows, through, onLeft } = group;
          const resumed = !group.ready;
          // Fixed entries belong only to this consumed obligation. Compact
          // them before opening any partner; the posting itself is shared.
          let count = 0;
          for (const value of fixed) if (value.live) {
            fixed[count++] = value;
          }
          if (!count) return;
          if (count === 1) {
            publishCohort(node, { value: fixed[0], rows, through, onLeft }, resumed, edge, incidence);
            return;
          }
          fixed.length = count;
          // The direct incidence already selects its eligible posting.
          // Live intervals retain this captured prefix across withdrawals.
          if (!group.through) return;
          postings ??= new NativePostingOrder<Operand>(v => operandOrder(v).created, postingLifetime);
          const selection = incidencePairSelection(incidence);
          postings.pairs(group, node.producer!.rule,
            pairs => advance(node, { ...pairs, resumed, edge, incidence, selection }), selection);
        });
      }
      // A posting is already licensed by the actual daughter relation.
      // Queue one head per sorted run. The agenda compares those heads
      // against every other proof, including newly supported competitors.
      function publishCohort(node: ConstraintNode | undefined, factor: Cohort, resumed = true, edge?: ConstraintEdge, incidence?: IncidenceRequest): void {
        if (!factor.value.live) return;
        postings ??= new NativePostingOrder<Operand>(v => operandOrder(v).created, postingLifetime);
        const selection = incidenceSelection(incidence, factor.value, factor.onLeft);
        postings.visit(factor.value, factor.rows, factor.through, (rows, next, through) => {
          advance(node, { value: factor.value, onLeft: factor.onLeft,
            rows, next, through, resumed, edge, incidence, selection });
        });
      }
      function advance(node: ConstraintNode | undefined, cursor: Cursor) {
        if ("take" in cursor) {
          for (let pair = cursor.take(); pair; pair = cursor.take()) {
            const { left, right } = pair;
            if (left.live && right.live && (!right.nativePrior || isNativeNode(left.node)) &&
                schedule(left, right, node, cursor)) return;
          }
          return;
        }
        const { value, rows, through, onLeft } = cursor;
        if (!value.live) return;
        while (cursor.next < through) {
          const next = postings!.next(rows, cursor.next, through, cursor.selection);
          if (next === undefined) return;
          cursor.next = next + 1;
          const neighbor = rows[next];
          if (!neighbor.live || !onLeft && neighbor.nativePrior && !isNativeNode(value.node)) continue;
          if (schedule(onLeft ? neighbor : value, onLeft ? value : neighbor, node, cursor)) return;
        }
      }
      // Each direction publishes a single operand for the lifetime of
      // its state. Later proofs join that factor, never the partner rows.
      function publish(value: LiveValue, left: boolean, scope: object,
        source = producer): Operand | undefined {
        observeOperand(value, source);
        const support = source.plan.ports ? source.delivery.factor(value, left, scope) : undefined;
        if (support && support.current() !== value) return;
        if (isNativeNode(value.node)) return value;
        const nativePrior = !left && Boolean(source.needsNativeLeft?.(operandSign(value)));
        if (!support && !nativePrior) return value;
        const offer: Operand = { sign: value.sign, payload: value.payload, payloadOwner: value.payloadOwner,
          rank: value.rank, node: value.node, live: true, nativePrior, support, witness: value };
        (value.offers ??= []).push(offer);
        return offer;
      }
      // A node can feed different grammatical observers. Each observer keeps
      // its existing directional factor and live posting on the same node.
      function domainRow(node: ConstraintNode, left: boolean, source: ConstraintProducer, domain?: InputDomain,
        incidence?: IncidenceRequest): DomainRow {
        let active = domains!.get(source);
        if (!active) domains!.set(source, active = { left: [], right: [] });
        const side = left ? active.left : active.right;
        const whole = side[node.id] ?? (side[node.id] = { values: [], offers: new WeakMap() });
        if (!domain) return whole;
        // A growing original paired clause retains one directional posting.
        // Its source revision reader supplies newly eligible old inputs;
        // output observers still test their own immutable captured cuts.
        const key = incidence ?? domain;
        let row = whole.scopes?.get(key);
        if (!row) (whole.scopes ??= new WeakMap()).set(key,
          row = { incidence, values: [], offers: new WeakMap() });
        // An extending original clause retains its directional offers and
        // posting order. Newly eligible older values append once; a new cut
        // must not shift the already consumed posting prefix.
        row.domain = domain;
        return row;
      }
      function posted(value: LiveValue, left: boolean, source: ConstraintProducer,
        row = domainRow(value.node, left, source)): DomainRow {
        // Register every eligible original witness, including one sharing a
        // directional factor. Withdrawal may later select that same proof.
        if (row.incidence) activateInput(row.incidence, value, left);
        const prior = row.offers.get(value);
        if (prior !== undefined) { row.offer = prior || undefined; return row; }
        row.offer = publish(value, left, row, source);
        row.offers.set(value, row.offer ?? false);
        const offer = row.offer;
        if (offer) {
          if (offer.nativePrior) row.constructed ??= row.values.slice();
          else row.constructed?.push(offer);
          row.values.push(offer);
        }
        return row;
      }
      function requestIncidence(edge: ConstraintEdge,
        current = originalRequests.get(edge.mother!)?.whole): void {
        if (!current || !wanted) return;
        const additional: ConstraintRequest[] = [];
        // A newly attached original edge extends unrestricted support only.
        // Immutable existing cuts keep the historical source they captured.
        if (current.through !== edge.mother!.edges.length) {
          collectTierNodes([current], wanted, additional);
        } else {
          // A source revision identifies this original edge and clause.
          // Activate it before child demand can release any dependent Work.
          const arm = producer.inputs(edge);
          if (!arm) return;
          const incidence = recordRequestArm(current, edge, arm);
          if (!incidence) return;
          lastEvent = undefined;
          primeIncidence(incidence);
          collectTierNodes([
            { node: edge.left, domain: arm.left },
            { node: edge.right, domain: arm.right }
          ], wanted, additional);
          if (additional.length) requestNodes(additional);
          receiveIncidence(incidence);
          return;
        }
        if (additional.length) {
          lastEvent = undefined;
          requestNodes(additional);
        }
      }
      interface InputSubscription {
        readonly incidence: IncidenceRequest;
        readonly order: number;
      }
      interface InputEdgeSubscriptions {
        order: number;
        readonly wildcard: InputSubscription[];
        readonly queries: Map<ConstraintQueryProofObservation, Map<string, InputSubscription[]>>;
      }
      interface InputSubscriptions {
        readonly whole: Set<IncidenceRequest>;
        readonly edges: Map<ConstraintEdge, InputEdgeSubscriptions>;
      }
      const inputSubscriptions = new WeakMap<ConstraintNode, InputSubscriptions>();
      function subscribeInput(node: ConstraintNode, incidence: IncidenceRequest, edge?: ConstraintEdge,
        domain?: InputDomain): void {
        let subscriptions = inputSubscriptions.get(node);
        if (!subscriptions) inputSubscriptions.set(node,
          subscriptions = { whole: new Set(), edges: new Map() });
        if (!edge) { subscriptions.whole.add(incidence); return; }
        let requests = subscriptions.edges.get(edge);
        if (!requests) subscriptions.edges.set(edge,
          requests = { order: 0, wildcard: [], queries: new Map() });
        // The retained input cursor enrolls each original edge once. Partition
        // that same subscription by its immutable source query, not its result.
        const entry = { incidence, order: ++requests.order }, anchor = sourceAnchor(domain);
        if (!anchor) { requests.wildcard.push(entry); return; }
        let keys = requests.queries.get(anchor.proofObservation);
        if (!keys) requests.queries.set(anchor.proofObservation, keys = new Map());
        let values = keys.get(anchor.active!.key);
        if (!values) keys.set(anchor.active!.key, values = []);
        values.push(entry);
      }
      function matchingInputs(subscriptions: InputEdgeSubscriptions, value: LiveValue): IncidenceRequest[] {
        interface Posting { readonly values: InputSubscription[]; at: number }
        const pending: Posting[] = [];
        function add(values: InputSubscription[]): void {
          if (!values.length) return;
          const posting = { values, at: 0 };
          let at = pending.length;
          pending.push(posting);
          while (at) {
            const parent = Math.floor((at - 1) / 2), prior = pending[parent];
            stats.sourceReceiverOrderComparisons++;
            if (prior.values[prior.at].order < values[0].order) break;
            pending[at] = prior; at = parent;
          }
          pending[at] = posting;
        }
        add(subscriptions.wildcard);
        for (const [observation, keys] of subscriptions.queries) {
          const active = observeSource(observation, value);
          if (active === null) for (const values of keys.values()) add(values);
          else if (active !== false) {
            const values = keys.get(active.key);
            if (values) add(values);
          }
        }
        // Merge only matching original postings, retaining the order formerly
        // held by the edge's Set. Unknown observations retain every candidate.
        const matches: IncidenceRequest[] = [];
        while (pending.length) {
          const first = pending[0], entry = first.values[first.at++];
          matches.push(entry.incidence);
          const next = first.at < first.values.length ? first : pending.pop()!;
          if (pending.length) {
            let at = 0;
            for (;;) {
              let child = at * 2 + 1;
              if (child >= pending.length) break;
              if (child + 1 < pending.length) {
                stats.sourceReceiverOrderComparisons++;
                if (pending[child + 1].values[pending[child + 1].at].order <
                    pending[child].values[pending[child].at].order) child++;
              }
              const smaller = pending[child];
              stats.sourceReceiverOrderComparisons++;
              if (next.values[next.at].order < smaller.values[smaller.at].order) break;
              pending[at] = smaller; at = child;
            }
            pending[at] = next;
          }
        }
        return matches;
      }
      // Each directional row belongs to the original node and exact source
      // relation. Immutable query snapshots share only their declared scope.
      // Native domains address original indexes before input objects or orders
      // are read; constructed arrivals carry their actual accepted source proof.
      function primeInput(node: ConstraintNode, left: boolean, domain: InputDomain | undefined,
        incidence: IncidenceRequest, arrival?: LiveValue): DomainRow | undefined {
        if (isNativeNode(node) && !node.nativeDemanded) return;
        const row = domainRow(node, left, producer, domain, incidence);
        // Unrestricted directional rows are shared by original incidences.
        // Each parent still subscribes to its own actual input publication.
        if (!domain && !isNativeNode(node)) subscribeInput(node, incidence);
        let inputs = row.inputs;
        if (!inputs) {
          const wake: InputWake = { kind: "proof", incidence };
          inputs = row.inputs = readSourceInputs(node,
            () => notifyCarrier(incidence.edge.mother!, carrierPartial, wake),
            edge => subscribeInput(node, incidence, edge, domain));
        }
        inputs.read(domain, value => posted(value, left, producer, row), arrival);
        return row;
      }
      const incidenceThrough = new WeakMap<IncidenceRequest, {
        left: number; right: number; a?: DomainRow; b?: DomainRow;
      }>();
      function primeIncidence(incidence: IncidenceRequest, arrival?: LiveValue): void {
        stats.inputIncidenceVisits++;
        const { edge } = incidence;
        let state = incidenceThrough.get(incidence);
        if (!state) incidenceThrough.set(incidence, state = { left: 0, right: 0 });
        state.a = primeInput(edge.left, true, incidence.left, incidence, arrival);
        state.b = primeInput(edge.right, false, incidence.right, incidence, arrival);
        stats.requestActivationReads++;
        if (incidence.ownershipPending) {
          incidence.ownershipPending = false;
          stats.requestActivationWrites++;
          const clauses = incidenceRequests.get(edge)!;
          clauses.ownership!.flush(incidence);
          clauses.ownershipVersion++;
          stats.requestActivationWrites++;
        }
      }
      function receiveIncidence(incidence: IncidenceRequest): void {
        const before = incidenceThrough.get(incidence)!;
        const { a, b } = before, { edge } = incidence;
        if (!a || !b) return;
        const left = a.values, right = !isNativeNode(edge.left) && b.constructed || b.values;
        const nl = left.length, nr = right.length;
        const pl = before.left, pr = before.right;
        before.left = nl; before.right = nr;
        if (!nl || !nr) return;
        if (!pl && !pr) {
          stats.inputCohortSeedVisits += Math.min(nl, nr);
          if (nl <= nr) {
            for (let i = 0; i < nl; i++) if (left[i].live) connect(left[i], right, false, incidence, true, nr);
          } else {
            for (let i = 0; i < nr; i++) if (right[i].live) connect(right[i], left, true, incidence, true, nl);
          }
        } else {
          // Disjoint delta rectangles retain the original correlated pair:
          // newLeft × allRight, then oldLeft × newRight.
          stats.inputCohortSeedVisits += nl - pl + nr - pr;
          for (let i = pl; i < nl; i++) if (left[i].live) connect(left[i], right, false, incidence, true, nr);
          if (pl) for (let i = pr; i < nr; i++) if (right[i].live) connect(right[i], left, true, incidence, true, pl);
        }
        request([incidence.request]);
      }
      function receiveEdge(edge: ConstraintEdge, arrival?: LiveValue, inputs?: ReadonlySet<InputWake>): void {
        if (inputs) {
          stats.deliveryIncidenceVisits++;
          const proofs = new Set<IncidenceRequest>();
          for (const wake of inputs) if (wake.kind === "proof") proofs.add(wake.incidence);
          // Existing captured proofs activate before an extending raw request
          // can release Work. Every affected scope is primed before reception.
          for (const incidence of proofs) primeIncidence(incidence);
          for (const wake of inputs) if (wake.kind === "source") requestIncidence(edge, wake.request);
          for (const incidence of proofs) receiveIncidence(incidence);
          return;
        }
        requestIncidence(edge);
        fillInputEdge(edge, arrival);
      }
      function fillInputEdge(edge: ConstraintEdge, arrival?: LiveValue): void {
        stats.deliveryIncidenceVisits++;
        const incidences = incidenceRequests.get(edge)?.clauses ?? [];
        // Publish every affected directional membership before the first
        // pending pair is opened. Registration and arrival orders may differ.
        for (const incidence of incidences) primeIncidence(incidence, arrival);
        for (const incidence of incidences) receiveIncidence(incidence);
      }
      function deliver(value: LiveValue) {
        const node = value.node, subscriptions = inputSubscriptions.get(node);
        // Activation primes each original source edge and subscribes its
        // consuming incidence. A value cannot change a cut that does not
        // contain its producing edge. Source growth still primes old values
        // through receiveEdge before subscribing newly supported edges.
        if (subscriptions) {
          const edge = value.source!.edge!;
          const specific = subscriptions.edges.get(edge);
          for (const incidence of subscriptions.whole) {
            stats.deliveryIncidenceVisits++;
            primeIncidence(incidence, value);
          }
          const matching = specific && matchingInputs(specific, value);
          for (const incidence of matching ?? []) {
            stats.deliveryIncidenceVisits++;
            primeIncidence(incidence, value);
          }
          for (const incidence of subscriptions.whole) receiveIncidence(incidence);
          for (const incidence of matching ?? []) receiveIncidence(incidence);
        }
        // A later fragment can introduce its first consuming incidence.
        // Its native source will be opened by that original request.
        if (detached && byEnd[node.start] && (!roles || operandRoles(node).right)) posted(value, false, producer);
        if (detached && byStart[node.end] && (!roles || operandRoles(node).left)) posted(value, true, producer);
      }
      function admit(value: LiveValue) {
        const { start, end } = value.node;
        if (domains) { deliver(value); return; }
        const nativeOnly = !!(start && !isNativeNode(value.node) && needsNativeLeft?.(operandSign(value)));
        const role = roles && operandRoles(value.node);
        const left = role?.left ?? 1, right = role?.right ?? 1;
        const row = nativeOnly ? needsLeaf : actualStarts;
        const rhs = right && start && publish(value, false, row);
        if (rhs) {
          const priors = (nativeOnly ? nativeEnds : actualEnds)[start];
          if (priors) for (const run of runsFor(priors, right)) connect(rhs, run, true);
          append(row, start, right, rhs);
        }
        const lhs = left && end < limit && publish(value, true, actualEnds);
        if (lhs) {
          if (actualStarts[end]) {
            for (const run of runsFor(actualStarts[end], left)) connect(lhs, run, false);
          }
          append(actualEnds, end, left, lhs);
        }
        if (left && end < limit && needsNativeLeft && isNativeNode(value.node) && publish(value, true, nativeEnds)) {
          if (needsLeaf[end]) for (const run of runsFor(needsLeaf[end], left)) connect(value, run, false);
          append(nativeEnds, end, left, value);
        }
      }
      // Bind immutable native input rows through each actual consuming
      // incidence. The existing relation index licenses pairs before the
      // common Work frontier releases a selected native operand.
      function openNative(node: ConstraintNode, released: boolean): void {
        node.nativeDemanded = true;
        node.nativeDeferred = released;
        if (!domains) {
          for (const value of liveInputs(node)) admit(value);
          return;
        }
        const incidence = node.incidence;
        const publish = (heads: ConstraintIncidence) => {
          for (let edge = heads.asLeft; edge; edge = edge.nextLeft) heads.producer.receiveEdge(edge);
          for (let edge = heads.asRight; edge; edge = edge.nextRight) heads.producer.receiveEdge(edge);
        };
        if (incidence instanceof Map) for (const heads of incidence.values()) publish(heads);
        else if (incidence) publish(incidence);
      }
      let started = false;
      function start(): void {
        if (started) return;
        started = true;
        for (const node of executionLeaves) {
          if (wanted && !wanted.has(node) || !direct && detached && detached.width(node) < limit) deferredLeaves.add(node);
          else openNative(node, false);
        }
      }
      function expand(nextRoots: Iterable<ConstraintNode>) {
        if (!wanted) return;
        const additional: ConstraintRequest[] = [];
        collectOutputNodes(nextRoots, false, wanted, additional);
        if (!additional.length) return;
        stats.resumptions++; stats.retainedValuesAtRelease += output.length;
        lastEvent = undefined;
        requestNodes(additional);
      }
      function admitLeaf(leaf: ConstraintNode) {
        deferredLeaves.delete(leaf);
        openNative(leaf, true);
      }
      let fragmentObserver: ((node: ConstraintNode) => void) | undefined;
      const discoveredFragments: ConstraintNode[] = [];
      function discover(node: ConstraintNode): void {
        if (fragmentObserver) fragmentObserver(node);
        else discoveredFragments.push(node);
      }
      // A bound family requests only its actual graph descendants. The
      // forest frontier below alone executes the merged original events.
      function fragments() {
        const levels: ConstraintNode[][][] = [];
        const groups = new Map<number, ConstraintNode[]>();
        let top = 0, remaining = 0, next = 0, active = false;
        // A disconnected endpoint component cannot contribute a mother
        // wider than its own extent. Keep its leaves unjoined until that
        // extent can compete, including on a later exhaustive request.
        const pending: (ConstraintNode[] | undefined)[] = [];
        const width: number[] = [];
        const earliest: AgendaOrder[] = [];
        const nativeBirths = direct ? fragmentNativeOrderIndex(sign => orders.get(sign)?.created) : undefined;
        // Registration is breadth first. The generation and the original
        // leaf that opened its first edge give a mother's relative order
        // across components, even when no lexical sign shares its tier.
        const stride = carrierNodes.length;
        const discovery: number[] = [];
        const scheduled = new Map<ConstraintNode, number>();
        function enqueue(node: ConstraintNode): void {
          if (scheduled.has(node)) return;
          const extent = detached?.width(node) ?? limit;
          (pending[extent] ??= []).push(node);
          remaining++;
          if (extent > top) top = extent;
        }
        fragmentObserver = enqueue;
        for (const node of discoveredFragments) enqueue(node);
        discoveredFragments.length = 0;
        function position(node: ConstraintNode) { return discovery[node.id] ?? node.id; }
        function indexFragments(band: ConstraintNode[]) {
          for (let i = 0; i < band.length; i++) {
            const node = band[i];
            if (node.id < stride && (!isNativeNode(node) || prefix?.[node.start] && suffix?.[node.end])) continue;
            const first = nodes.length;
            register(node, true);
            drainCarrier(true);
            for (let j = first; j < nodes.length; j++) {
              const discovered = nodes[j];
              discovery[discovered.id] = position(node) + stride;
              band.push(discovered);
            }
          }
        }
        if (direct && detached) {
          for (const node of nodes) {
            const extent = detached.width(node);
            (pending[extent] ??= []).push(node);
            remaining++;
            if (extent > top) top = extent;
          }
        } else classify(nodes);

        function classify(band: ConstraintNode[]) {
          const dependencies = nativeBirths ? fragmentSupportBounds(band, nativeBirths, earliest, width) : undefined;
          for (const node of band) add(node);
          // A foreign child is support, not a new root of this receiver.
          // Only children of the requested batch can be released here.
          if (dependencies) for (const node of dependencies) add(node);
          function add(node: ConstraintNode) {
            if (scheduled.has(node)) return;
            if (direct ? wholeRequested(node) : isNativeNode(node) ? !deferredLeaves.has(node) : !wanted || wanted.has(node)) return;
            const bound = direct ? width[node.id] : detached?.width(node) ?? limit;
            if (!bound || direct && !earliest[node.id]) return;
            scheduled.set(node, node.edges.length);
            const key = bound * spanStride + (detached?.component(node) ?? 0);
            let group = groups.get(key);
            if (!group) {
              groups.set(key, group = []);
              (levels[bound] ??= []).push(group);
            }
            group.push(node);
            remaining++;
            if (bound > top) top = bound;
          }
        }
        function descend() {
          do { top--; } while (top > 0 && !levels[top] && !pending[top]);
        }
        let support: ConstraintNode[] = [], offset = 0;
        function release() {
          // Merge the support bounds with the actual agenda. An admission
          // can supply an earlier head than any previously queued event.
          const start = offset;
          while (offset < support.length) {
            const floor = earliest[support[offset].id];
            if (direct && (hasWork() && compareAgendaOrder(firstWork()!.order, floor) < 0 ||
                deferredContinuations.length && compareAgendaOrder(deferredContinuations[0].order, floor) < 0)) break;
            let end = offset + 1;
            while (end < support.length && (!direct || !compareAgendaOrder(floor, earliest[support[end].id]))) end++;
            const keys = offset === 0 && end === support.length ? support : support.slice(offset, end);
            if (direct) {
              // The receiver must not admit a foreign leaf into its own
              // ledger. The original source opens its demand only once.
              const newlyRequested: ConstraintRequest[] = [];
              for (const key of keys) if (!wholeRequested(key)) {
                collectTierNodes([{ node: key }], wanted!, newlyRequested);
              }
              if (newlyRequested.length) requestNodes(newlyRequested);
            } else {
              if (wanted) {
                for (const key of keys) wanted.add(key);
                request(keys.map(node => ({ node })));
              }
              for (const leaf of keys) if (isNativeNode(leaf)) admitLeaf(leaf);
            }
            offset = end;
          }
          const count = offset - start;
          remaining -= count;
          stats.fragmentKeys += count;
        }
        // Any continuation or unprocessed event from complete selection
        // has already been demanded at the greatest width.
        if (deferredContinuations.length || hasWork()) top = limit;
        allowContinuation = false;
        return {
          get upper() { return top; },
          read() {
            const band = pending[top];
            if (band) {
              pending[top] = undefined;
              remaining -= band.length;
              indexFragments(band);
              classify(band);
              // Recheck the refined upper bound before opening a lower tier.
              if (!levels[top] && !hasWork() && !deferredContinuations.length) { descend(); return; }
            }
            const level = levels[top];
            // Different extents may refine to one width.
            if (level && detached && direct && !active && next === 0 && level.length > 1)
              level.sort((a, b) => {
                stats.fragmentOrderComparisons++;
                // Goal publication order is not the original source order.
                return compareAgendaOrder(earliest[a[0].id], earliest[b[0].id]) ||
                  position(a[0]) - position(b[0]);
              });
            if (!active) {
              active = true;
              support = level?.[next++] ?? [];
              if (direct) support.sort((a, b) => compareAgendaOrder(earliest[a.id], earliest[b.id]));
              offset = 0;
              stats.fragmentTiers++;
              lastEvent = undefined;
              fragmentLimit = top;
            }
            release();
            // All receivers publish their pending support before the
            // common frontier takes the next original construction event.
            if (offset < support.length || hasWork() || deferredContinuations.length) return;
            active = false;
            if (!level || next === level.length) {
              next = 0;
              descend();
            }
          },
          pending() { stats.skippedFragmentKeys += remaining; }
        };
      }
      function step(work = takeWork()): LiveValue | undefined {
        work.queued = false;
        if (work.cursor) {
          cursorReleases.push({ producer, node: domains ? work.node : undefined, cursor: work.cursor });
          // A deferred continuation resumes one event, never its siblings.
          work.cursor = undefined;
        }
        if (work.cancelled || !work.left.live || !work.right.live) { cancelWork(work); return undefined; }
        const left = work.left.witness ?? work.left, right = work.right.witness ?? work.right;
        if (!left.live || !right.live) { cancelWork(work); return undefined; }
        const source = work.node?.producer ?? producer;
        if (operandSource(left) !== operandSource(work.left) || operandSource(right) !== operandSource(work.right)) {
          const order = pairAgendaOrder(operandOrder(left).created, operandOrder(right).created, source.rule);
          if (compareAgendaOrder(order, work.order) > 0) {
            work.order = order;
            push(queue, work);
            return;
          }
        }
        if (!work.node && !(work.node = resolveMother(left, right))) return undefined;
        if (domains && !work.edge)
          throw new TypeError("Common native work is missing its original source incidence");
        if (work.edge && (work.edge.mother !== work.node || work.edge.left !== left.node || work.edge.right !== right.node))
          throw new TypeError("Common native work changed its original correlated daughters");
        if (lastEvent && compareAgendaOrder(work.order, lastEvent) < 0)
          throw new Error("Deferred construction events are not ordered");
        lastEvent = work.order;
        useNative(left); useNative(right);
        if (!demanded.has(work.node)) { demanded.add(work.node); stats.demandedNodes++; }
        resetPendingAccept(pendingAccept, work.order);
        pendingAccept.producer = source;
        if (!work.attempted) {
          work.attempted = true;
          // Record the actual witnesses before a selected offer can rebind.
          work.left = left; work.right = right;
          (left.admissions ??= new Set()).add(work);
          (right.admissions ??= new Set()).add(work);
          admissionWork.add(work);
        }
        if (!work.observation && !ordinaryAdmissionWork.has(work)) {
          work.observation = currentPair?.observe?.(grammar.phraseRules[source.rule], work, () => renewWork(work));
          // A native operation's actual producer and admission must share
          // one complete read owner. Reopening cannot substitute a broad
          // replay for that missing binding.
          if (!work.observation && source.plan.constraint?.nativePayload)
            throw new TypeError("Missing original native Work read observation");
          if (!work.observation && (currentPair || liveAdmits)) ordinaryAdmissionWork.add(work);
        }
        const realize = () => {
          const priorObservation = producingObservation;
          producingObservation = work.observation;
          try { return source.realize(left, right, accept, pendingAccept, work.order); }
          finally { producingObservation = priorObservation; }
        };
        const result = work.observation ? work.observation.run(realize, accept) : realize();
        if (!result || work.observation && !work.observation.current()) {
          stats.rejected++;
          return undefined;
        }
        const payload = "producing" in result ? result : undefined;
        const sign = "synsem" in result ? result : result.sign;
        if (!payload && allowContinuation && !source.continues(sign!, operandSign(left), operandSign(right))) {
          push(deferredContinuations, work); stats.continuationDeferrals++;
          return undefined;
        }
        if (!pendingAccept.called && !(payload ? accept.native!(payload) : prepareAccept(sign!.type, sign!.span.start, sign!.span.end, sign!.synsem,
            sign!.consumedTokenIndices.length, sign!.score, evidenceLength(sign!), undefined, sign!, sign!,
            projectedFeatures?.(sign!)))) return undefined;
        const replacement = pendingAccept.replacement;
        // Retain this accepted event itself; cursor resumption already owns
        // a separate continuation. Capture the actual witnesses before an
        // offer can be rebound by a later withdrawal.
        work.left = left; work.right = right;
        const priorFirst = replacement ? operandOrder(replacement).first : undefined;
        const firstOrder = priorFirst && compareAgendaOrder(priorFirst, work.order) <= 0 ? priorFirst : work.order;
        const rank = { created: work.order, first: firstOrder };
        const ownSlot = work.outputSlot;
        const earlier = ownSlot === undefined ? undefined : output[ownSlot];
        const resumed = earlier?.source === work && !earlier.live ? ownSlot : undefined;
        const slot = replacement?.slot ?? (source === producer ? resumed ?? output.length : -1);
        const value: LiveValue = { sign, payload, payloadOwner: payload ? source.plan.constraint!.nativePayload : undefined,
          rank, node: work.node, source: work, live: true, slot };
        work.accepted = value;
        (left.dependents ??= new Set()).add(value);
        (right.dependents ??= new Set()).add(value);
        if (sign) orders.set(sign, rank);
        if (replacement) {
          retireOperand(replacement);
          pendingAccept.bucket![pendingAccept.replacementIndex] = value;
        } else {
          stats.accepted++;
          if (pendingAccept.bucket) pendingAccept.bucket.push(value); else pendingAccept.cell!.set(pendingAccept.hash, [value]);
        }
        if (slot >= 0) {
          const previousOwner = output[slot]?.source;
          if (previousOwner && previousOwner !== work && previousOwner.outputSlot === slot)
            previousOwner.outputSlot = undefined;
          work.outputSlot = slot;
          output[slot] = value;
          invalidateOutput(slot);
        }
        if (source === producer && work.node.start === 0 && work.node.end === limit) completed.push(value);
        publishValue(value);
        return value;
      }
      // A packed slot can still improve until its evidence and score
      // reach the structural upper bound. Inspect each completion once.
      // Replacement retires its entry and inherits the original priority.
      const improving: { value: LiveValue; order: AgendaOrder }[] = [];
      let inspected = 0;
      function certified(dominates: (upper: HpsgUnpackBound) => boolean,
        canStop?: (ownedSourceUpper: number | undefined) => boolean): boolean {
        if (!completeInterfaces) return false;
        if (features === undefined) return !hasWork() && !wanted;
        let first = firstWork()?.order ?? earliestNative!;
        if (hasWork()) {
          while (inspected < completed.length) {
            const value = completed[inspected++];
            if (!value.live) continue;
            const upper = bound(value.node), source = operandSource(value);
            const evidence = "producing" in source ? source.history.proof.length : evidenceLength(source);
            if (source.score !== upper.score || evidence !== upper.evidence)
              push(improving, { value, order: operandOrder(value).first });
          }
          while (improving.length && !improving[0].value.live) pop(improving);
          if (improving.length && compareAgendaOrder(improving[0].order, first) < 0)
            first = improving[0].order;
        }
        for (const node of closedRoots) {
          const own = rootOwnedSourceBound(node);
          const feat = rootFeatureBound(node);
          if (deferredRanks && !node.bound && wanted && !wanted.has(node)) {
            // The rank comparator reaches these getters only after source
            // and feature ties. No synthetic score or repeated comparison.
            if (!dominates({ rule,
              ownedSource: own, features: feat, maximumFeatures, first: earliestNative!,
              get score() { return bound(node).score; },
              get evidence() { return bound(node).evidence; }
            })) return false;
            continue;
          }
          const b = bound(node);
          const isDemanded = !wanted || wanted.has(node);
          // Exhaustion of the requested original support leaves no unseen value.
          // Pending work retains the complete score and evidence upper bound.
          if (isDemanded) {
            if (hasWork() && !dominates({ rule, ownedSource: own, features: feat, maximumFeatures, ...b, first }))
              return false;
            continue;
          }
          if (!dominates({ rule, ownedSource: own, features: feat, maximumFeatures, ...b, first: earliestNative! })) return false;
        }
        if (maximumFeatures === Infinity) {
          // A general-family certificate must hold for the final original-order
          // fold, after every requested construction has settled. Include all
          // roots whose original support has not yet been requested.
          if (hasWork()) return false;
          let remaining = false, sourceUpper: number | undefined = -Infinity;
          if (wanted) for (const node of closedRoots) {
            if (wanted.has(node)) continue;
            remaining = true;
            const own = ownedSourceBound?.(node.active);
            if (sourceUpper !== undefined)
              sourceUpper = own === undefined ? undefined : Math.max(sourceUpper, own);
          }
          if (remaining && !canStop?.(sourceUpper)) return false;
        }
        stats.skippedRootDomains += roots.length;
        return true;
      }
      return {
        start, receive: admit, receiveEdge, discover, step, resume: advance,
        request(keys: readonly ConstraintRequest[]) {
          const incidences = new Set<IncidenceRequest>();
          for (const key of keys) for (const incidence of originalRequest(key).incidences) incidences.add(incidence);
          for (const incidence of incidences) primeIncidence(incidence);
          // Releasing existing deferred cohorts can schedule immediately.
          // Their original membership must be complete before that release.
          request(keys);
          for (const key of keys) {
            const node = key.node;
            // An actual request can reach a native cell born after start().
            // Its immutable consuming domains still govern every incidence.
            if (started && isNativeNode(node) && !node.nativeDemanded) admitLeaf(node);
          }
          for (const incidence of incidences) receiveIncidence(incidence);
        },
        certified,
        expand,
        fragments
      };
    }
    function tryFirstNative(dominatesCandidate: (sign: HpsgSign, upper: HpsgUnpackBound) => boolean,
      observeOwnership?: HpsgMotherAcceptance["observeLive"]): HpsgSign | undefined {
      // A failed rank proof leaves its exact deductions available for
      // ordinary admission, with all competing obligations intact.
      if (!completeInterfaces || !direct || !envelope?.scope || features === undefined ||
          !Number.isFinite(maximumFeatures) || !closedRoots.length) return;
      const material = new WeakMap<NativeDerivation<ConstraintNode>, HpsgSign | false>();
      const nativeAcceptance: HpsgMotherAcceptance = Object.assign(() => true, { sharedDaughterDemand: true as const });
      if (stable) values ??= new WeakMap();
      let frozenBody: ConstraintNode | undefined;
      type NativeSignCut = { readonly values: readonly HpsgSign[]; readonly length: number };
      const nativeSnapshots = new WeakMap<ConstraintNode, NativeSignCut>();
      function snapshot(node: ConstraintNode): NativeSignCut | undefined {
        const prior = nativeSnapshots.get(node);
        if (prior) return prior;
        const values = nativeSigns(node);
        if (!values) return;
        const cut = { values, length: values.length };
        nativeSnapshots.set(node, cut);
        return cut;
      }
      function selectedLeaf(proof: NativeDerivation<ConstraintNode>): HpsgSign | false | undefined {
        const choices = snapshot(proof.node);
        if (!choices) return;
        if (proof.node.leaf) return choices.values[0];
        const choice = proof.leafChoice;
        if (choice === undefined || choice >= choices.length) throw new TypeError("Missing native choice in source proof");
        const sign = choices.values[choice];
        return allowedNative(sign) ? sign : false;
      }
      function canDeliver(plan: NativeDerivation<ConstraintNode>, left: HpsgSign, right: HpsgSign): boolean {
        const leftNode = plan.left!.node, rightNode = plan.right!.node;
        // A sealed phrase is a replay leaf, not a native input leaf. It
        // must not bypass the registered admission constraint.
        const nativeLeft = isNativeNode(leftNode) && leftNode !== frozenBody;
        const nativeRight = isNativeNode(rightNode) && rightNode !== frozenBody;
        const source = plan.node.producer!;
        if (!nativeLeft && !nativeRight && right.span.start && source.needsNativeLeft?.(right)) return false;
        return source.admits(left, right);
      }
      function realize(plan: NativeDerivation<ConstraintNode>): HpsgSign | false {
        const native = selectedLeaf(plan);
        if (native !== undefined) return native;
        // A registered native operation belongs to its original Work.
        // Sign replay cannot own its producing or admission reads.
        if (plan.node.producer?.plan.constraint?.nativePayload)
          throw new TypeError("Native payload cannot execute through Sign replay");
        const existing = material.get(plan);
        if (existing !== undefined) return existing;
        const left = realize(plan.left!), right = realize(plan.right!);
        const allowed = left && right && canDeliver(plan, left, right);
        const sign = allowed && left && right && (plan.node.producer!.realize(left, right, nativeAcceptance) ?? false);
        material.set(plan, sign);
        return sign;
      }
      const leaf = (node: ConstraintNode): AgendaOrder | readonly AgendaOrder[] | undefined => {
        const choices = snapshot(node);
        if (!choices) return;
        const original: AgendaOrder[] = [];
        for (let at = 0; at < choices.length; at++) {
          const order = orders.get(choices.values[at])?.created;
          if (!order) throw new TypeError("Unordered native choice in source proof");
          original.push(order);
        }
        return node.leaf ? original[0] : original;
      };
      function observe(proof: NativeDerivation<ConstraintNode>, mother: ConstraintNode) {
        const sign = realize(proof);
        return sign ? (left: boolean) => mother.producer!.port(sign, left) : undefined;
      }
      const sourceRule = (edge: ConstraintEdge) => edge.mother!.producer!.rule;
      const nativeOrder = (node: ConstraintNode, choice: number): AgendaOrder | undefined => {
        const cut = snapshot(node);
        const sign = cut && choice < cut.length ? cut.values[choice] : undefined;
        return sign && orders.get(sign)?.created;
      };
      const edgePosition = (_node: ConstraintNode, edge: ConstraintEdge): number => {
        if (edge.position === undefined)
          throw new TypeError("Original producing edge has no source position");
        return edge.position;
      };
      const observationScope = (node: ConstraintNode) => node.producer!.plan;
      const originalEdgeDomains = (edge: ConstraintEdge) => {
        const inputs = edge.mother!.producer!.inputs(edge);
        if (!inputs) return [];
        if (!inputs.left && !inputs.right) return;
        return [inputs];
      };
      const readDerivations = nativeDerivationReader({
        leaf, nativeOrder, edgePosition, observe, observationScope, originalEdgeDomains,
        ruleIndex: sourceRule, daughters: node => node.edges
      });
      const bySpan = new Map<number, ConstraintNode[]>();
      for (const node of carrierNodes) {
        if (isNativeNode(node)) continue;
        const key = node.start * (limit + 1) + node.end;
        const prior = bySpan.get(key);
        if (prior) prior.push(node);
        else bySpan.set(key, [node]);
      }
      type Plan = NativeDerivation<ConstraintNode>;
      const projectedOrigins = new WeakMap<ConstraintNode, ConstraintNode>();
      const originalNode = (node: ConstraintNode) => projectedOrigins.get(node) ?? node;
      function sameRecipe(a: Plan, b: Plan): boolean {
        if (a === b) return true;
        if (originalNode(a.node) !== originalNode(b.node)) return false;
        if (!a.left || !b.left) return !a.left && !b.left && selectedLeaf(a) === selectedLeaf(b);
        return sameRecipe(a.left, b.left) && sameRecipe(a.right!, b.right!);
      }
      const planRanks = new WeakMap<Plan, { score: number; evidence: number }>();
      function planRank(plan: Plan): { score: number; evidence: number } {
        const prior = planRanks.get(plan);
        if (prior) return prior;
        let value: { score: number; evidence: number };
        const native = selectedLeaf(plan);
        if (native) value = { score: native.score, evidence: evidenceLength(native) };
        else {
          const a = planRank(plan.left!), b = planRank(plan.right!);
          const ranking = plan.node.producer?.ranking;
          value = ranking ? { score: a.score + b.score + ranking.scoreIncrement,
            evidence: a.evidence + b.evidence + ranking.evidenceIncrement } : { score: Infinity, evidence: 0 };
        }
        planRanks.set(plan, value);
        return value;
      }
      function survivesPacking(witness: Plan, parent: AgendaOrder,
        domain: (nodes: readonly ConstraintNode[]) => readonly ConstraintNode[]): boolean {
        if (!witness.left) return true;
        const realized = realize(witness);
        if (!realized || realized.consumedTokenIndices.length !== witness.node.end - witness.node.start) return false;
        const sign: HpsgSign = realized;
        const all = domain(bySpan.get(witness.node.start * (limit + 1) + witness.node.end) ?? []);
        // With equal typed SYNSEM and full coverage, only a stronger score
        // or smaller evidence can replace a live earlier value. Reject even
        // a *possible* earlier dominator. No need to unroll later weak peers.
        // With identical SYNSEM, no alternative has better closure and
        // none can own more than this witnessed full source. A lower-rank
        // derivation cannot preempt it; apply the same bound to its recipe.
        const competitive = (proof: { score: number; evidence: number }, tie: boolean): boolean =>
          proof.score > sign.score || proof.score === sign.score &&
            (proof.evidence < evidenceLength(sign) || tie && proof.evidence === evidenceLength(sign));
        const earlier = all.filter(node => competitive(bound(node), true));
        const stronger = earlier.filter(node => competitive(bound(node), false));
        function unsettled(nodes: readonly ConstraintNode[], until: AgendaOrder, afterWitness: boolean): boolean {
          if (!nodes.length) return false;
          const alternatives = readDerivations(nodes);
          for (;;) {
            const head = alternatives.peek();
            if (!head || compareAgendaOrder(head.order, until) > 0) return false;
            const alternative = alternatives.take()!;
            const before = compareAgendaOrder(alternative.order, witness.order);
            if (afterWitness && before <= 0 || sameRecipe(alternative, witness) ||
                !competitive(planRank(alternative), !afterWitness)) continue;
            const prior = realize(alternative);
            if (!prior || !sameSign(prior, sign)) continue;
            const cmp = compare(prior.type, prior.synsem, prior.consumedTokenIndices.length,
              prior.score, evidenceLength(prior), sign);
            if (cmp > 0 || cmp === 0 && before <= 0) return true;
          }
        }
        if (unsettled(earlier, witness.order, false) || unsettled(stronger, parent, true)) return false;
        return survivesPacking(witness.left, witness.order, domain) &&
          survivesPacking(witness.right!, witness.order, domain);
      }
      const originalDomain = (members: readonly ConstraintNode[]) => members;

      let chosen: NativeDerivation<ConstraintNode> | undefined, selected: HpsgSign | undefined;
      const certifyBody = scope?.certifyBody;
      if (certifyBody) {
        const bodyRoots = nodes.filter(node => !isNativeNode(node) && !isPending?.(node.active) &&
          node.start === scope!.bodyStart && node.end === scope!.bodyEnd);
        const candidates = readDerivations(bodyRoots);
        for (;;) {
          const recipe = candidates.take();
          if (!recipe) return;
          const body = realize(recipe);
          if (!body) continue;
          const next = candidates.peek()?.order;
          if (next && compareAgendaOrder(next, recipe.order) <= 0 || !certifyBody(body) ||
              !survivesPacking(recipe, recipe.order, originalDomain)) return;
          chosen = recipe;
          selected = body;
          break;
        }
      }
      const contains = new Map<ConstraintNode, boolean>();
      function containsBody(node: ConstraintNode): boolean {
        if (node === chosen?.node) return true;
        if (isNativeNode(node) || node.start > scope!.bodyStart! || node.end < scope!.bodyEnd) return false;
        const known = contains.get(node);
        if (known !== undefined) return known;
        const value = node.edges.some(edge => containsBody(edge.left) || containsBody(edge.right));
        contains.set(node, value);
        return value;
      }
      frozenBody = chosen && selected ? { ...chosen.node, nativeChoices: undefined, leaf: selected } : undefined;
      const promoted = new Map<ConstraintNode, ConstraintNode>();
      function projectBody(node: ConstraintNode): ConstraintNode {
        if (node === chosen?.node) return frozenBody!;
        if (!containsBody(node)) return node;
        const previous = promoted.get(node);
        if (previous) return previous;
        const projected = { ...node, edges: node.edges.filter(edge => containsBody(edge.left) || containsBody(edge.right))
          .map(edge => ({ ...edge, left: projectBody(edge.left), right: projectBody(edge.right) })) };
        promoted.set(node, projected);
        return projected;
      }
      if (selected && chosen) orders.set(selected, { created: chosen.order, first: chosen.order });
      const nativeRoots = chosen ? closedRoots.filter(containsBody).map(projectBody) : closedRoots;
      const ordinary = readDerivations(nativeRoots);
      // A signed scope proof supplies a native lexical demand, not an
      // alternative ranking. Try that demand without discarding competitors.
      const witnesses = !chosen && bodyStart === undefined ? scope?.witnesses : undefined;
      const containsWitness = new Map<ConstraintNode, boolean>();
      const witnessSpan = (node: ConstraintNode): boolean =>
        witnesses!.some(sign => sign.span.start === node.start && sign.span.end === node.end);
      // A witness declares a typed source obligation, not a single
      // realization of it. Distinct native readings in that obligation
      // retain their own full score and clinical features.
      const matchesWitness = (leaf: HpsgSign): boolean =>
        witnesses!.some(sign => sign.span.start === leaf.span.start && sign.span.end === leaf.span.end &&
          sign.type === leaf.type && leaf.consumedTokenIndices.length === leaf.span.end - leaf.span.start);
      function witnessed(node: ConstraintNode): boolean {
        const previous = containsWitness.get(node);
        if (previous !== undefined) return previous;
        const choices = snapshot(node);
        let nativeWitness = false;
        if (choices) for (let at = 0; at < choices.length; at++)
          if (matchesWitness(choices.values[at])) { nativeWitness = true; break; }
        const result = choices ? nativeWitness : witnessSpan(node) ||
          node.edges.some(edge => witnessed(edge.left) || witnessed(edge.right));
        containsWitness.set(node, result);
        return result;
      }
      const projected = new Map<ConstraintNode, ConstraintNode>();
      function projectWitness(node: ConstraintNode): ConstraintNode {
        if (!witnessed(node) || witnessSpan(node)) return node;
        const cached = projected.get(node);
        if (cached) return cached;
        const choices = snapshot(node);
        if (choices) {
          const matching: HpsgSign[] = [];
          for (let at = 0; at < choices.length; at++) {
            const sign = choices.values[at];
            if (matchesWitness(sign)) matching.push(sign);
          }
          if (matching.length === choices.length) return node;
          const view = { ...node, leaf: undefined, nativeChoices: Object.freeze(matching), bound: undefined, omitted: undefined };
          projectedOrigins.set(view, originalNode(node));
          projected.set(node, view);
          return view;
        }
        const view = { ...node, bound: undefined, omitted: undefined,
          edges: node.edges.filter(edge => witnessed(edge.left) || witnessed(edge.right))
          .map(edge => ({ ...edge, left: witnessed(edge.left) ? projectWitness(edge.left) : edge.left,
            right: witnessed(edge.right) ? projectWitness(edge.right) : edge.right })) };
        projectedOrigins.set(view, originalNode(node));
        projected.set(node, view);
        return view;
      }
      const witnessRoots = witnesses?.length ? nativeRoots.filter(witnessed).map(projectWitness) : undefined;
      const acceptWitness = (recipe: Plan): boolean => {
        const sign = realize(recipe);
        return !!sign && matchesWitness(sign);
      };
      // A signed demand may seek the maximum-score proof inside its
      // own supported domain. Every other still-licensed result retains
      // its original upper bound in final comparison.
      const optimal = new Map<ConstraintNode, ConstraintNode>();
      function optimalWitness(node: ConstraintNode): ConstraintNode {
        const cached = optimal.get(node);
        if (cached) return cached;
        const upper = bound(node);
        // Maximum-only selection is valid only through exact integer additions.
        // Otherwise preserve this entire subtree, including lower-score ties
        // created by later floating-point additions.
        if (!upper.integral) return node;
        const choices = snapshot(node);
        if (choices) {
          const best: HpsgSign[] = [];
          for (let i = 0; i < choices.length; i++) {
            const sign = choices.values[i];
            if (sign.score === upper.score) best.push(sign);
          }
          if (best.length === choices.length) return node;
          const view = { ...node, leaf: undefined, nativeChoices: Object.freeze(best), bound: undefined, omitted: undefined };
          projectedOrigins.set(view, originalNode(node));
          optimal.set(node, view);
          return view;
        }
        const view = { ...node, edges: node.edges.filter(edge =>
          bound(edge.left).score + bound(edge.right).score + (node.producer?.ranking?.scoreIncrement ?? Infinity) === upper.score)
          .map(edge => ({ ...edge, left: optimalWitness(edge.left), right: optimalWitness(edge.right) })) };
        projectedOrigins.set(view, originalNode(node));
        optimal.set(node, view);
        return view;
      }
      const priority = witnessRoots?.length ? nativeDerivationReader({
        leaf, nativeOrder, edgePosition, observe, observationScope, originalEdgeDomains,
        ruleIndex: sourceRule, daughters: node => node.edges,
        rightPremise(_node, _left, right) { return witnessSpan(right) ? acceptWitness : undefined; }
      })(witnessRoots.map(optimalWitness)) : undefined;
      const recipes = priority ?? ordinary;
      let anyMother = false;
      let observed: HpsgSign | undefined, observedPlan: Plan | undefined;
      const observerDomain = (members: readonly ConstraintNode[]) => members
        .filter(node => node.end <= scope!.bodyEnd || node.start >= scope!.bodyEnd || containsBody(node))
        .map(node => containsBody(node) ? projectBody(node) : node);
      const chooseObserved = selected && scope?.chooseObserved;
      for (;;) {
        const plan = recipes.take();
        if (!plan) {
          if (observed && observedPlan &&
              (!survivesPacking(observedPlan.left!, observedPlan.order, observerDomain) ||
               !survivesPacking(observedPlan.right!, observedPlan.order, observerDomain))) return;
          if (observed) {
            stats.skippedRootDomains += roots.length;
          } else if (immutable && !anyMother && !chosen && !priority) {
            // Every port of the unrestricted closed roots was exhausted.
            // Partial requests still consume their own supported children,
            // but cannot make these same immutable failures productive.
            nativeScopeQuery.failed = new Set(closedRoots);
          }
          return observed;
        }
        const sign = realize(plan);
        if (!sign) continue;
        anyMother = true;
        if (sign.span.start || sign.span.end !== limit || sign.consumedTokenIndices.length !== limit) continue;
        if (selected && chooseObserved) {
          // Only the independent suffix observes this sealed subject. Its
          // real native analyses still compete; none can replace the choice.
          orders.set(sign, { created: plan.order, first: plan.order });
          if (chooseObserved(sign, observed, selected, observeOwnership)) { observed = sign; observedPlan = plan; }
          continue;
        }
        // On a signed priority stream the current event is already a
        // lower bound for every remaining proof. The dominance test
        // accepts equality. Only ordinary demand needs a tie witness.
        const first = priority ? undefined : recipes.peek()?.order;
        if (!priority && first && compareAgendaOrder(first, plan.order) <= 0) return;
        // At equal declared semantic rank, a real signed source witness
        // is a supported representative; speculative chronology is not
        // a requirement across equivalent priority sources.
        const unseen = first;
        orders.set(sign, { created: plan.order, first: plan.order });
        for (const root of closedRoots) {
          const b = bound(root);
          if (!dominatesCandidate(sign, { rule, ...b, ownedSource: rootOwnedSourceBound(root),
              features: rootFeatureBound(root), maximumFeatures, first: unseen ?? plan.order })) return;
        }
        // A priority witness has been built by the actual typed
        // productions and dominates the complete abstract rank bounds.
        // It does not need the retired executor to have scheduled these
        // equal-value aliases in the same order before their parent.
        if (!priority && (!survivesPacking(plan.left!, plan.order, originalDomain) ||
            !survivesPacking(plan.right!, plan.order, originalDomain))) return;
        stats.skippedRootDomains += roots.length;
        return sign;
      }
    }
    let agenda: ReturnType<typeof execute> | undefined;
    const prepare = () => agenda ?? (agenda = execute(preferred));
    const activeAgenda = () => { const current = prepare(); prepareFrontier(); return current; };
    let reader: ReturnType<ReturnType<typeof execute>["fragments"]> | undefined;
    return { output, publishOutput,
      prepare, enrollRoots, advanceSourceBounds, releaseRankEnvelopeCaps,
      closeScopeQueries() { coverScopeQuery.close(); nativeScopeReads.close(); },
      start() { prepare().start(); },
      receive(value: LiveValue) { activeAgenda().receive(value); },
      receiveEdge(edge: ConstraintEdge, arrival?: LiveValue, inputs?: ReadonlySet<InputWake>) {
        activeAgenda().receiveEdge(edge, arrival, inputs);
      },
      discover(node: ConstraintNode) { activeAgenda().discover(node); },
      request(requests: readonly ConstraintRequest[]) { activeAgenda().request(requests); },
      step(work: Work) { return activeAgenda().step(work); },
      resume(node: ConstraintNode | undefined, cursor: Cursor) { activeAgenda().resume(node, cursor); },
      complete(visit: (sign: HpsgSign) => void, dominates: (upper: HpsgUnpackBound) => boolean,
        canStop?: (ownedSourceUpper: number | undefined) => boolean,
        dominatesCandidate?: (sign: HpsgSign, upper: HpsgUnpackBound) => boolean): RootSelection | undefined {
        requestCompleteRoots();
        const cover = dominatesCandidate && coverScopeQuery.read(observe => witnessedCover(observe));
        if (cover && completeInterfaces && dominatesCandidate!(cover.sign, cover.bound) && coverScopeQuery.current()) {
          stats.skippedRootDomains++;
          visit(cover.sign);
          return;
        }
        if (direct && features !== undefined && !closedRoots.length) return;
        const early = dominatesCandidate && nativeScopeReads.read(observe => tryFirstNative(dominatesCandidate, observe));
        if (early) { visit(early); return; }
        const current = activeAgenda();
        let expanded = false;
        return {
          certified: () => current.certified(dominates, canStop),
          advance() {
            if (deferredRanks) {
              appendTiers(Array.from(deferredRanks, scoreRoot));
              deferredRanks = undefined;
            }
            for (let tier = tiers.first(); tier; tier = tiers.first()) {
              const own = tier.own === Infinity ? undefined : tier.own;
              if (dominates({ rule, ownedSource: own, features: tier.feat, maximumFeatures,
                  score: tier.score, evidence: tier.evidence, first: earliestNative! })) break;
              current.expand(tier.pending);
              takeTier(tier);
              for (let next = tiers.first(); next && sameTierRank(tier, next); next = tiers.first()) {
                current.expand(next.pending);
                takeTier(next);
              }
              return true;
            }
            if (expanded) return false;
            expanded = true;
            current.expand(closedRoots);
            return true;
          }
        };
      },
      fragments() {
        requestCompleteRoots(true);
        return reader ??= activeAgenda().fragments();
      }
    };
    }
    }
  }
  for (let index = 0; index < grammar.phraseRules.length; index++) {
    const rule = grammar.phraseRules[index];
    if (stagedRules.has(rule)) families.push(buildFamily(rule, index));
  }
  {
    const starts: ConstraintNode[][] = [], ends: ConstraintNode[][] = [];
    for (const leaf of carrierLeaves) {
      if (!Number.isInteger(leaf.start) || !Number.isInteger(leaf.end) ||
          leaf.start < 0 || leaf.start >= leaf.end || leaf.end > limit)
        throw new TypeError("Native factor leaf must occupy a positive source interval");
      (starts[leaf.start] ??= []).push(leaf);
      (ends[leaf.end] ??= []).push(leaf);
    }
    // Every mixed binary proof tiles the same source with native leaves.
    // Use their union, not a receiving family's incomplete local inventory.
    carrierPaths = completeSpanPaths(limit, starts, ends, contributesPath);
    for (const node of carrierNodes) {
      (boundaryStarts[node.start] ??= []).push(node);
      (boundaryEnds[node.end] ??= []).push(node);
    }
    boundaryThrough = carrierNodes.length;
    requestGraphGoals([{ start: 0, end: limit }]);
    for (const seed of graphSeeds) seed.seed();
    bindNativeSource(deferredLeaves);
    nativeReady = true;
    drainCarrier();
  }




  function boundaryState(boundary: number, neighborsOnLeft: boolean): BoundaryState {
    const states = boundaryStates[neighborsOnLeft ? 0 : 1];
    let state = states.get(boundary);
    if (!state) {
      state = { boundary, neighborsOnLeft, through: 0, requested: false };
      states.set(boundary, state);
      pendingBoundaryScans.add(state);
    }
    return state;
  }
  function advanceBoundaries() {
    const arrivals: ConstraintNode[] = [], needed = new Set<ConstraintNode>();
    for (; boundaryThrough < carrierNodes.length; boundaryThrough++) {
      const node = carrierNodes[boundaryThrough];
      (boundaryStarts[node.start] ??= []).push(node);
      (boundaryEnds[node.end] ??= []).push(node);
      if (exactBoundary) {
        const key = node.start * (limit + 1) + node.end;
        let row = exactBoundary.get(key);
        if (!row) exactBoundary.set(key, row = []);
        row.push({ node, at: boundaryThrough, far: node.end });
      }
      arrivals.push(node);
      if (!isNativeNode(node)) continue;
      if (fragmentsOpen) {
        const state = boundaryState(node.start, false);
        if (!state.requested) { state.requested = true; pendingBoundaryRequests.add(state); }
      }
      const right = boundaryStates[1].get(node.start), left = boundaryStates[0].get(node.end);
      if (right) pendingBoundaryScans.add(right);
      if (left) pendingBoundaryScans.add(left);
    }
    if (arrivals.length || newCompleteStarts.length || newCompleteEnds.length)
      requestGraphGoals([], false, arrivals);
    if (!arrivals.length && !pendingBoundaryScans.size && !pendingBoundaryRequests.size) return;
    for (const state of pendingBoundaryScans) {
      pendingBoundaryScans.delete(state);
      const rows = (state.neighborsOnLeft ? boundaryEnds : boundaryStarts)[state.boundary] ?? [];
      while (state.through < rows.length) {
        const node = rows[state.through++];
        stats.boundaryInputVisits++;
        if (!isNativeNode(node)) continue;
        stats.boundaryNativeVisits++;
        needed.add(node);
        // The far endpoint shares the same original posting cursor with
        // every overlapping request. No transitive extent/set is copied.
        boundaryState(state.neighborsOnLeft ? node.start : node.end, state.neighborsOnLeft);
      }
    }
    const roots: { start: number; end: number; neighborsOnLeft: boolean }[] = [];
    for (const state of pendingBoundaryRequests) roots.push(state.neighborsOnLeft
      ? { start: 0, end: state.boundary, neighborsOnLeft: true }
      : { start: state.boundary, end: limit, neighborsOnLeft: false });
    pendingBoundaryRequests.clear();
    // These are the caller's original open intervals. A grant fixes its
    // start OR end; only actual source deductions supply every split.
    requestGraphGoals(roots, true, arrivals);
    if (needed.size) for (const seed of graphSeeds) seed.boundary(needed);
  }
  function prepareBoundary(boundary: number, neighborsOnLeft: boolean): Iterable<ConstraintNode> {
    if (!Number.isInteger(boundary) || boundary < 0 || boundary > limit)
      throw new RangeError("Source boundary must lie in the original interval");
    const state = boundaryState(boundary, neighborsOnLeft);
    if (!state.requested) {
      state.requested = true;
      pendingBoundaryRequests.add(state);
    }
    drainCarrier(true);
    requireInterfaces();
    const rows = (neighborsOnLeft ? boundaryEnds : boundaryStarts)[boundary] ?? [];
    const through = rows.length;
    return { *[Symbol.iterator]() { for (let index = 0; index < through; index++) yield rows[index]; } };
  }
  interface OrdinaryQuery {
    readonly query: ReturnType<typeof constraintCurrentQuery>;
    readonly sources: WeakMap<ConstraintQueryRow, ConstraintSourceHandle | null>;
    readonly observers: Set<(node: ConstraintNode, row: ConstraintQueryRow) => void>;
  }
  const ordinaryQueries = new Map<CompiledDaughterPlan, OrdinaryQuery>();
  function ordinaryQuery(plan: CompiledDaughterPlan): OrdinaryQuery {
    let relation = ordinaryQueries.get(plan);
    if (relation) return relation;
    const observers = new Set<(node: ConstraintNode, row: ConstraintQueryRow) => void>();
    const query = constraintCurrentQuery(plan, (node, row, kind) => {
      if (kind === "interface") for (const observe of observers) observe(node, row);
    }, node => notifyCarrier(node));
    relation = { query, sources: new WeakMap(), observers };
    ordinaryQueries.set(plan, relation);
    graphFeeds.push(node => query.sourceEdge(node));
    return relation;
  }
  function ordinaryRow(relation: OrdinaryQuery, row: ConstraintQueryRow): ConstraintSourceHandle | undefined {
    const known = relation.sources.get(row);
    if (known !== undefined) return known ?? undefined;
    const node = row.node, query = relation.query;
    if (isNativeNode(node)) {
      if (query.project(row) === undefined) {
        relation.sources.set(row, null);
        return;
      }
      const source = query.source(node, [row]);
      relation.sources.set(row, source);
      return source;
    }
    // Query I can be shared by different original producing interfaces.
    // Keep only the original edges that this receiving operation admits.
    const source = query.group(query.source(node, [row]), "ordinary");
    relation.sources.set(row, source);
    const seen = new WeakSet<ConstraintEdge>();
    const include = (edge?: ConstraintEdge) => {
      if (!edge || seen.has(edge)) return;
      seen.add(edge);
      stats.ordinaryProjectedEdges++;
      if (query.project(row, edge) === undefined) stats.ordinaryExcludedEdges++;
      else source.include(edge);
    };
    (row.supportReaders ??= new Set()).add(include);
    for (const edge of row.arms.keys()) include(edge);
    return source;
  }

  function receiveOrdinary<TRequest extends ForestOrdinaryRequest<TContext>>(
    requests: readonly TRequest[], receive: (request: TRequest, source: HpsgSign) => void
  ): ForestSourceReader {
    interface Scope {
      readonly request: TRequest;
      readonly relation: OrdinaryQuery;
      readonly nodes: WeakSet<ConstraintNode>;
      readonly sources: Map<object, Source>;
      seen?: WeakSet<HpsgSign>;
      reader?: SourceReader;
    }
    interface Source {
      readonly scope: Scope;
      readonly handle: ConstraintSourceHandle;
      readonly ready: () => void;
      stop?: () => void;
      cut?: ConstraintQueryDomain;
      request?: ConstraintRequest;
    }
    const starting = new Map<number, Set<Scope>>(), ending = new Map<number, Set<Scope>>();
    const pending = new Set<Source>(), unsubscribe = new Set<() => void>();
    type SourceReader = ReturnType<typeof requestSources>;
    const readers = new Set<Scope>();
    let currentScope: Scope | undefined;
    const observed = new Set<OrdinaryQuery>();
    let active = true, flushing = false, requestThrough = 0;

    function closeScope(scope: Scope) {
      scope.reader?.close();
      readers.delete(scope);
      if (currentScope === scope) currentScope = readers.values().next().value;
      const index = scope.request.neighborsOnLeft ? ending : starting;
      const at = index.get(scope.request.boundary);
      at?.delete(scope);
      if (at && !at.size) index.delete(scope.request.boundary);
      for (const source of scope.sources.values()) {
        pending.delete(source);
        if (source.stop) { unsubscribe.delete(source.stop); source.stop(); }
      }
      scope.sources.clear();
    }
    function liveReader(): SourceReader | undefined {
      while (currentScope && !currentScope.request.live()) closeScope(currentScope);
      return currentScope?.reader;
    }
    function addRow(scope: Scope, row: ConstraintQueryRow) {
      if (!active) return;
      if (!scope.request.live()) { closeScope(scope); return; }
      const handle = ordinaryRow(scope.relation, row);
      if (!handle || scope.sources.has(handle.scope)) return;
      const source: Source = { scope, handle, ready: () => {
        if (!active) return;
        if (scope.request.live()) pending.add(source);
        else closeScope(scope);
      } };
      scope.sources.set(handle.scope, source);
      source.stop = handle.onChange(source.ready);
      unsubscribe.add(source.stop);
      pending.add(source);
      stats.ordinaryQueryRows++;
    }
    function addNode(scope: Scope, node: ConstraintNode) {
      if (!active) return;
      if (!scope.request.live()) { closeScope(scope); return; }
      if (scope.nodes.has(node)) return;
      const source = scope.request.current.span, onLeft = scope.request.neighborsOnLeft;
      const sealed = admits?.sealed;
      if (sealed && (onLeft ? node.end === source.start : source.end === node.start)) {
        const start = onLeft ? node.start : source.start, end = onLeft ? source.end : node.end;
        const split = onLeft ? node.end : source.end;
        // The same registered span/split proof gates the original staged
        // edges. An ordinary reader of such an edge cannot use another
        // source before it projects that source or subscribes to its proof.
        if (!sealed.admits(start, end) ||
            sealed.admitsOperation?.(scope.request.rule, start, split, end) === false) return;
        const splits = sealed.splits?.(start, end);
        if (splits && splits.indexOf(split) < 0) return;
      }
      // Already published native chart operands use their ordinary posting.
      // A withheld native source still needs its original source request.
      if (isNativeNode(node) && !node.nativeDeferred) return;
      if (!isNativeNode(node)) {
        const primary = scope.request.plan.equations[0];
        const term = primary.constructedTerm?.(node.producer!.plan.constraint!.production, node.active, onLeft);
        if (term !== undefined) {
          const operand = scope.request.current;
          const other = onLeft ? primary.right(operand) : primary.left(operand);
          if (other !== undefined && !(onLeft ? primary.admits(term, other) : primary.admits(other, term))) return;
        }
      }
      scope.nodes.add(node);
      stats.ordinarySourceNodes++;
      for (const row of scope.relation.query.rows(node).rows) addRow(scope, row);
    }
    function each(node: ConstraintNode, visit: (scope: Scope) => void) {
      for (const scope of starting.get(node.start) ?? []) visit(scope);
      for (const scope of ending.get(node.end) ?? []) visit(scope);
    }
    function arrival(node: ConstraintNode) {
      if (active) each(node, scope => addNode(scope, node));
    }
    graphFeeds.push(arrival);
    // The original chart appends requests to this list. A retained forest
    // consumes each registration once; source handles report later changes.
    function appendRequests() {
      for (; requestThrough < requests.length; requestThrough++) {
        const request = requests[requestThrough];
        if (!request.live() || !request.plan.currentQuery) continue;
        const relation = ordinaryQuery(request.plan);
        const scope: Scope = { request, relation, nodes: new WeakSet(), sources: new Map() };
        const index = request.neighborsOnLeft ? ending : starting;
        let at = index.get(request.boundary);
        if (!at) index.set(request.boundary, at = new Set());
        at.add(scope);
        stats.ordinaryRequests++;
        if (!observed.has(relation)) {
          observed.add(relation);
          const observe = (node: ConstraintNode, row: ConstraintQueryRow) => each(node, scope => {
            if (scope.relation === relation && scope.nodes.has(node)) addRow(scope, row);
          });
          relation.observers.add(observe);
          unsubscribe.add(() => relation.observers.delete(observe));
        }
        for (const node of prepareBoundary(request.boundary, request.neighborsOnLeft)) addNode(scope, node);
      }
    }

    function flush() {
      if (!active || flushing) return;
      flushing = true;
      try {
        appendRequests();
        drainCarrier();
        while (pending.size) {
          const batches = new Map<Scope, { sources: Source[]; requests: ConstraintRequest[] }>();
          for (const source of pending) {
            pending.delete(source);
            if (!source.scope.request.live()) { closeScope(source.scope); continue; }
            if (!source.handle.whenNonempty(source.ready)) continue;
            const cut = source.handle.snapshot();
            let batch = batches.get(source.scope);
            if (!batch) batches.set(source.scope, batch = { sources: [], requests: [] });
            // An actual proof wake may retain this same captured cut.
            // Its reader will refresh only the notified native cursor.
            if (source.cut === cut) continue;
            source.cut = cut;
            batch.sources.push(source);
            batch.requests.push({ node: source.handle.node, domain: cut });
            stats.ordinarySourceCuts++;
          }
          for (const [scope, batch] of batches) {
            if (!scope.request.live()) { closeScope(scope); continue; }
            if (!batch.requests.length) continue;
            if (!scope.reader) {
              // Register the retained reader before its first original value
              // can synchronously close this ordinary consumer.
              scope.reader = requestSources([], sign => {
                if (!active) return;
                if (!scope.request.live()) { closeScope(scope); return; }
                const seen = scope.seen ??= new WeakSet();
                if (seen.has(sign)) return;
                seen.add(sign);
                stats.ordinaryDeliveries++;
                receive(scope.request, sign);
                if (active && !scope.request.live()) closeScope(scope);
              }, request => {
                const source = request.domain && scope.sources.get(request.domain.scope);
                if (active && source) pending.add(source);
              });
              readers.add(scope);
            }
            const updates: { previous?: ConstraintRequest; request: ConstraintRequest }[] = [];
            for (let index = 0; index < batch.sources.length; index++) {
              updates.push({ previous: batch.sources[index].request, request: batch.requests[index] });
            }
            // This actual source activation supplies the frontier driver.
            // Other retained heads keep their own source notifications.
            currentScope = scope;
            scope.reader.advance(updates);
            if (!active) return;
            for (let index = 0; index < batch.sources.length; index++)
              batch.sources[index].request = batch.requests[index];
          }
          drainCarrier();
          for (const scope of batches.keys()) scope.reader?.refresh();
        }
      } finally { flushing = false; }
    }
    function closeSources() {
      for (const scope of readers) closeScope(scope);
      readers.clear();
      currentScope = undefined;
    }
    const reader: ForestSourceReader = {
      peek() { flush(); return liveReader()?.peek(); },
      take() { flush(); return liveReader()?.take() ?? false; },
      close() {
        if (!active) return;
        active = false;
        closeSources();
        for (const stop of unsubscribe) stop();
        unsubscribe.clear();
        pending.clear();
        starting.clear(); ending.clear();
        const at = graphFeeds.indexOf(arrival);
        if (at >= 0) graphFeeds.splice(at, 1);
      }
    };
    flush();
    return reader;
  }

  // Continue the original native readers for already demanded graph.
  function readKnownFragments(canStop?: (upper: number) => boolean,
    publish?: (slots: HpsgSign[], index: number) => void) {
    if (scopePending || pendingNative.size || carrierThrough < carrierPending.length) drainCarrier();
    requireInterfaces();
    if (publish) for (const family of families) {
      const slots = family.publishOutput();
      for (let i = 0; i < slots.length; i++) publish(slots, i);
    }
    const readers = families.map(family => family.fragments());
    const components = carrierComponents ?? (carrierComponents =
      fragmentComponents(carrierLeaves, limit, key => { stats[key]++; }));
    function nextGoal(): { start: number; upper: number } | undefined {
      if (fragmentsOpen) return;
      for (;;) {
        const next = components.peekGoal();
        if (!next || !boundaryStates[1].get(next.start)?.requested) return next;
        components.takeGoal();
      }
    }
    for (;;) {
      // A retained native source can queue new original Work after every
      // fragment key was read. Its existing frontier is still bounded by
      // this source interval, even when there is no new graph key to visit.
      // Inspect queued state without resuming another native pairing
      // cursor before the actual consumer has accepted this frontier.
      const unfinished = queue.length > 0 || deferredContinuations.length > 0 || cursorReleases.length > 0;
      let known = 0;
      for (const reader of readers) known = Math.max(known, reader.upper);
      const goal = nextGoal(), upper = Math.max(known, goal?.upper ?? 0);
      if (!upper && !unfinished) return;
      // A witness may rule out unopened keys while retained source Work
      // can still produce a wider result. Preserve both original bounds.
      const skipKeys = !upper || Boolean(canStop?.(upper));
      if (skipKeys && (!unfinished || upper === limit || canStop?.(limit))) {
        // Count the original source starts left pending before any graph
        // key exists; do not relabel them as skipped constructed keys.
        if (!fragmentsOpen) stats.skippedFragmentGoals += components.pendingGoals();
        for (const reader of readers) reader.pending();
        return;
      }
      // A source at the tied width can supply the very parent whose
      // support bounds must classify these native leaves.
      if (!skipKeys && goal && goal.upper >= known) {
        const start = components.takeGoal()!;
        stats.fragmentGoalActivations++;
        // This original start asks the same native prefix query as an
        // ordinary boundary. Actual source endpoints supply every split.
        prepareBoundary(start, false);
        continue;
      }
      if (!skipKeys) for (const reader of readers) if (reader.upper === upper) reader.read();
      requireInterfaces();
      const held = deferredContinuations[0];
      if (held || hasWork()) {
        let value: LiveValue | undefined;
        if (held && (!hasWork() || compareAgendaOrder(held.order, firstWork()!.order) < 0)) {
          stats.releasedContinuations++;
          value = stepWork(pop(deferredContinuations));
        } else value = stepWork();
        if (value && value.slot >= 0 && publish) value.node.producer!.publishFragment(value, publish);
      }
    }
  }
  function readLocalOperands(intervals: readonly { start: number; end: number }[],
    publish: (sign: HpsgSign) => void): void {
    drainCarrier();
    requestGraphGoals(intervals, true);
    drainCarrier(true);
    requireInterfaces();
    const requests: ConstraintRequest[] = [];
    for (const span of intervals) for (const node of boundaryStarts[span.start] ?? []) {
      if (node.end === span.end && !isNativeNode(node)) requests.push({ node });
    }
    if (!requests.length) return;
    const reader = requestSources(requests, publish);
    try { while (reader.take()) { /* original ordered Work */ } }
    finally { reader.close(); }
  }

  return { nativeChanged, bindNativeSource, prepareBoundary, requestSources, readLocalOperands, ordinary: receiveOrdinary, get stats() { return stats; }, get completeInterfaces() { return completeInterfaces; }, get replaceBlocked() { return replaceBlocked; }, get extendClosed() { return extendClosed; }, get closedThrough() { return through; }, get output() {
      requireInterfaces();
      if (families.length === 1) return families[0].publishOutput();
      const values: HpsgSign[] = [];
      for (const family of families) for (const sign of family.publishOutput()) values.push(sign);
      return values;
    },
    reopen(nextContext: TContext, nextGrammar: HpsgGrammar<TContext>,
      nextRules: ReadonlySet<HpsgPhraseRule<TContext>>, nextNative: HpsgSign[], nextLimit: number,
      nextCompare: CompareDerivation, nextOrders: WeakMap<HpsgSign, SignAgendaOrder>,
      nextProjectRootRanks = false, nextAdmits?: ForestSpanAdmission,
      nextDeferred?: DeferredLeaves, nextRelations?: ForestDaughterRelations<TContext>,
      nextEnvelope?: ForestRankEnvelope<TContext>, nextCurrentPair?: ConstraintPairAdmission<TContext>): boolean {
      if (nextContext !== context || nextGrammar !== grammar || nextLimit !== limit ||
          nextAdmits?.sealed?.association !== admits?.sealed?.association ||
          nextCompare !== compare || nextOrders !== orders || !completeInterfaces ||
          nextRules.size !== graphRules.length || graphRules.some(rule => !nextRules.has(rule)) ||
          carrierPending.length) return false;
      if (!rankEnvelope) {
        if (nextEnvelope) throw new TypeError("Missing original native rank-receipt introduction delta");
      } else {
        const receipt = rankEnvelope.receipt;
        if (!receipt?.source) throw new TypeError("Missing original native rank-receipt owner");
        if (nextEnvelope && (nextEnvelope.rule !== rankEnvelope.rule ||
            nextEnvelope.receipt.original !== receipt.original || nextEnvelope.receipt.source !== receipt.source))
          throw new TypeError("Missing original native rank-receipt replacement delta");
        const current = receipt.source.provisional;
        if (current !== undefined && current !== receipt.original)
          throw new TypeError("Missing original native rank-receipt replacement delta");
        if (current !== undefined && !nextEnvelope)
          throw new TypeError("Missing original native rank-receipt selection source");
      }
      bindNativeSource(nextDeferred);
      if ((admits || nextAdmits) && (!currentPair?.observeSpan || nextCurrentPair !== currentPair))
        throw new TypeError("Missing original staged-span source observation");
      currentPair?.bindSpan?.(nextAdmits);
      // Reuse the original goal proof only while the actual bound role
      // answers still agree. No source/function identity certifies them.
      if (!sameGoalBounds(readGoalBounds())) return false;
      for (const family of families) if (!family.canReopen(nextNative, nextRelations)) return false;
      native = nextNative;
      projectRootRanks = nextProjectRootRanks;
      admits = nextAdmits;
      const replacedAdmission = currentPair !== nextCurrentPair;
      if (replacedAdmission) for (const family of families) family.closeScopeQueries();
      currentPair = nextCurrentPair;
      for (const family of families) family.bindRankEnvelope(nextEnvelope);
      stats = newStats();
      stats.topologyReuses++;
      // Changing admission does not recreate the source, its Work or any
      // ordinary attachment. An actual callback replacement invalidates
      // its dependents; native read notifications renew their exact Work.
      for (const work of replacedAdmission ? admissionWork : ordinaryAdmissionWork) {
        if (replacedAdmission) {
          work.observation?.close();
          work.observation = undefined;
          ordinaryAdmissionWork.delete(work);
        }
        renewWork(work);
      }
      extendClosed = replaceBlocked = undefined;
      consumeNativeChanges(true);
      drainCarrier();
      return true;
    },
    selectComplete(visit: (sign: HpsgSign) => void, dominates: (upper: HpsgUnpackBound) => boolean,
        canStop?: (ownedSourceUpper: number | undefined) => boolean,
      dominatesCandidate?: (sign: HpsgSign, upper: HpsgUnpackBound) => boolean) {
      drainCarrier();
      requireInterfaces();
      const selections: RootSelection[] = [];
      for (const family of families) {
        const selection = family.complete(visit, dominates,
          upper => families.length === 1 && Boolean(canStop?.(upper)),
          families.length === 1 ? dominatesCandidate : undefined);
        if (selection) selections.push(selection);
      }
      let check = true;
      for (;;) {
        if (check) {
          let complete = true;
          for (const selection of selections) if (!selection.certified()) { complete = false; break; }
          if (complete) return;
          check = false;
        }
        if (hasWork()) {
          const value = stepWork();
          if (value && value.node.start === 0 && value.node.end === limit) {
            requireInterfaces();
            visit(operandSign(value)); check = true;
          }
          continue;
        }
        let expanded = false;
        for (const selection of selections) if (!selection.certified() && selection.advance()) expanded = true;
        if (!expanded) return;
        check = true;
      }
    },
    selectFragments: readKnownFragments,
    all() { openCarrierFragments(); readKnownFragments(); }
  };
}
