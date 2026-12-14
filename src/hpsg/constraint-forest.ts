import { evidenceLength } from "./evidence-history";
import { nativeDerivationReader, releaseBound, visitNativeSuccessor, type NativeDerivation } from "./agenda-derivations";
import { compareAgendaOrder, pairAgendaOrder, type AgendaOrder, type SignAgendaOrder } from "./agenda-order";
import { NativeDemandLedger, NativePostingOrder, type PostingPairs } from "./native-demand";
import { compileDaughterPlan, DaughterRelationIndex, type CompiledDaughterPlan, type DaughterFactor, retireDaughter } from "./daughter-relation";
import type { HpsgActiveConstraint, HpsgSourceBoundProof, HpsgGrammar, HpsgMotherAcceptance, HpsgPhraseRule, HpsgSign, HpsgSynsem, HpsgType } from "./signature";
import type { DeferredLeaves } from "./daughter-demand";
import { NativePacking } from "./native-relation-admission";
import { equalFeatureGraphs, HPSG_TYPE_SYSTEM, type HpsgFeatureValue } from "./type-system";

/** Exact deductions shared by consecutive selections within one chart.
 * New supports can remove a daughter or change its priority. A stored
 * mother still needs both live daughters and fresh admission in this pass. */
interface DeductionWave { size: number; unchanged?: () => boolean }
interface StableDeduction {
  left: HpsgSign; right: HpsgSign;
  visit?: { wave: object; at: number; order: AgendaOrder };
  mother: HpsgSign | ((accept: HpsgMotherAcceptance) => HpsgSign | undefined);
}
export type ForestDeductions<TContext> = Map<HpsgPhraseRule<TContext>, {
  plan: CompiledDaughterPlan;
  wave?: DeductionWave;
  failures?: FailedPairs;
  actual: WeakMap<object, false | StableDeduction>;
  inventory?: { features: number; leaves: WeakMap<HpsgSign, StructuralTerm> };
  hashes?: NativePacking;
}>;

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

/** The issuing chart's current domain and outside predicates. A refusal
 * belongs to this live request, never to the pure deduction table. */
export interface ConstraintPairAdmission<TContext> {
  (rule: HpsgPhraseRule<TContext>, left: HpsgSign, right: HpsgSign, accept: HpsgMotherAcceptance): boolean;
  /** A source-owned proof for every pair of this rule, including refusals.
   * Missing or invalidated proofs retain the current checks and full query. */
  unchanged?(rule: HpsgPhraseRule<TContext>): (() => boolean) | undefined;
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
  leftQuery?: ConstraintQueryRow; rightQuery?: ConstraintQueryRow;
  mother?: ConstraintNode; nextLeft?: ConstraintEdge; nextRight?: ConstraintEdge;
}
/** The actual production owns construction, rank and consumer observations.
 * A receiving interface never replaces the correlated source daughters. */
export interface ConstraintProducer {
  readonly plan: CompiledDaughterPlan;
  readonly rule: number;
  readonly ranking?: { scoreIncrement: number; evidenceIncrement: number };
  readonly delivery: DaughterRelationIndex<Operand>;
  readonly output: HpsgSign[];
  receive(value: LiveValue, incidence?: ConstraintIncidence): void;
  receiveEdge(edge: ConstraintEdge): void;
  discover(node: ConstraintNode): void;
  request(nodes: ConstraintNode[]): void;
  step(work: Work): LiveValue | undefined;
  resume(node: ConstraintNode | undefined, cursor: Cursor): void;
  readonly previous?: DeductionWave;
  readonly failures?: FailedPairs;
  readonly deferMother?: HpsgMotherAcceptance["deferMother"];
  prior(left: HpsgSign, right: HpsgSign): false | StableDeduction | undefined;
  continues(sign: HpsgSign, left: HpsgSign, right: HpsgSign): boolean;
  admits(left: HpsgSign, right: HpsgSign): boolean;
  port(sign: HpsgSign, left: boolean): object;
  needsNativeLeft?(right: HpsgSign): boolean;
  realize(left: HpsgSign, right: HpsgSign, accept: HpsgMotherAcceptance,
    pendingAccept?: { called: boolean }, order?: AgendaOrder, replay?: boolean): HpsgSign | undefined;
}
export interface ConstraintNode {
  id: number; start: number; end: number; active: HpsgActiveConstraint;
  /** Every native support in original source order. A reader captures this immutable array. */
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
  readonly native: Map<number, object | null>;
  readonly arms: Map<ConstraintEdge, ConstraintQueryArm[]>;
  supportReaders?: Set<(edge?: ConstraintEdge) => void>;
}
export interface ConstraintQueryArm {
  readonly edge: ConstraintEdge;
  readonly left: ConstraintQueryRow;
  readonly right: ConstraintQueryRow;
}
/** Structural specialization of the ordered reader's original-source domain.
 * Each child pair is correlated and retains the original producing edge. */
export interface ConstraintQueryDomain {
  readonly node: ConstraintNode;
  /** Existing original-node/query-conjunction slot, stable across snapshots. */
  readonly scope: object;
  leafChoices(): readonly number[];
  originalEdges(): Iterable<ConstraintEdge>;
  daughters(edge: ConstraintEdge): Iterable<{
    left: ConstraintQueryDomain; right: ConstraintQueryDomain;
  }>;
}
interface QueryDomainPair {
  readonly left: ConstraintQueryDomain;
  readonly right: ConstraintQueryDomain;
}
interface QueryDomainEntry {
  readonly left: QueryJointFact;
  readonly right: QueryJointFact;
  readonly versions: { revision: number; pair: QueryDomainPair }[];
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
interface QueryDomainSlot {
  readonly fact: QueryJointFact;
  current?: ConstraintQueryDomain;
  native?: readonly number[];
  dirty: boolean;
  revision: number;
  readonly pending: Set<ConstraintEdge>;
  readonly buckets: Map<ConstraintEdge, QueryDomainBucket>;
  readonly eligible: ConstraintEdge[];
  readonly parents: Set<() => void>;
  invalidate(edge?: ConstraintEdge): void;
}
type QueryObligation = "plain" | "required";
interface QueryPartition {
  readonly node: ConstraintNode;
  readonly identity: number;
  queryReady: boolean;
  sourceThrough: number;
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
  leftThrough: number;
  rightThrough: number;
  pending: boolean;
  retry: Set<QueryPairState>;
}
interface QueryPairState {
  readonly state: QueryEdgeState;
  readonly left: ConstraintQueryRow;
  readonly right: ConstraintQueryRow;
  delivered: boolean;
}
interface QueryJointPair {
  readonly left: QueryJointFact;
  readonly right: QueryJointFact;
  readonly invalidate: () => void;
}
interface QueryJointEdge {
  readonly through: number[];
  readonly pending: Set<QueryJointPair>;
  readonly pairs: Map<QueryJointFact, Map<QueryJointFact, QueryJointPair>>;
}
interface QueryJointFact {
  readonly node: ConstraintNode;
  readonly obligation?: QueryObligation;
  readonly rows: readonly ConstraintQueryRow[];
  readonly compatible: boolean;
  readonly waiters: Set<QueryPairState>;
  readonly pending: Set<ConstraintEdge>;
  readonly edges: Map<ConstraintEdge, QueryJointEdge>;
  readonly readers: Set<() => void>;
  readonly snapshots: Set<() => void>;
  invalidate(edge?: ConstraintEdge): void;
  valid: boolean;
  value: boolean;
}

/** Refine only demanded source expressions using the receiving plan's
 * declared pure query. Closed payload alternatives do not enter its joins.
 * Source-edge notifications and new query-I rows advance affected incidences;
 * adding another D arm to an existing row does not repeat a pure equation. */
export function constraintCurrentQuery(plan: CompiledDaughterPlan,
  changed?: (node: ConstraintNode, row: ConstraintQueryRow, kind: "interface" | "support") => void) {
  const query = plan.currentQuery!;
  const partitions = new WeakMap<ConstraintNode, QueryPartition>();
  const native = new WeakMap<HpsgSign, { current: object; active: HpsgActiveConstraint } | null>();
  const terms = new Map<string, Map<string, StructuralTerm>>();
  const deductions = new WeakMap<object, Map<string,
    WeakMap<StructuralTerm, WeakMap<StructuralTerm, StructuralTerm | false | null>>>>();
  const pending: QueryEdgeState[] = [];
  let through = 0;
  const notifications = new Map<ConstraintQueryRow, "interface" | "support">();
  let draining = false;
  const stats = { native: 0, pairs: 0, rows: 0, arms: 0, sourceEdges: 0, witnesses: 0, transfers: 0,
    jointFacts: 0, jointRows: 0, jointArms: 0, jointArmVisits: 0, jointEdgeVisits: 0,
    domainSnapshots: 0, domainPairs: 0, domainEdgeVisits: 0, domainArmVisits: 0, domainOutputPairs: 0 };
  const jointIds = new WeakMap<ConstraintQueryRow, number>();
  const jointFacts = new Map<string, QueryJointFact>();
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
  function invalidate(fact: QueryJointFact, edge?: ConstraintEdge) {
    // Existence is monotone within this original immutable source epoch.
    // Failed conjunctions retain progress on every unaffected original edge.
    if (fact.value || !fact.compatible) return;
    if (edge) fact.pending.add(edge);
    if (!fact.valid) return;
    fact.valid = false;
    for (const notify of fact.snapshots) notify();
    for (const notify of fact.readers) notify();
    for (const pair of fact.waiters) {
      if (pair.delivered) continue;
      pair.state.retry.add(pair); schedule(pair.state);
    }
  }
  function supportChanged(value: ConstraintQueryRow, kind: "interface" | "support", edge?: ConstraintEdge) {
    if (!notifications.has(value) || kind === "interface") notifications.set(value, kind);
    if (value.supportReaders) for (const invalidate of value.supportReaders) invalidate(edge);
  }
  function row(partition: QueryPartition, value: StructuralTerm | null) {
    let result = value ? partition.keys.get(value.active.key) : partition.unknown;
    if (result) return result;
    result = { node: partition.node, active: value?.active, term: value ?? undefined, query,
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
    if (!active) return null;
    const producer = descriptor(edge.mother!);
    let source = deductions.get(producer);
    if (!source) deductions.set(producer, source = new Map());
    const key = edge.left.start + ":" + edge.left.end + ":" + edge.right.end + ":" + active.key;
    let pairs = source.get(key);
    if (!pairs) source.set(key, pairs = new WeakMap());
    let rights = pairs.get(left);
    if (!rights) pairs.set(left, rights = new WeakMap());
    const known = rights.get(right);
    if (known !== undefined) return known;
    stats.pairs++;
    const result = query.compose(producer, active, left.active, right.active,
      edge.left.start, edge.left.end, edge.right.end);
    const value = result === null ? null : result === undefined ? false :
      term(result, edge.left.start, edge.right.end);
    rights.set(right, value);
    return value;
  }
  function addEdge(owner: QueryPartition, edge: ConstraintEdge) {
    const left = ensure(edge.left), right = ensure(edge.right);
    const state: QueryEdgeState = { owner, edge, left, right,
      leftThrough: 0, rightThrough: 0, pending: false, retry: new Set() };
    left.dependents.push(state); right.dependents.push(state);
    schedule(state); stats.sourceEdges++;
  }
  function sourcePartition(node: ConstraintNode): QueryPartition {
    let partition = partitions.get(node);
    if (!partition) {
      partition = { node, identity: nextPartitionId++, queryReady: false,
        sourceThrough: node.edges.length, sourceFacts: new Set(), sourceDomains: new Set(),
        rows: [], keys: new Map(), dependents: [], through: 0,
        get unresolved() { return this.unknown !== undefined; } };
      partitions.set(node, partition);
    }
    return partition;
  }
  function advanceSource(partition: QueryPartition) {
    for (; partition.sourceThrough < partition.node.edges.length; partition.sourceThrough++) {
      const edge = partition.node.edges[partition.sourceThrough];
      for (const fact of partition.sourceFacts) fact.invalidate(edge);
      for (const slot of partition.sourceDomains) slot.invalidate(edge);
    }
  }
  function ensure(node: ConstraintNode): QueryPartition {
    const partition = sourcePartition(node);
    advanceSource(partition);
    if (!partition.queryReady) {
      partition.queryReady = true;
      const choices = node.nativeChoices ?? (node.leaf ? [node.leaf] : undefined);
      if (choices) for (let i = 0; i < choices.length; i++) {
        const sign = choices[i];
        let value = native.get(sign);
        if (value === undefined) {
          stats.native++;
          const current = query.native(sign);
          const active = current === null ? null : query.classify(current);
          value = current === null || active === null ? null : { current, active };
          native.set(sign, value);
        }
        const target = row(partition, value === null ? null : term(value.active, node.start, node.end));
        target.native.set(i, value === null ? null : value.current);
        supportChanged(target, "support");
      }
    }
    for (; partition.through < node.edges.length; partition.through++)
      addEdge(partition, node.edges[partition.through]);
    return partition;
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
    const arms: ConstraintQueryArm[][] = [], before: number[] = [];
    let available = true;
    for (let i = 0; i < rows.length; i++) {
      const values = rows[i].arms.get(edge) ?? [];
      arms.push(values); before.push(through[i] ?? 0); through[i] = values.length;
      if (!values.length) available = false;
    }
    if (!available) return false;
    for (let pivot = 0; pivot < arms.length; pivot++) {
      if (before[pivot] === arms[pivot].length) continue;
      const at: number[] = [], limit: number[] = [];
      let empty = false;
      for (let i = 0; i < arms.length; i++) {
        at.push(i === pivot ? before[i] : 0);
        limit.push(i < pivot ? before[i] : arms[i].length);
        if (at[i] === limit[i]) empty = true;
      }
      if (empty) continue;
      for (;;) {
        const left: ConstraintQueryRow[] = [], right: ConstraintQueryRow[] = [];
        if (edge.leftQuery) left.push(edge.leftQuery);
        if (edge.rightQuery) right.push(edge.rightQuery);
        for (let i = 0; i < arms.length; i++) {
          const arm = arms[i][at[i]]; left.push(arm.left); right.push(arm.right);
        }
        if (visit(left, right)) return true;
        let axis = at.length - 1;
        for (; axis >= 0; axis--) {
          at[axis]++;
          if (at[axis] < limit[axis]) break;
          at[axis] = axis === pivot ? before[axis] : 0;
        }
        if (axis < 0) break;
      }
    }
    return false;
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
    edge: ConstraintEdge, obligation: QueryObligation | undefined,
    visit: (left: QueryJointFact, right: QueryJointFact) => boolean): boolean {
    const seeded = edge.leftQuery?.query.operation === query.operation ||
      edge.rightQuery?.query.operation === query.operation;
    if (!obligation || seeded) {
      if (seeded && obligation === "plain") return false;
      return visit(joint(left, edge.left), joint(right, edge.right));
    }
    if (obligation === "plain")
      return visit(joint(left, edge.left, "plain"), joint(right, edge.right, "plain"));
    return visit(joint(left, edge.left, "required"), joint(right, edge.right)) ||
      visit(joint(left, edge.left, "plain"), joint(right, edge.right, "required"));
  }
  function joint(rows: readonly ConstraintQueryRow[], node = rows[0].node,
    obligation?: QueryObligation): QueryJointFact {
    const ordered: { id: number; row: ConstraintQueryRow }[] = [];
    for (const value of rows) {
      let duplicate = false;
      for (const known of ordered) if (known.row === value) { duplicate = true; break; }
      if (duplicate) continue;
      let id = jointIds.get(value);
      if (id === undefined) jointIds.set(value, id = nextJointId++);
      ordered.push({ id, row: value });
    }
    ordered.sort((a, b) => a.id - b.id);
    const partition = sourcePartition(node);
    const key = partition.identity + ":" + (obligation ?? "all") + ":" + ordered.map(value => value.id).join(",");
    let fact = jointFacts.get(key);
    if (!fact) {
      const values = ordered.map(value => value.row);
      let compatible = true;
      for (let i = 0; i < values.length; i++) {
        if (values[i].node !== node) compatible = false;
        for (let j = 0; j < i; j++)
          if (values[i].query === values[j].query) compatible = false;
      }
      fact = { node, obligation, rows: values, compatible, waiters: new Set(), pending: new Set(), edges: new Map(),
        readers: new Set(), snapshots: new Set(), invalidate: edge => invalidate(fact!, edge),
        valid: false, value: false };
      jointFacts.set(key, fact); stats.jointFacts++;
      if (compatible) {
        for (const value of values) {
          (value.supportReaders ??= new Set()).add(fact.invalidate); stats.jointRows++;
        }
        if (!values.length) {
          partition.sourceFacts.add(fact);
          for (const edge of node.edges) fact.pending.add(edge);
        } else if (values.length > 1 || obligation) {
          for (const edge of values[0].arms.keys()) fact.pending.add(edge);
        }
      }
    }
    if (fact.valid) return fact;
    const values = fact.rows;
    function possible(): boolean {
      if (!fact!.compatible) return false;
      const source = fact!.node;
      // An unrestricted published semantic row is already nonempty by
      // induction. Structural plain/required support needs its actual edges.
      if (values.length === 1 && !obligation)
        return values[0].native.size > 0 || values[0].arms.size > 0;
      if (source.nativeChoices || source.leaf) {
        if (obligation === "required") return false;
        const indices = values.length ? values[0].native.keys() : nativeIndices(source);
        for (const index of indices) {
          let found = true;
          for (let i = 0; i < values.length; i++) if (!values[i].native.has(index)) { found = false; break; }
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
          state = { through: [], pending: new Set(), pairs: new Map() };
          fact!.edges.set(edge, state);
        }
        function possiblePair(pair: QueryJointPair): boolean {
          pair.left.readers.delete(pair.invalidate); pair.right.readers.delete(pair.invalidate);
          const a = joint(pair.left.rows, pair.left.node, pair.left.obligation),
            b = joint(pair.right.rows, pair.right.node, pair.right.obligation);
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
          return childFacts(left, right, edge, obligation, (a, b) => {
            let rights = state!.pairs.get(a);
            if (!rights) state!.pairs.set(a, rights = new Map());
            let pair = rights.get(b);
            if (pair) return false;
            pair = { left: a, right: b, invalidate: () => {
              if (fact!.value) return;
              state!.pending.add(pair!); fact!.invalidate(edge);
            } };
            rights.set(b, pair);
            return possiblePair(pair);
          });
        })) return true;
      }
      return false;
    }
    fact.value = possible();
    fact.valid = true;
    if (fact.value) fact.pending.clear();
    return fact;
  }
  function dirtyDomain(slot: QueryDomainSlot, edge?: ConstraintEdge) {
    if (edge) slot.pending.add(edge);
    if (slot.dirty) return;
    slot.dirty = true;
    for (const notify of slot.parents) notify();
  }
  function domainSlot(rows: readonly ConstraintQueryRow[], node = rows[0].node,
    obligation?: QueryObligation): QueryDomainSlot {
    const fact = joint(rows, node, obligation);
    let slot = domains.get(fact);
    if (!slot) {
      slot = { fact, dirty: true, revision: 0, pending: new Set(), buckets: new Map(),
        eligible: [], parents: new Set(), invalidate: edge => dirtyDomain(slot!, edge) };
      domains.set(fact, slot);
      if (fact.compatible) {
        for (const value of fact.rows) (value.supportReaders ??= new Set()).add(slot.invalidate);
        if (!fact.rows.length) {
          sourcePartition(node).sourceDomains.add(slot);
          for (const edge of node.edges) slot.pending.add(edge);
        } else for (const edge of fact.rows[0].arms.keys()) slot.pending.add(edge);
      }
    }
    return slot;
  }
  function readDomain(slot: QueryDomainSlot): ConstraintQueryDomain {
    if (!slot.dirty) return slot.current!;
    const rows = slot.fact.rows, node = slot.fact.node, obligation = slot.fact.obligation;
    const revision = slot.revision + 1;
    let changed = !slot.current;
    if (!slot.native) {
      const choices: number[] = [];
      // Native bags are immutable. Their original positions are selected once.
      if (slot.fact.compatible && obligation !== "required" && (node.nativeChoices || node.leaf)) {
        const indices = rows.length ? rows[0].native.keys() : nativeIndices(node);
        for (const index of indices) {
          let found = true;
          for (let i = 1; i < rows.length; i++) if (!rows[i].native.has(index)) { found = false; break; }
          if (found) choices.push(index);
        }
        choices.sort((a, b) => a - b);
      }
      slot.native = Object.freeze(choices);
    }
    for (const edge of slot.pending) {
      slot.pending.delete(edge); stats.domainEdgeVisits++;
      let bucket = slot.buckets.get(edge);
      if (!bucket) {
        bucket = { through: [], pending: new Set(), pairs: new Map(), entries: [], cuts: [], eligible: false };
        slot.buckets.set(edge, bucket);
      }
      let revised = false;
      function revise(entry: QueryDomainEntry) {
        const a = joint(entry.left.rows, entry.left.node, entry.left.obligation),
          b = joint(entry.right.rows, entry.right.node, entry.right.obligation);
        if (!a.value || !b.value) {
          if (!a.value) a.snapshots.add(entry.invalidate);
          if (!b.value) b.snapshots.add(entry.invalidate);
          return;
        }
        a.snapshots.delete(entry.invalidate); b.snapshots.delete(entry.invalidate);
        const leftSlot = entry.leftSlot ??= domainSlot(a.rows, a.node, a.obligation),
          rightSlot = entry.rightSlot ??= domainSlot(b.rows, b.node, b.obligation);
        const l = readDomain(leftSlot), r = readDomain(rightSlot);
        leftSlot.parents.add(entry.invalidate); rightSlot.parents.add(entry.invalidate);
        const versions = entry.versions, previous = versions.length ? versions[versions.length - 1].pair : undefined;
        if (previous?.left === l && previous.right === r) return;
        versions.push({ revision, pair: Object.freeze({ left: l, right: r }) });
        stats.domainPairs++; revised = true;
        if (!entry.eligible) { entry.eligible = true; bucket!.entries.push(entry); }
      }
      for (const entry of bucket.pending) {
        bucket.pending.delete(entry); stats.domainArmVisits++; revise(entry);
      }
      newArmTuples(bucket.through, rows, edge, (left, right) => {
        stats.domainArmVisits++;
        return childFacts(left, right, edge, obligation, (a, b) => {
          let rights = bucket!.pairs.get(a);
          if (!rights) bucket!.pairs.set(a, rights = new Map());
          let entry = rights.get(b);
          if (entry) return false;
          entry = { left: a, right: b, versions: [], eligible: false, invalidate: () => {
            bucket!.pending.add(entry!); slot.invalidate(edge);
          } };
          rights.set(b, entry); revise(entry);
          return false;
        });
      });
      if (revised) {
        bucket.cuts.push({ revision, length: bucket.entries.length }); changed = true;
        if (!bucket.eligible) { bucket.eligible = true; slot.eligible.push(edge); }
      }
    }
    slot.dirty = false;
    if (!changed) return slot.current!;
    slot.revision = revision;
    const native = slot.native, length = slot.eligible.length;
    function atCut<T extends { revision: number }>(versions: readonly T[]): T | undefined {
      let low = 0, high = versions.length;
      while (low < high) {
        const mid = Math.floor((low + high) / 2);
        if (versions[mid].revision <= revision) low = mid + 1;
        else high = mid;
      }
      return low ? versions[low - 1] : undefined;
    }
    // Maintenance stores only changed entries and local cuts. The same
    // ordered reader consumes exact pairs lazily; count requested entries
    // separately from support maintenance. No pair-prefix array is copied.
    slot.current = Object.freeze({
      node, scope: slot, leafChoices: () => native,
      originalEdges: function* () {
        for (let i = 0; i < length; i++) yield slot.eligible[i];
      },
      daughters: function* (edge: ConstraintEdge) {
        const bucket = slot.buckets.get(edge), cut = bucket && atCut(bucket.cuts);
        if (!bucket || !cut) return;
        for (let i = 0; i < cut.length; i++) {
          const value = atCut(bucket.entries[i].versions);
          if (value) { stats.domainOutputPairs++; yield value.pair; }
        }
      }
    });
    stats.domainSnapshots++;
    return slot.current;
  }
  function pair(state: QueryEdgeState, left: ConstraintQueryRow, right: ConstraintQueryRow,
    candidate: QueryPairState = { state, left, right, delivered: false }) {
    const before = state.edge.leftQuery ? joint([left, state.edge.leftQuery]) : undefined;
    const after = state.edge.rightQuery ? joint([right, state.edge.rightQuery]) : undefined;
    if (before && !before.value || after && !after.value) {
      if (before && !before.value) before.waiters.add(candidate);
      if (after && !after.value) after.waiters.add(candidate);
      return;
    }
    const value = left.term && right.term ? compose(state.edge, left.term, right.term) : null;
    candidate.delivered = true;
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
      const state = pending[through]; state.pending = false;
      const retries = Array.from(state.retry);
      state.retry.clear();
      for (const candidate of retries) if (!candidate.delivered)
        pair(state, candidate.left, candidate.right, candidate);
      const left = state.left.rows, right = state.right.rows;
      const oldLeft = state.leftThrough, oldRight = state.rightThrough;
      state.leftThrough = left.length; state.rightThrough = right.length;
      for (let i = oldLeft; i < left.length; i++)
        for (let j = 0; j < right.length; j++) pair(state, left[i], right[j]);
      for (let i = 0; i < oldLeft; i++)
        for (let j = oldRight; j < right.length; j++) pair(state, left[i], right[j]);
    }
    pending.length = 0; through = 0; draining = false;
    const publish = Array.from(notifications);
    notifications.clear();
    if (changed) for (const [value, kind] of publish) changed(value.node, value, kind);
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
  // A proof binds one immutable source snapshot and exact branch assignment.
  // Resolving one supported dependency cone once also shares its unchanged
  // current prefixes when another requested proof uses that same support.
  const witnesses = new WeakMap<ConstraintQueryRow, WeakMap<Proof, Witness | false>>();
  function witness(row: ConstraintQueryRow, proof: Proof): Witness | false {
    if (proof.node !== row.node) return false;
    let entries = witnesses.get(row);
    if (!entries) witnesses.set(row, entries = new WeakMap());
    const known = entries.get(proof);
    if (known !== undefined) return known;
    stats.witnesses++;
    let result: Witness | false = false;
    if (!proof.edge) {
      const choice = nativeChoice(proof);
      if (choice !== undefined && row.native.has(choice))
        result = { row, proof, read: true, value: row.native.get(choice) };
    } else {
      const edge = proof.edge;
      if ((!edge.leftQuery || witness(edge.leftQuery, proof.left!)) &&
          (!edge.rightQuery || witness(edge.rightQuery, proof.right!))) {
        const arms = row.arms.get(edge);
        if (arms) for (const arm of arms) {
          const left = witness(arm.left, proof.left!);
          if (!left) continue;
          const right = witness(arm.right, proof.right!);
          if (!right) continue;
          result = { row, proof, arm, left, right, read: false };
          break; // This is the same exact proof, never a chosen payload alternative.
        }
      }
    }
    entries.set(proof, result);
    return result;
  }
  function current(value: Witness): object | undefined | null {
    if (value.read) return value.value;
    if (!value.row.active) { value.read = true; return value.value = null; }
    const edge = value.arm!.edge;
    const left = current(value.left!), right = current(value.right!);
    value.read = true;
    if (left === null || right === null || !edge.active) return value.value = null;
    if (left === undefined || right === undefined) return undefined;
    stats.transfers++;
    return value.value = value.row.query.transfer(descriptor(value.row.node), edge.active, left, right,
      edge.left.start, edge.left.end, edge.right.end);
  }
  function accepts(row: ConstraintQueryRow, proof: Proof) { return Boolean(witness(row, proof)); }
  function selected(row: ConstraintQueryRow, proof: Proof): object | undefined | null {
    const supported = witness(row, proof);
    return supported ? current(supported) : undefined;
  }
  return {
    stats, accepts, selected,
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
    project(row: ConstraintQueryRow) {
      return row.active ? query.project(descriptor(row.node), row.node.active, row.active, row.node.start, row.node.end) : null;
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
  const births = new WeakMap<readonly HpsgSign[], NativeBirths>();
  return function nativeBirths(node: ConstraintNode): NativeBirths {
    const snapshot = node.nativeChoices;
    const prior = snapshot && births.get(snapshot);
    if (prior) return prior;
    const values: Birth[] = [];
    let unsorted = false;
    for (const sign of nativeSigns(node)!) {
      const order = nativeOrder(sign);
      if (!order) throw new TypeError("Native source choice has no agenda order");
      if (values.length && compareAgendaOrder(values[values.length - 1].order, order) > 0) unsorted = true;
      values.push({ order });
    }
    if (unsorted) values.sort((a, b) => compareAgendaOrder(a.order, b.order));
    const entry: NativeBirths = {
      first: values[0]?.order, count: values.length,
      seek(floor, after) {
        if (!floor) return values[0];
        let lo = 0, hi = values.length;
        while (lo < hi) {
          const mid = (lo + hi) >>> 1;
          const cmp = compareAgendaOrder(values[mid].order, floor);
          if (cmp > 0 || cmp === 0 && !after) hi = mid;
          else lo = mid + 1;
        }
        return values[lo];
      }
    };
    if (snapshot) births.set(snapshot, entry);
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

/** Bound a fragment by the largest mother that can still contain it.
 * A native derivation joins adjacent nonempty spans. Disconnected sets
 * of endpoints cannot contribute to one another even if their spans
 * overlap. Work from leaves only, before the full-cover buckets compact. */
function fragmentComponents(leaves: readonly ConstraintNode[], limit: number) {
  const parent = new Int32Array(limit + 1).fill(-1);
  function root(i: number): number {
    while (parent[i] >= 0) {
      if (parent[parent[i]] >= 0) parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  }
  for (const leaf of leaves) {
    let a = root(leaf.start), b = root(leaf.end);
    if (a === b) continue;
    if (parent[a] > parent[b]) { const old = a; a = b; b = old; }
    parent[a] += parent[b];
    parent[b] = a;
  }
  const low = new Int32Array(limit + 1).fill(limit);
  const high = new Int32Array(limit + 1);
  for (let i = 0; i <= limit; i++) {
    const group = root(i);
    if (i < low[group]) low[group] = i;
    high[group] = i;
  }
  return {
    component(node: ConstraintNode) { return root(node.start); },
    width(node: ConstraintNode) {
      const group = root(node.start);
      return high[group] - low[group];
    }
  };
}

/** A posting keeps its original order and a continuously supported
 * port. A withdrawn proof cannot be used to construct a mother. */
interface Operand {
  sign: HpsgSign; node: ConstraintNode; live: boolean; nativePrior?: boolean;
  support?: DaughterFactor<Operand>;
  witness?: Operand;
  offers?: Operand[];
  nativeUsed?: boolean;
  nativeChoice?: number;
  /** The accepted original work binds its exact source edge and actual daughters. */
  source?: Work;
}
interface LiveValue extends Operand { slot: number }
interface Cohort {
  value: Operand; rows: Operand[]; through: number;
  onLeft: boolean;
}
type Cursor = ((Cohort & { next: number; resumed: boolean }) | (PostingPairs<Operand> & { resumed: boolean })) & { edge?: ConstraintEdge };
interface Work { producer: ConstraintProducer; left: Operand; right: Operand; node?: ConstraintNode; edge?: ConstraintEdge; order: AgendaOrder; cursor?: Cursor; replay?: boolean }
/** Ordered visits survive as ranks alone. Activate a slot only from
 * this selection's current operands. The bit hierarchy skips arbitrarily
 * sparse retired ranges without walking a prefix after every release. */
class ActiveVisits {
  private readonly slots: (Work | undefined)[] = [];
  private readonly levels: number[][] = [[]];
  private first = -1;

  constructor(size: number) {
    while (size > 32) {
      this.levels.push([]);
      size = Math.ceil(size / 32);
    }
  }
  peek() { return this.slots[this.first]; }
  has(index: number) { return !!this.slots[index]; }

  add(index: number, work: Work) {
    this.slots[index] = work;
    if (this.first < 0 || index < this.first) this.first = index;
    for (const level of this.levels) {
      const bit = 1 << (index & 31);
      index = Math.floor(index / 32);
      const before = level[index];
      level[index] = before | bit;
      if (before) break;
    }
  }

  take(): Work {
    let index = this.first;
    const work = this.slots[index]!;
    this.slots[index] = undefined;
    this.first = -1;
    for (let depth = 0; depth < this.levels.length; depth++) {
      const level = this.levels[depth], bit = 1 << (index & 31);
      index = Math.floor(index / 32);
      if (!(level[index] &= ~bit)) continue;
      for (let j = depth; j >= 0; j--) {
        const word = this.levels[j][index];
        index = index * 32 + 31 - Math.clz32(word & -word);
      }
      this.first = index;
      break;
    }
    return work;
  }
}

/** A witnessed rank receipt applies only to its original grammar producer. */
export interface ForestRankEnvelope<TContext> {
  rule: HpsgPhraseRule<TContext>;
  features: number;
  ownedSource: number;
  memberCount?(start: number, end: number): number | undefined;
  scope?: {
    bodyStart?: number; bodyEnd: number; complete: number;
    witnesses?: readonly HpsgSign[];
    certifyEffects?: (sign: HpsgSign) => boolean;
    witnessedRoots?: readonly HpsgSign[];
    completeScope?: (modifier: HpsgSign) => HpsgSign | undefined;
    certifyBody?: (sign: HpsgSign) => boolean;
    chooseObserved?: (sign: HpsgSign, previous: HpsgSign | undefined, body: HpsgSign) => boolean;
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
type CompareDerivation = (type: HpsgType, synsem: HpsgSynsem, consumed: number,
  score: number, evidence: number, incumbent: HpsgSign) => number;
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
  admits?: (start: number, end: number) => boolean, deferredLeaves?: DeferredLeaves,
  relations?: ForestDaughterRelations<TContext>,
  rankEnvelope?: ForestRankEnvelope<TContext>,
  deductions?: ForestDeductions<TContext>, currentPair?: ConstraintPairAdmission<TContext>) {
  const stats = { roleProbes: 0, roleEntries: 0, deliveryIncidenceVisits: 0, indexedNativeChoices: 0, usedNativeChoices: 0, inputCohorts: 0, inputCohortUpper: 0, roleMatches: 0, filteringPairs: 0, nodes: 0, edges: 0, demandedNodes: 0, actualFilteringPairs: 0,
    constructivePairs: 0, accepted: 0, rejected: 0, continuationDeferrals: 0, releasedContinuations: 0, admissionRequests: 0, duplicateRefusals: 0,
    rankEligible: 0, maximumFeatures: 0, skippedRootDomains: 0, queuedConstructions: 0, excludedEdges: 0, excludedRuns: 0, excludedPartners: 0, retainedFailures: 0, retainedVisits: 0, goalNodes: 0, restarts: 0,
    fragmentTiers: 0, fragmentKeys: 0, skippedFragmentKeys: 0, resumptions: 0, deferredConstructions: 0, deferredCohorts: 0, deferredCohortUpper: 0, releasedConstructions: 0, releasedLeaves: 0, retainedValuesAtRelease: 0 };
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
  const families: ReturnType<typeof buildFamily>[] = [];
  const carrierNodes: ConstraintNode[] = [], carrierLeaves: ConstraintNode[] = [];
  const sharedCarrier = { nodes: carrierNodes, leaves: carrierLeaves, changed: notifyCarrier };
  const graphFeeds: ((node: ConstraintNode, partial: boolean) => void)[] = [];
  const graphSeeds: (() => void)[] = [];
  let carrierPaths: { prefix: Uint8Array; suffix: Uint8Array } | undefined;
  let carrierComponents: ReturnType<typeof fragmentComponents> | undefined;
  interface CarrierChange { node: ConstraintNode; partial: boolean }
  const carrierPending: CarrierChange[] = [];
  const pendingCarrier = new WeakMap<ConstraintNode, CarrierChange>();
  let carrierThrough = 0, drainingCarrier = false, carrierPartial = false;
  function notifyCarrier(node: ConstraintNode, partial = false): void {
    const prior = pendingCarrier.get(node);
    if (prior) { prior.partial = prior.partial || partial; return; }
    const change = { node, partial };
    pendingCarrier.set(node, change);
    carrierPending.push(change);
  }
  function drainCarrier(partial = false) {
    carrierPartial = carrierPartial || partial;
    if (drainingCarrier) return;
    drainingCarrier = true;
    try {
      while (carrierThrough < carrierPending.length) {
        const change = carrierPending[carrierThrough++], node = change.node;
        // A later edge or child query class may notify this same source again.
        pendingCarrier.delete(node);
        if (isNativeNode(node)) continue;
        const includeFragments = carrierPartial || change.partial;
        for (const receive of graphFeeds) receive(node, includeFragments);
        if (includeFragments && prepared) node.producer!.discover(node);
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
  let allowContinuation = true;
  let lastEvent: AgendaOrder | undefined;
  let preparing = false, prepared = false;
  const replays = new Map<DeductionWave, ActiveVisits>();
  let replayHead: ActiveVisits | undefined;
  function firstWork() {
    // A caller may stop after the current result. Open a cursor's next
    // original pair only when the common frontier is requested again.
    for (const release of cursorReleases) release.producer.resume(release.node, release.cursor);
    cursorReleases.length = 0;
    let first = queue[0];
    replayHead = undefined;
    for (const replay of replays.values()) {
      const candidate = replay.peek();
      if (candidate && (!first || compareAgendaOrder(candidate.order, first.order) < 0)) {
        first = candidate; replayHead = replay;
      }
    }
    return first;
  }
  function hasWork() { return !!firstWork(); }
  function takeWork() {
    firstWork();
    return replayHead ? replayHead.take() : pop(queue);
  }
  function stepWork(work = takeWork()): LiveValue | undefined { return work.producer.step(work); }
  function prepareFrontier(): void {
    if (prepared || preparing) return;
    preparing = true;
    for (const family of families) family.prepare();
    for (const family of families) family.start();
    prepared = true;
    preparing = false;
  }
  function publishValue(value: LiveValue): void {
    (value.node.live ??= []).push(value);
    const owner = value.node.producer!, incidence = value.node.incidence;
    if (incidence instanceof Map) {
      owner.receive(value, incidence.get(owner));
      for (const [consumer, heads] of incidence) if (consumer !== owner) consumer.receive(value, heads);
    } else if (incidence && incidence.producer !== owner) {
      owner.receive(value);
      incidence.producer.receive(value, incidence);
    } else owner.receive(value, incidence);
  }
  function liveInputs(node: ConstraintNode): readonly LiveValue[] {
    if (!isNativeNode(node)) return node.live ?? [];
    if (!node.nativeDemanded) return [];
    if (!node.nativeValues) {
      const values: LiveValue[] = [];
      const choices = nativeSigns(node)!;
      for (let nativeChoice = 0; nativeChoice < choices.length; nativeChoice++)
        values.push({ sign: choices[nativeChoice], node, nativeChoice, live: true, slot: -1 });
      node.nativeValues = values;
      stats.indexedNativeChoices += values.length;
    }
    return node.nativeValues;
  }
  function useNative(value: Operand): void {
    if (!isNativeNode(value.node) || value.nativeUsed) return;
    value.nativeUsed = true;
    stats.usedNativeChoices++;
    if (value.node.nativeDeferred) stats.releasedLeaves++;
  }
  function requestNodes(nodes: ConstraintNode[]): void {
    const sources = new Map<ConstraintProducer, ConstraintNode[]>();
    for (const node of nodes) {
      const source = node.producer!;
      let batch = sources.get(source);
      if (!batch) sources.set(source, batch = []);
      batch.push(node);
    }
    for (const [source, batch] of sources) source.request(batch);
  }

  function buildFamily(rule: HpsgPhraseRule<TContext>, ruleIndex: number) {
    const production = rule.restricted!;
    const envelope = rankEnvelope?.rule === rule ? rankEnvelope : undefined;
    const scope = envelope?.scope;
    const bodyStart = scope?.bodyStart, bodyEnd = scope?.bodyEnd;
    const permitsScope = bodyStart === undefined || bodyEnd === undefined ? undefined :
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
    const delivery = new DaughterRelationIndex<Operand>(plan);
    if (stable && deductions && retained?.plan !== plan)
      deductions.set(rule, retained = { plan, actual: new WeakMap() });
    let values = retained?.actual;
    const previous = retained?.wave;
    if (retained) retained.wave = { size: 0 };
    const wave = retained?.wave;
    let priorOrder: AgendaOrder | undefined;
    // A fragment release can restart earlier in the derivation. Only
    // monotone visits belong to this ordered sequence of deductions.
    function visit(order: AgendaOrder | undefined) {
      if (!wave || !order || priorOrder && compareAgendaOrder(order, priorOrder) < 0) return;
      priorOrder = order;
      return { wave, at: wave.size++, order };
    }
    const output: HpsgSign[] = [];
    let unchangedRank: ((from: number) => boolean) | undefined;
    const features = production.ranking?.memberFeatures(context, envelope?.localRankHeads?.size
      ? native.filter(sign => !envelope.localRankHeads!.has(sign)) : native,
      !envelope && retained ? check => { unchangedRank = check; } : undefined);
    // Both planned and live cells observe the same family. A count
    // requested at a parent also distinguishes its interior operands.
    function cellKey(active: HpsgActiveConstraint): string {
      return "constructed:" + (envelope?.memberCount ? active.key : active.countFreeKey ?? active.key);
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
        if (isNativeNode(node)) return node.active;
        // MUST_REMOVE_BEFORE_033_MERGE: Structural/Semantic must replace this
        // own constructed-source bypass with a sufficient declared current I
        // or the exact original-arm current obligation (49040/49049/49084).
        return node.active;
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
      readonly active: HpsgActiveConstraint | undefined | null;
      readonly query?: ConstraintQueryRow;
    }
    interface ReceiverView { through: number; readonly values: ReceiverProjection[] }
    interface ReceiverPairState {
      readonly left: ConstraintNode; readonly right: ConstraintNode; readonly partial: boolean;
      leftThrough: number; rightThrough: number;
    }
    const receiverViews = new WeakMap<ConstraintNode, ReceiverView>();
    const changedReceiverInterfaces = new WeakSet<ConstraintNode>();
    const receiverDependents = new WeakMap<ConstraintNode, ReceiverPairState[]>();
    const completeReceiverPairs = new WeakMap<ConstraintNode, WeakMap<ConstraintNode, ReceiverPairState>>();
    const fragmentReceiverPairs = new WeakMap<ConstraintNode, WeakMap<ConstraintNode, ReceiverPairState>>();
    let receiverPartial = false;
    const receivingQuery = plan.currentQuery && constraintCurrentQuery(plan, (node, _row, kind) => {
      if (kind === "interface") changedReceiverInterfaces.add(node);
      // The original carrier publishes query support before any native proof.
      notifyCarrier(node, receiverPartial);
    });
    function receiverRows(node: ConstraintNode, partial: boolean): readonly ReceiverProjection[] {
      let view = receiverViews.get(node);
      if (!view) receiverViews.set(node, view = { through: 0, values: [] });
      const active = receiverState(node);
      if (active !== null || !receivingQuery) {
        if (!view.values.length) view.values.push({ active });
        return view.values;
      }
      const prior = receiverPartial;
      receiverPartial = partial;
      let rows: readonly ConstraintQueryRow[];
      try { rows = receivingQuery.rows(node).rows; }
      finally { receiverPartial = prior; }
      while (view.through < rows.length) {
        const query = rows[view.through++];
        view.values.push({ active: receivingQuery.project(query), query });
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
    let nativeIdentity = carrierNodes.length;
    for (const sign of native) {
      if (deferredLeaves?.has(sign)) continue;
      let term = inventory?.get(sign);
      const identity = nativeIdentity;
      if (term?.identity !== identity) term = undefined;
      const active = term?.active ?? transition.classify(sign, identity, features, sharedSources);
      if (!active) continue;
      nativeIdentity++;
      if (!term) term = { identity, active };
      inventory?.set(sign, term);
      const { start, end } = sign.span, key = nativeKey(active);
      const existing = getCell(start, end, key);
      if (existing) {
        // These bags are assembled before any source is registered or read.
        (existing.nativeChoices as HpsgSign[]).push(sign);
        continue;
      }
      const node: ConstraintNode = { id: identity, start, end, active, term, nativeChoices: [sign], edges: [] };
      setCell(start, end, key, node);
      index(node); leaves.push(node);
    }
    for (const node of leaves) Object.freeze(node.nativeChoices);
    // Every complete binary derivation tiles [0, limit) with adjacent leaf
    // spans. A leaf can participate only if its start is reachable from 0
    // and its end can reach limit. Leave every original leaf in the live
    // inventory: these two indexes serve the preliminary proof only.
    const operandRoles = (node: ConstraintNode) => {
      if (!node.producer || node.producer === producer) {
        const source = node.term ?? node;
        return source.roles ?? (source.roles = production.daughterRoles!(node.active));
      }
      const prior = receiverRoles.get(node);
      if (prior) return prior;
      const active = receiverState(node);
      const roles = active === null
        ? transition.constructedRoles?.(node.producer!.plan.constraint!.production) ?? { left: -1, right: -1 }
        : active ? production.daughterRoles!(active) : { left: 0, right: 0 };
      receiverRoles.set(node, roles);
      return roles;
    };
    let prefix: Uint8Array | undefined, suffix: Uint8Array | undefined;
    // A complete derivation tiles the same source with native leaves.
    // Their typed nonempty roles are required at every real edge. Use
    // that relaxed weighted cover as an upper bound independent of
    // binary association. An authored witness at the upper bound need
    // not build unrelated subspans to prove that the bound is tight.
    function witnessedCover(): { sign: HpsgSign; bound: HpsgUnpackBound } | undefined {
      const rootWitness = scope?.witnessedRoots?.[0];
      const nativeRanks = production.ranking;
      if (prefix && suffix && rootWitness && scope?.certifyEffects?.(rootWitness) && envelope &&
          nativeRanks && Number.isSafeInteger(nativeRanks.scoreIncrement) && nativeRanks.scoreIncrement >= 0 &&
          Number.isSafeInteger(nativeRanks.evidenceIncrement) && nativeRanks.evidenceIncrement >= 0 &&
          production.nativeConstraintEdges?.(context) && production.daughterRoles &&
          rootWitness.span.start === 0 && rootWitness.span.end === limit &&
          rootWitness.consumedTokenIndices.length === limit) {
        const best = new Float64Array(limit + 1).fill(-Infinity);
        const evidence = new Float64Array(limit + 1).fill(Infinity);
        let integral = true;
        best[0] = 0; evidence[0] = 0;
        for (let start = 0; start < limit; start++) {
          if (best[start] === -Infinity) continue;
          for (const node of byStart[start] ?? []) {
            const role = production.daughterRoles(node.active);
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
            if (!reaches(candidate) || !scope.certifyEffects(candidate)) continue;
            if (direct && !sameSign(direct, candidate)) return;
            direct = candidate;
          }
          if (direct) proved = direct;
        }
        if (integral && !reaches(proved) && !scope.chooseObserved && scope.completeScope && scope.witnesses) {
          const start = scope.bodyEnd, end = scope.complete;
          let choice: HpsgSign | undefined;
          choiceScan: for (const node of byStart[start] ?? []) {
            if (node.end !== end || !production.daughterRoles(node.active).right) continue;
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
                scope.certifyEffects(candidate)) proved = candidate;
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

    function buildCoveredFamily() {
    let finished: ReturnType<typeof finishFamily> | undefined;
    let realizeSource: ConstraintProducer["realize"];
    let continueSource: ConstraintProducer["continues"];
    let deferSource: HpsgMotherAcceptance["deferMother"];
    const finish = () => finished ?? (finished = finishFamily());
    producer = {
      plan, rule: ruleIndex, ranking: production.ranking, delivery, previous, output,
      receive(value, incidence) { finish().receive(value, incidence); },
      receiveEdge(edge) { finish().receiveEdge(edge); },
      discover(node) { finish().discover(node); },
      request(nodes) { finish().request(nodes); },
      step(work) { return finish().step(work); },
      resume(node, cursor) { finish().resume(node, cursor); },
      get failures() { return failures; },
      get deferMother() { finish(); return values ? deferSource : undefined; },
      prior(left, right) {
        finish();
        return values && stable?.(left, right) ? values.get(delivery.deduction(left, right)) : undefined;
      },
      continues(sign, left, right) { finish(); return continueSource(sign, left, right); },
      admits: (left, right) => delivery.admits(left, right),
      port: (sign, left) => delivery.port(sign, left),
      needsNativeLeft: production.needsNativeLeft ? right => production.needsNativeLeft!(right) : undefined,
      realize(left, right, accept, pending, order, replay) {
        finish();
        return realizeSource(left, right, accept, pending, order, replay);
      }
    };
    for (const leaf of leaves) leaf.producer = producer;
    // Active daughter terms of this native family completely determine
    // structural composition. Keep each correlated edge as one obligation
    // both for mother demand and for the two directions of live delivery.
    const direct = Boolean(production.nativeConstraintEdges?.(context));
    const roles = production.nativeConstraintEdges?.(context) ? production.daughterRoles : undefined;
    for (const leaf of leaves)
      leaf.roles = roles ? operandRoles(leaf) : { left: 1, right: 1 };
    // In a reopened connected domain all arms of a cell must be known
    // before it can propagate a witness. Every binary mother is strictly
    // wider than both daughters. A later fragment has its own new support.
    const widths: ConstraintNode[][] | undefined = previous && direct ? [] : undefined;
    // Permanent grammatical failures are independent of demand ranking.
    // Partial and unranked callers use the same immutable input states.
    const failures = previous && retained?.failures?.advance();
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
        term = (!node.producer || node.producer === producer) && node.term?.active.key === active.key
          ? node.term : { active };
        at.set(active.key, term);
      }
      return term;
    }
    const pair = (left: ConstraintNode, right: ConstraintNode, partial = false) => {
      if (admits && !admits(left.start, right.end) ||
          permitsScope && !permitsScope(left.start, right.end)) return;
      // This domain proved the actual consequent supplies the external
      // modifier. A fragment ending before it cannot select the body.
      if (!partial && scope && left.end === scope.bodyEnd && right.end < scope.complete) return;
      if (!partial && direct && scope && bodyStart !== undefined && left.start === bodyStart && left.end === bodyEnd &&
          singleNative(right) && right.end >= scope.complete && production.admitsSealedRight?.(context, singleNative(right)!) === false) return;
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
        state.leftThrough = leftRows.length; state.rightThrough = rightRows.length;
        for (let i = oldLeft; i < leftRows.length; i++)
          for (let j = 0; j < rightRows.length; j++)
            composeReceiverPair(left, right, partial, leftRows[i], rightRows[j]);
        for (let i = 0; i < oldLeft; i++)
          for (let j = oldRight; j < rightRows.length; j++)
            composeReceiverPair(left, right, partial, leftRows[i], rightRows[j]);
        return;
      }
      composeReceiverPair(left, right, partial, { active: leftActive }, { active: rightActive });
    };
    function composeReceiverPair(left: ConstraintNode, right: ConstraintNode, partial: boolean,
      leftRow: ReceiverProjection, rightRow: ReceiverProjection) {
      const a = leftRow.active, b = rightRow.active;
      if (a === undefined || b === undefined) return;
      // A query is obligated only at this actual permitted receiver incidence.
      // A disjoint or excluded row cannot make another supported row unknown.
      if (roles) {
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
      const leftTerm = direct ? projectedTerm(left, a) : undefined;
      const rightTerm = direct ? projectedTerm(right, b) : undefined;
      const row = leftTerm ? leftTerm.joins ?? (leftTerm.joins = new WeakMap()) : undefined;
      let term = row?.get(rightTerm!);
      if (term === false) return;
      let active = term?.active;
      if (!active) {
        stats.filteringPairs++;
        active = transition.compose(a, b, left.start, left.end, right.end);
        if (row) row.set(rightTerm!, active ? term = { active } : false);
        if (!active) return;
      }
      // In the certified fixed-recipient domain, an interval between
      // the actual signed boundaries contains precisely those members.
      // A structural proposal with a different count cannot construct.
      const count = partial ? undefined : envelope?.memberCount?.(left.start, right.end);
      if (count !== undefined && production.ranking?.memberCount(active) !== count) return;
      const key = cellKey(active);
      let node = getCell(left.start, right.end, key);
      if (!node) {
        node = { id: nodes.length, start: left.start, end: right.end, active, term, producer, edges: [] };
        setCell(left.start, right.end, key, node); record(node); stats.nodes++;
        if (widths && !partial) (widths[right.end - left.start] ??= []).push(node);
      }
      const edge: ConstraintEdge = { left, right, mother: node, active, leftQuery: leftRow.query, rightQuery: rightRow.query };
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
            node.edges.push(edge); stats.edges++; stats.excludedEdges++;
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
      notifyCarrier(node, partial);
      if (partial && prepared && direct) producer.receiveEdge(edge);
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
    const registered = new WeakSet<ConstraintNode>();
    function register(node: ConstraintNode, partial: boolean) {
      // A full source interval has no adjacent positive-width daughter.
      if (node.start === 0 && node.end === limit) return;
      if (!partial && carrierPaths &&
          (!carrierPaths.prefix[node.start] || !carrierPaths.suffix[node.end])) return;
      if (registered.has(node)) return;
      registered.add(node);
      // A foreign source needs only its necessary roles in these postings.
      // Resolve its actual interface after a permitted matching pair exists.
      const role = roles && (node.producer && node.producer !== producer
        ? transition.constructedRoles?.(node.producer.plan.constraint!.production) ?? { left: -1, right: -1 }
        : operandRoles(node));
      let left = role?.left ?? 1, right = role?.right ?? 1;
      const choices = nativeSigns(node);
      if (choices && plan.ports) {
        let publishLeft = !byStart[node.end], publishRight = !byEnd[node.start];
        for (const sign of choices) {
          if (left && byStart[node.end] && publishLeaf(sign, true)) publishLeft = true;
          if (right && byEnd[node.start] && publishLeaf(sign, false)) publishRight = true;
        }
        if (!publishLeft) left = 0;
        if (!publishRight) right = 0;
      }
      const priors = ending[node.start], following = starting[node.end];
      if (right && priors) match(priors, right, node, true, partial);
      if (left && following) match(following, left, node, false, partial);
      // Every possible neighbour inherits this boundary from a
      // classified leaf. Compaction leaves its bucket allocated even
      // if every such leaf is waiting for a fragment request.
      append(ending, node.end, left, node);
      append(starting, node.start, right, node);
    }
    // Register each side after visiting earlier compatible neighbours.
    // A newly constructed mother follows every existing operand.
    function seedGraph() {
      prefix = carrierPaths!.prefix;
      suffix = carrierPaths!.suffix;
      const initial = widths ? leaves : nodes;
      for (const node of initial) {
        if (!prefix || prefix[node.start] && suffix![node.end]) register(node, false);
      }
      if (widths) for (let width = 2; width < widths.length; width++) {
        for (const node of widths[width] ?? []) register(node, false);
      }
    }
    graphSeeds.push(seedGraph);
    graphFeeds.push((node, partial) => {
      const prior = receiverPartial;
      receiverPartial = partial;
      try { receivingQuery?.sourceEdge(node); }
      finally { receiverPartial = prior; }
      if (changedReceiverInterfaces.has(node)) {
        changedReceiverInterfaces.delete(node);
        for (const state of receiverDependents.get(node) ?? [])
          pair(state.left, state.right, state.partial);
      }
      if (!isNativeNode(node)) register(node, partial);
    });
    // All producer/receiver incidences close before any rank or demand
    // traversal. New edges on an existing cell remain visible through the
    // original pointer, so descendants never require history expansion.
    return {
      output,
      prepare() { finish().prepare(); },
      start() { finish().start(); },
      complete(...args: Parameters<ReturnType<typeof finishFamily>["complete"]>): RootSelection | undefined {
        return finish().complete(...args);
      },
      fragments() { return finish().fragments(); }
    };

    function finishFamily() {
    realizeSource = derive;
    continueSource = continueMother;
    deferSource = resume => { deferredMother = resume; };
    const originalFeatureBound = (node: ConstraintNode) => production.ranking!.featureBound?.(node.active) ??
      production.ranking!.memberCount(node.active) * features!;
    const featureBound = (node: ConstraintNode) => Math.min(originalFeatureBound(node), envelope?.features ?? Infinity);
    const nodeOwnedSourceBound = production.ranking?.ownedSourceBound;
    let retainedSource: HpsgSourceBoundProof | undefined;
    const familyOwnedSourceBound = envelope?.ownedSource ?? production.ranking?.familyOwnedSourceBound?.(
      context, native, features, inventory && !envelope ? proof => { retainedSource = proof; } : undefined);
    const ownedSourceBound = familyOwnedSourceBound === undefined ? nodeOwnedSourceBound
      : (active: HpsgActiveConstraint): number => {
        const bound = nodeOwnedSourceBound?.(active);
        return bound === undefined ? familyOwnedSourceBound : Math.min(bound, familyOwnedSourceBound);
      };
    const isPending = production.ranking?.isPending;
    const roots: ConstraintNode[] = [];
    const closedRoots: ConstraintNode[] = [];
    let maximumFeatures = 0;
    for (const node of nodes) if (!isNativeNode(node) && node.start === 0 && node.end === limit) {
      roots.push(node);
      if (isPending?.(node.active)) continue;
      closedRoots.push(node);
      if (features !== undefined) {
        const fb = featureBound(node);
        if (fb > maximumFeatures) maximumFeatures = fb;
      }
    }
    if (features !== undefined) { stats.rankEligible++; stats.maximumFeatures = Math.max(stats.maximumFeatures, maximumFeatures); }
    // A continuation filter cannot help when the abstract family has no
    // closed complete goal. Keep the original partial path directly.
    const canContinue = closedRoots.length
      ? production.prepareContinuation?.(context, native, features) : undefined;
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
    let inheritedAdmission: boolean | undefined, guarded = false;
    let observations: { left: HpsgSign; right: HpsgSign; eligible: boolean }[] | undefined;
    let immutable = true;
    let failedGoals: Set<ConstraintNode> | undefined;
    // Only a source-owned current-pair proof can retain this closure.
    // Opaque predicates still use the same forest with fresh live checks.
    if ((!currentPair || unchangedPair) && inventory && roles && prefix && suffix && !envelope &&
        (!deferredLeaves || deferredLeaves.unchangedCuts) && stagedRules.size === 1) {
      // A hidden leaf contributed no node. The member rank proof still
      // saw it. A suffix-only check needs the old contribution unchanged.
      // Without a suffix proof extendClosed re-evaluates the full rank.
      if (deferredLeaves?.replaceBlocked) {
        const move = deferredLeaves.replaceBlocked;
        replaceBlocked = (prior, next) => deferredLeaves.has(prior) &&
          (!unchangedRank || production.ranking!.sameMemberRankInput?.(prior, next, context, features!) === true) &&
          (!retainedSource || retainedSource.sameInput(prior, next)) &&
          move(prior, next);
      }
      through = native.length;
      let ordinal = nativeIdentity;
      const incoming = prefix, outgoing = suffix;
      extendClosed = (nativeOnly = false) => {
        if (unchangedPair && !unchangedPair()) return false;
        // A new complete native sign joins the chart's ordered fold. That
        // fold can advance independently only if no staged root can enter
        // between its readings. Edges created below invalidate this proof.
        if (nativeOnly && roots.length) return false;
        if (deferredLeaves && !deferredLeaves.unchangedCuts?.()) return false;
        if ((unchangedRank ? !unchangedRank(through) : production.ranking!.memberFeatures(context, native) !== features) ||
            production.ranking!.sharedSources?.(native, features) ||
            (retainedSource ? !retainedSource.unchanged(through) :
              production.ranking!.familyOwnedSourceBound?.(context, native, features) !== familyOwnedSourceBound))
          return false;
        const edges = stats.edges;
        for (; through < native.length; through++) {
          const sign = native[through];
          if (deferredLeaves?.has(sign)) continue;
          const { start, end } = sign.span;
          if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= end || end > limit)
            return false;
          if (sign.consumedTokenIndices.length >= limit &&
              (!nativeOnly || start !== 0 || end !== limit)) return false;
          const active = transition.classify(sign, ordinal, features);
          if (!active) continue;
          const term = { identity: ordinal++, active, roles: roles(active) };
          inventory!.set(sign, term);
          const mask = term.roles;
          if (start && mask.right || end < limit && mask.left) {
            if (incoming[start] && !incoming[end] || outgoing[end] && !outgoing[start]) return false;
          }
          if (!incoming[start] || !outgoing[end]) continue;
          const existing = getCell(start, end, nativeKey(active));
          if (existing) {
            // The fixed span relation can forbid every possible parent of
            // this interface, including fragment parents. Its new native
            // value remains in the original inventory, but cannot affect any
            // current staged proof. A merely absent current edge is not enough.
            let possible = false;
            if (mask.left) for (let parentEnd = end + 1; parentEnd <= limit; parentEnd++) {
              if ((!admits || admits(start, parentEnd)) && (!permitsScope || permitsScope(start, parentEnd))) {
                possible = true; break;
              }
            }
            if (!possible && mask.right) for (let parentStart = 0; parentStart < start; parentStart++) {
              if ((!admits || admits(parentStart, end)) && (!permitsScope || permitsScope(parentStart, end))) {
                possible = true; break;
              }
            }
            if (!possible) continue;
          }
          // A usable new choice can change existing incident results.
          // MUST_REMOVE_BEFORE_033_MERGE (SW/Cutover): replace this whole-forest
          // reopen with source revision and incident-edge delivery. Repeated
          // additions to one interface must not rebuild every unrelated cell.
          if (existing) return false;
          const node: ConstraintNode = { id: term.identity, start, end, active, term, nativeChoices: Object.freeze([sign]), edges: [] };
          setCell(start, end, nativeKey(active), node);
          register(node, false);
          if (stats.edges !== edges) return false;
        }
        // A continuation can observe even a disconnected intervening
        // clock. Revalidate each dependency actually used by this reader.
        if (observations && !unchangedAdmission?.()) {
          for (const { left, right, eligible } of observations) {
            if (liveAdmits!(context, left, right) !== eligible) return false;
          }
          unchangedAdmission = production.unchangedAdmission?.(context);
        }
        if (tested.length) {
          const accepts = production.prepareContinuation?.(context, native, features);
          if (accepts && !tested.every(accepts)) return false;
        }
        return true;
      };
    }
    // A discarded edge is strictly below its node bound. Only a safe
    // integer score lattice guarantees a full point of slack all the way
    // to the root. Caller grammars can assign fractional scores.
    let unitScoreGap = true;
    function bound(node: ConstraintNode): { score: number; evidence: number; minimumEvidence: number; integral: boolean } {
      if (node.bound) {
        if (!node.bound.integral) unitScoreGap = false;
        return node.bound;
      }
      const choices = nativeSigns(node);
      if (choices) {
        let score = -Infinity, evidence = Infinity, minimumEvidence = Infinity, integral = true;
        for (const sign of choices) {
          const proofs = evidenceLength(sign);
          minimumEvidence = Math.min(minimumEvidence, proofs);
          if (!Number.isSafeInteger(sign.score)) integral = false;
          if (sign.score > score || sign.score === score && proofs < evidence) {
            score = sign.score; evidence = proofs;
          }
        }
        if (!integral) { unitScoreGap = false; evidence = minimumEvidence; }
        return node.bound = { score, evidence, minimumEvidence, integral };
      }
      let score = -Infinity, evidence = Infinity, minimumEvidence = Infinity, integral = true;
      for (const edge of node.edges) {
        const a = bound(edge.left), b = bound(edge.right);
        const ranking = node.producer?.ranking;
        if (!ranking) {
          unitScoreGap = false;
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
      if (!integral) { unitScoreGap = false; evidence = minimumEvidence; }
      return node.bound = { score, evidence, minimumEvidence, integral };
    }
    // Demand the highest-bound complete root tier first, following only
    // score-optimal edges. Every deferred root and skipped non-optimal edge
    // remains live for exact release if the top tier does not certify best.
    interface RootTier { own: number; feat: number; score: number; evidence: number; roots: ConstraintNode[] }
    const tiers: RootTier[] = [];
    // No finite feature count can dominate the unbounded feature tier by
    // score or evidence. Demand that source tier in the original agenda
    // order, so a later, higher-scoring alias cannot preempt its first slot.
    const sourceTiers = maximumFeatures === Infinity &&
      closedRoots.every(root => root.active.countFreeKey !== undefined);
    interface ProjectedRoot { root: ConstraintNode; own: number; feat: number }
    let deferredRanks: ProjectedRoot[] | undefined;
    function appendTiers(scored: (ProjectedRoot & { score: number; evidence: number })[]): void {
      scored.sort((a, b) =>
        (b.own === a.own ? 0 : b.own > a.own ? 1 : -1) ||
        (b.feat === a.feat ? 0 : b.feat > a.feat ? 1 : -1) ||
        (b.score - a.score) ||
        (a.evidence - b.evidence));
      for (const item of scored) {
        const prev = tiers.length ? tiers[tiers.length - 1] : undefined;
        if (prev && prev.own === item.own && prev.feat === item.feat &&
            (sourceTiers || prev.score === item.score && prev.evidence === item.evidence)) {
          prev.roots.push(item.root);
        } else {
          tiers.push({ own: item.own, feat: item.feat, score: item.score, evidence: item.evidence, roots: [item.root] });
        }
      }
    }
    function scoreRoot(item: ProjectedRoot) {
      const b = bound(item.root);
      return { root: item.root, own: item.own, feat: item.feat, score: b.score, evidence: b.evidence };
    }
    if (features !== undefined && closedRoots.length) {
      if (!projectRootRanks || closedRoots.length === 1) {
        appendTiers(closedRoots.map(root => {
          const b = bound(root);
          const own = ownedSourceBound?.(root.active);
          return { root, own: own ?? Infinity, feat: featureBound(root), score: b.score, evidence: b.evidence };
        }));
      } else {
        // Source and feature bounds strictly precede score. Compute only the
        // leading block's score proofs; retain every other root for release.
        let maxOwned = -Infinity, maxFeatures = -Infinity;
        const projected = closedRoots.map(root => {
          const own = ownedSourceBound?.(root.active) ?? Infinity, feat = featureBound(root);
          if (own > maxOwned || (own === maxOwned && feat > maxFeatures)) {
            maxOwned = own; maxFeatures = feat;
          }
          return { root, own, feat };
        });
        const leading = [];
        for (const item of projected) {
          if (item.own === maxOwned && item.feat === maxFeatures) leading.push(scoreRoot(item));
          else (deferredRanks ??= []).push(item);
        }
        appendTiers(leading);
      }
    }
    let preferred: Set<ConstraintNode> | undefined;
    let skippedOptimalEdge = false;
    // For non-integral families bound the actual omitted subforest. Every
    // omitted proof first crosses a locally lower edge, either here or under
    // an otherwise maximal edge. Preserve the original operand order because
    // a descendant's strict loss can round to a tie at the root. Evidence is
    // a separate lower bound over *all* proofs, including rounded ties.
    function omitted(node: ConstraintNode): { score: number; minEvidence: number } {
      if (node.omitted) return node.omitted;
      const choices = nativeSigns(node);
      if (choices) {
        let minEvidence = Infinity;
        for (const sign of choices) minEvidence = Math.min(minEvidence, evidenceLength(sign));
        return node.omitted = { score: -Infinity, minEvidence };
      }
      const ranking = node.producer?.ranking;
      if (!ranking) return node.omitted = { score: Infinity, minEvidence: 0 };
      const scoreInc = ranking.scoreIncrement;
      const top = bound(node).score;
      let score = -Infinity, minEvidence = Infinity;
      for (const edge of node.edges) {
        const a = bound(edge.left), b = bound(edge.right);
        const l = omitted(edge.left), r = omitted(edge.right);
        const total = a.score + b.score + scoreInc;
        if (total < top) score = Math.max(score, total);
        else {
          if (l.score !== -Infinity) score = Math.max(score, l.score + b.score + scoreInc);
          if (r.score !== -Infinity) score = Math.max(score, a.score + r.score + scoreInc);
        }
        minEvidence = Math.min(minEvidence, l.minEvidence + r.minEvidence + ranking.evidenceIncrement);
      }
      return node.omitted = { score, minEvidence };
    }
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
    // A node can enter optimal support and later full support. Each
    // transition visits its packed edges once across all root tiers.
    let completeSupport: Set<ConstraintNode> | undefined;
    function collectTierNodes(tierRoots: readonly ConstraintNode[], target: Set<ConstraintNode>,
      optimalEdgesOnly: boolean, additional?: ConstraintNode[]): void {
      // When distributed arguments separate source tiers, a higher tier
      // can be infeasible. Exhaust its full support before descending. Leaving
      // a lower-score edge live would require reopening that source tier.
      if (sharedSources || sourceTiers) optimalEdgesOnly = false;
      const pending: ConstraintNode[] = tierRoots.slice();
      // Full dependency closure must revisit previously optimal-only nodes.
      const seen = optimalEdgesOnly ? target : (completeSupport ??= new Set<ConstraintNode>());
      while (pending.length) {
        const node = pending.pop()!;
        if (seen.has(node)) continue;
        if (additional && !target.has(node)) additional.push(node);
        seen.add(node);
        target.add(node);
        const nodeScore = optimalEdgesOnly ? bound(node).score : -Infinity;
        for (const edge of node.edges) {
          if (optimalEdgesOnly && bound(edge.left).score + bound(edge.right).score + (node.producer?.ranking?.scoreIncrement ?? Infinity) < nodeScore) {
            skippedOptimalEdge = true;
            continue;
          }
          // Demand is the union of all supported contexts. Leave incident
          // edges intact for other contexts and for fragment queries.
          if (selection && isNativeNode(edge.left) && !isNativeNode(edge.right)) {
            const excluded = selection.incompatibleRight(project(edge.left));
            if (excluded && excluded === project(edge.right)) continue;
          }
          pending.push(edge.left);
          pending.push(edge.right);
        }
      }
    }
    if (features !== undefined && tiers.length) {
      preferred = new Set<ConstraintNode>();
      collectTierNodes(tiers[0].roots, preferred, true);
      if (preferred.size === nodes.length && !skippedOptimalEdge && !deferredRanks && tiers.length === 1 && closedRoots.length === roots.length) {
        preferred = undefined;
      } else {
        stats.goalNodes += preferred.size;
      }
    }
    let earliestNative: AgendaOrder | undefined;
    if (features !== undefined) for (const node of leaves) {
      for (const sign of nativeSigns(node)!) {
        const order = orders.get(sign)!.first;
        if (!earliestNative || compareAgendaOrder(order, earliestNative) < 0) earliestNative = order;
      }
    }
    // A complete reader never needs leaves in a separate component.
    // Delay classifying components until a disconnected leaf is present.
    const detached = carrierComponents ?? (carrierComponents = fragmentComponents(carrierLeaves, limit));
    // A direct rank witness and the live agenda ask the same production.
    // Verify admission before use. The direct reader accepts all mothers,
    // so only a ranked competition can leave an unmaterialized proposal.
    let deferredMother: ((consumer: HpsgMotherAcceptance) => HpsgSign | undefined) | undefined;
    // A paused fragment reader can resume after the chart changed.
    // A mixed snapshot cannot certify another selection's approvals.
    function resumeAdmission() {
      if (wave?.unchanged && !wave.unchanged()) {
        wave.unchanged = unchangedAdmission = undefined;
        inheritedAdmission = false;
      }
    }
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
    function derive(left: HpsgSign, right: HpsgSign, accept: HpsgMotherAcceptance,
      pendingAccept?: { called: boolean }, order?: AgendaOrder, replay = false) {
      resumeAdmission();
      if (currentPair && !currentPair(rule, left, right, accept)) {
        immutable = false;
        return;
      }
      // Only a previously admitted visit with these very witnesses can
      // carry eligibility across a certified unchanged chart snapshot.
      // A refusal, a new witness or an opaque guard requires a live read.
      if (liveAdmits) {
        if (!guarded) {
          guarded = true;
          inheritedAdmission = previous?.unchanged?.();
          unchangedAdmission = inheritedAdmission ? previous!.unchanged : production.unchangedAdmission?.(context);
          if (wave) wave.unchanged = unchangedAdmission;
        }
        const known = inheritedAdmission && replay;
        const eligible = known || liveAdmits(context, left, right);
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
        if (order) proof.visit = visit(order);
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
        table.set(key, deduction === false ? false : { left, right, mother: deduction, visit: visit(order) });
      }
      return sign;
    }
    function execute(initialWanted?: Set<ConstraintNode>) {
      const wanted = direct ? requested : initialWanted;
      if (direct && initialWanted) for (const node of initialWanted) requested.add(node);
      else if (direct) {
        // A complete first tier may already have discharged this traversal.
        // Transfer those same descendants when joining the common demand.
        if (completeSupport) for (const node of completeSupport) requested.add(node);
        collectTierNodes(closedRoots, requested, false);
      }
      const executionLeaves = leaves;
      const executionNodes = nodes;
      const deferred = new NativeDemandLedger<ConstraintNode | ConstraintEdge, Work, Operand>();
      const deferredEdges = new Map<ConstraintNode, Set<ConstraintEdge>>();
      function deferAt(node: ConstraintNode, edge?: ConstraintEdge): ConstraintNode | ConstraintEdge {
        if (!edge) return node;
        let edges = deferredEdges.get(node);
        if (!edges) deferredEdges.set(node, edges = new Set());
        edges.add(edge);
        return edge;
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
      const prepareAccept: (...args: [...Parameters<HpsgMotherAcceptance>, observed?: HpsgFeatureValue]) => boolean =
          (type, start, end, synsem, consumed, score, evidence, _view, support, traits, observed) => {
        if (!traits || !support && consumed !== end - start) return true;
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
              const sign = prior[0].sign;
              cell.set(hashes.typedHash(sign.type, sign, hashes.packingHash(sign.synsem) ^ hashes.signSource(sign)), prior);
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
        const hash = hashes.typedHash(type, traits, hashes.packingHash(synsem) ^ source);
        const bucket = cell.get(hash);
        pendingAccept.cell = cell;
        pendingAccept.hash = hash;
        pendingAccept.bucket = bucket;
        pendingAccept.replacement = undefined;
        pendingAccept.replacementIndex = -1;
        if (bucket) for (let index = 0; index < bucket.length; index++) {
          const prior = bucket[index];
          if (!prior.live || prior.node.producer !== pendingAccept.producer || !hashes.sameTraits(prior.sign, type, traits) ||
              projectedFeatures && !equalFeatureGraphs(projectedFeatures(prior.sign), observed) ||
              !hashes.equal(prior.sign.synsem, synsem) || hashes.signSource(prior.sign) !== source) continue;
          const cmp = compare(type, synsem, consumed, score, evidence, prior.sign);
          const priorOrder = orders.get(prior.sign);
          const order = pendingAccept.order!;
          if (cmp < 0 || cmp === 0 && (!priorOrder || compareAgendaOrder(order, priorOrder.created) >= 0)) {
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
      const accept: HpsgMotherAcceptance = projectedFeatures ? () => true : prepareAccept;
      Object.assign(accept, { sharedDaughterDemand: true as const });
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
          left.sign.span.start, left.sign.span.end, right.sign.span.end);
        if (!active) return;
        const key = cellKey(active);
        let node = getCell(left.sign.span.start, right.sign.span.end, key);
        if (!node) {
          // Unranked operands can compose on demand. A precomputed
          // domain must already contain every supported mother.
          if (features !== undefined && (!prefix || prefix[left.sign.span.start] && suffix![right.sign.span.end]))
            throw new Error("Constructive input escaped its declared partial constraint domain");
          node = { id: nodes.length, start: left.sign.span.start, end: right.sign.span.end, active, producer, edges: [] };
          setCell(left.sign.span.start, right.sign.span.end, key, node); record(node); stats.nodes++;
        }
        return node;
      }
      // Only current offers can activate an earlier successful visit.
      // Merge the already ordered subsequence with newly born events;
      // a resumed cursor, withdrawn witness or changed birth still uses
      // the current selection's ordinary admission and rank comparison.
      let fragmentLimit = limit + 1;
      function schedule(left: Operand, right: Operand, node: ConstraintNode | undefined, cursor?: Cursor,
        edge = cursor?.edge): boolean {
        const source = node?.producer ?? producer;
        const previous = source.previous;
        const proof = previous ? source.prior(left.sign, right.sign) : undefined;
        // A stable failed deduction has no mother, rank or continuation
        // to reconsider. Its port covers all interchangeable witnesses.
        if (proof === false) { stats.retainedFailures++; return false; }
        // A ranked demand needs the destination key for deferral. Otherwise
        // resolve a live posting only when the caller reads its next event.
        if (!node && wanted) {
          node = resolveMother(left, right);
          if (!node) return false;
        }
        const prior = proof?.visit;
        let replay = previous && replays.get(previous);
        if (previous && prior && prior.wave === previous && proof.left === left.sign && proof.right === right.sign &&
            (!wanted || !node || wanted.has(node)) && !replay?.has(prior.at)) {
          const event = prior.order;
          const a = orders.get(left.sign)!.created, b = orders.get(right.sign)!.created;
          if (event.kind === "phrase" && event.rule === source.rule &&
              !compareAgendaOrder(a, event.phase === 4 ? event.owner : event.partner) &&
              !compareAgendaOrder(b, event.phase === 4 ? event.partner : event.owner)) {
            if (lastEvent && compareAgendaOrder(event, lastEvent) < 0)
              throw new Error("An earlier visit preceded the current admission frontier");
            if (!replay) replays.set(previous, replay = new ActiveVisits(previous.size));
            replay.add(prior.at, { producer: source, left, right, node, edge, order: event, cursor, replay: true });
            stats.retainedVisits++;
            return true;
          }
        }
        const order = pairAgendaOrder(orders.get(left.sign)!.created, orders.get(right.sign)!.created, source.rule);
        if (wanted && node && !wanted.has(node) && !(fragmentLimit <= limit && (!direct && (!detached || detached.width(node) >= fragmentLimit)))) {
          deferred.event(deferAt(node, edge), { producer: source, left, right, node, edge, order }); stats.deferredConstructions++;
          return false;
        }
        if (lastEvent && compareAgendaOrder(order, lastEvent) < 0)
          throw new Error("A deferred construction was offered before its original admission event");
        push(queue, { producer: source, left, right, node, edge, order, cursor }); stats.queuedConstructions++;
        if (cursor?.resumed) { stats.deferredConstructions++; stats.releasedConstructions++; }
        return true;
      }
      interface DomainRow {
        values: Operand[];
        constructed?: Operand[];
        offers: WeakMap<LiveValue, Operand | false>;
        offer?: Operand;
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
        target?: ConstraintNode | ConstraintEdge, pendingInput = false) {
        // The original producing incidence, not only its packed mother,
        // owns both correlated daughter restrictions through every resumption.
        const edge = target && !("edges" in target) ? target : undefined;
        const mother = edge ? edge.mother : target as ConstraintNode | undefined;
        const source = mother?.producer ?? producer;
        const delivery = source.delivery, failures = source.failures;
        if (mother && failedGoals?.has(mother)) return;
        if (failures) {
          const port = delivery.port(value.sign, !onLeft);
          if (failures.row(port, !onLeft)) {
            if (entries.length === 1) {
              const row = failures.row(delivery.port(entries[0].sign, onLeft), onLeft);
              if (row?.partners.has(port)) {
                stats.excludedRuns++; stats.excludedPartners++;
                return;
              }
            } else {
              let parts = partitions?.get(entries);
              if (!parts) (partitions ??= new WeakMap()).set(entries, parts = { through: 0, groups: new Map() });
              while (parts.through < entries.length) {
                const item = entries[parts.through++];
                const row = failures.row(delivery.port(item.sign, onLeft), onLeft);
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
                } else delivery.select(value.sign, onLeft, part.items, post);
              }
              return;
            }
          }
        }
        delivery.select(value.sign, onLeft, entries, post);
        function post(group: Operand[]) {
          const length = group.length;
          if (!length) return;
          if (mother && (pendingInput || wanted && !wanted.has(mother))) {
            const ready = pendingInput && !!wanted?.has(mother);
            deferred.factor(deferAt(mother, edge), value, group, length, onLeft, ready);
            if (ready) {
              stats.inputCohorts++; stats.inputCohortUpper += length;
            } else {
              stats.deferredCohorts++; stats.deferredCohortUpper += length;
            }
          } else if (length === 1) {
            const neighbor = group[0];
            if (neighbor.live && (onLeft || !neighbor.nativePrior || isNativeNode(value.node)))
              schedule(onLeft ? neighbor : value, onLeft ? value : neighbor, mother, undefined, edge);
          } else {
            publishCohort(mother, { value, rows: group, through: length, onLeft }, false, edge);
          }
        }
      }
      function publishDeferred(work: Work): void {
        if (!work.left.live || !work.right.live) return;
        push(queue, work); stats.queuedConstructions++; stats.releasedConstructions++;
      }
      function request(keys: ConstraintNode[]) {
        const pending: (ConstraintNode | ConstraintEdge)[] = [];
        for (const node of keys) {
          pending.push(node);
          const edges = deferredEdges.get(node);
          if (edges) {
            deferredEdges.delete(node);
            for (const edge of edges) pending.push(edge);
          }
        }
        deferred.request(pending, publishDeferred, (target, group) => {
          const edge = "edges" in target ? undefined : target;
          const node = edge ? edge.mother! : target as ConstraintNode;
          const { fixed, rows, through, onLeft } = group;
          const resumed = !group.ready;
          // Fixed entries belong only to this consumed obligation. Compact
          // them before opening any partner; the posting itself is shared.
          let count = 0, admitsNative = onLeft;
          for (const value of fixed) if (value.live) {
            if (isNativeNode(value.node)) admitsNative = true;
            fixed[count++] = value;
          }
          if (!count) return;
          if (count === 1) {
            publishCohort(node, { value: fixed[0], rows, through, onLeft }, resumed, edge);
            return;
          }
          fixed.length = count;
          // Only copy a prefix with an actual withdrawal. A later replacement
          // is rechecked on delivery, including the active native-left slot.
          let kept: Operand[] | undefined;
          for (let i = 0; i < through; i++) {
            const value = rows[i];
            if (!value.live || !admitsNative && value.nativePrior) kept ??= rows.slice(0, i);
            else if (kept) kept.push(value);
          }
          if (kept) { group.rows = kept; group.through = kept.length; }
          if (!group.through) return;
          postings ??= new NativePostingOrder<Operand>(v => orders.get(v.sign)!.created);
          postings.pairs(group, node.producer!.rule, pairs => advance(node, { ...pairs, resumed, edge }));
        });
      }
      // A posting is already licensed by the actual daughter relation.
      // Queue one head per sorted run. The agenda compares those heads
      // against every other proof, including newly supported competitors.
      function publishCohort(node: ConstraintNode | undefined, factor: Cohort, resumed = true, edge?: ConstraintEdge): void {
        if (!factor.value.live) return;
        postings ??= new NativePostingOrder<Operand>(v => orders.get(v.sign)!.created);
        postings.visit(factor.value, factor.rows, factor.through, (rows, next, through) => {
          advance(node, { value: factor.value, onLeft: factor.onLeft,
            rows, next, through, resumed, edge });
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
          const neighbor = rows[cursor.next++];
          if (!neighbor.live || !onLeft && neighbor.nativePrior && !isNativeNode(value.node)) continue;
          if (schedule(onLeft ? neighbor : value, onLeft ? value : neighbor, node, cursor)) return;
        }
      }
      // Each direction publishes a single operand for the lifetime of
      // its state. Later proofs join that factor, never the partner rows.
      // Native leaves cannot withdraw while a selection is running.
      function publish(value: LiveValue, left: boolean, scope: object,
        source = producer): Operand | undefined {
        const support = source.plan.ports ? source.delivery.factor(value, left, scope) : undefined;
        if (support && support.current() !== value) return;
        if (isNativeNode(value.node)) return value;
        const nativePrior = !left && Boolean(source.needsNativeLeft?.(value.sign));
        if (!support && !nativePrior) return value;
        const offer: Operand = { sign: value.sign, node: value.node, live: true,
          nativePrior, support, witness: value };
        (value.offers ??= []).push(offer);
        return offer;
      }
      function withdraw(offer: Operand) {
        // Only a witness already published when the representative
        // withdraws can inherit this consumer's pending demand.
        const state = offer.support;
        const next = state?.current(state.witnesses.length);
        if (!next) {
          offer.live = false;
          retireDaughter(offer);
          return;
        }
        offer.witness = next;
        (next.offers ??= []).push(offer);
      }
      // A node can feed different grammatical observers. Each observer keeps
      // its existing directional factor and live posting on the same node.
      function posted(value: LiveValue, left: boolean, source: ConstraintProducer): DomainRow {
        let active = domains!.get(source);
        if (!active) domains!.set(source, active = { left: [], right: [] });
        const side = left ? active.left : active.right;
        let row = side[value.node.id];
        if (!row) side[value.node.id] = row = { values: [], offers: new WeakMap() };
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
      function requestIncidence(edge: ConstraintEdge): void {
        if (!wanted?.has(edge.mother!)) return;
        // An existing demanded mother may already be marked complete by
        // the traversal. Its newly attached children, not the old mother,
        // must seed the retained demand closure.
        const additional: ConstraintNode[] = [];
        collectTierNodes([edge.left, edge.right], wanted, false, additional);
        if (additional.length) requestNodes(additional);
      }
      function receiveEdge(edge: ConstraintEdge): void {
        stats.deliveryIncidenceVisits++;
        // A newly licensed partial incidence observes each already-live
        // daughter through this consumer's existing directional factors.
        for (const value of liveInputs(edge.left)) if (value.live) posted(value, true, producer);
        for (const value of liveInputs(edge.right)) if (value.live) posted(value, false, producer);
        const active = domains!.get(producer);
        const left = active?.left[edge.left.id]?.values;
        const right = active?.right[edge.right.id];
        if (left?.length && right?.values.length) {
          const following = !isNativeNode(edge.left) && right.constructed || right.values;
          // Accumulate the original input factors before releasing their
          // first ordered pair. The ledger shares equal partner rows and
          // the existing posting cursor never opens their Cartesian product.
          if (left.length <= following.length) {
            for (const value of left) if (value.live) connect(value, following, false, edge, true);
          } else {
            for (const value of following) if (value.live) connect(value, left, true, edge, true);
          }
          if (!wanted || wanted.has(edge.mother!)) request([edge.mother!]);
        }
        // Request while the current width is still active, even when one
        // or both children have not published any live operand yet.
        requestIncidence(edge);
      }
      function deliver(value: LiveValue, incidence?: ConstraintIncidence) {
        const node = value.node;
        for (let edge = incidence?.asRight; edge;) {
          stats.deliveryIncidenceVisits++;
          const source = producer;
          const right = posted(value, false, source).offer;
          if (!right) { edge = edge.nextRight; continue; }
          const skip: FailedRun | undefined = edge.failedLeft;
          if (skip && skip.row.prefix === skip.prefix && skip.row.partners.has(source.port(right.sign, false))) {
            stats.excludedRuns++; stats.excludedPartners += skip.count;
            edge = skip.after;
            continue;
          }
          const prior = domains!.get(source)?.left[edge.left.id]?.values;
          if (prior && (!right.nativePrior || isNativeNode(edge.left))) connect(right, prior, true, edge);
          edge = edge.nextRight;
        }
        for (let edge = incidence?.asLeft; edge;) {
          stats.deliveryIncidenceVisits++;
          const source = producer;
          const left = posted(value, true, source).offer;
          if (!left) { edge = edge.nextLeft; continue; }
          const skip: FailedRun | undefined = edge.failedRight;
          if (skip && skip.row.prefix === skip.prefix && skip.row.partners.has(source.port(left.sign, true))) {
            stats.excludedRuns++; stats.excludedPartners += skip.count;
            edge = skip.after;
            continue;
          }
          const row = domains!.get(source)?.right[edge.right.id];
          const following = row && (!isNativeNode(node) && row.constructed || row.values);
          if (following?.length) connect(left, following, false, edge);
          edge = edge.nextLeft;
        }
        // A later fragment may add the first incidence at this boundary.
        if (detached && byEnd[node.start] && (!roles || operandRoles(node).right)) posted(value, false, producer);
        if (detached && byStart[node.end] && (!roles || operandRoles(node).left)) posted(value, true, producer);
      }
      function admit(value: LiveValue, incidence?: ConstraintIncidence) {
        const { start, end } = value.sign.span;
        if (domains) { deliver(value, incidence); return; }
        const nativeOnly = !!(start && !isNativeNode(value.node) && needsNativeLeft?.(value.sign));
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
      function expand(nextRoots: readonly ConstraintNode[], optimalEdgesOnly: boolean) {
        if (!wanted) return;
        const additional: ConstraintNode[] = [];
        collectTierNodes(nextRoots, wanted, optimalEdgesOnly, additional);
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
            if (direct ? wanted!.has(node) : isNativeNode(node) ? !deferredLeaves.has(node) : !wanted || wanted.has(node)) return;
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
              const newlyRequested: ConstraintNode[] = [];
              for (const key of keys) if (!wanted!.has(key)) {
                wanted!.add(key);
                newlyRequested.push(key);
                // Only edges appended after this tier was scheduled can
                // introduce missing support. Existing alternatives must
                // retain their lazy agenda release, not all open now.
                const indexed = scheduled.get(key)!;
                for (let i = indexed; i < key.edges.length; i++) {
                  const { left, right } = key.edges[i];
                  collectTierNodes([left, right], wanted!, false, newlyRequested);
                }
              }
              if (newlyRequested.length) requestNodes(newlyRequested);
            } else {
              if (wanted) {
                for (const key of keys) wanted.add(key);
                request(keys);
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
              level.sort((a, b) => position(a[0]) - position(b[0]));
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
        if (work.cursor) {
          cursorReleases.push({ producer, node: domains ? work.node : undefined, cursor: work.cursor });
          // A deferred continuation resumes one event, never its siblings.
          work.cursor = undefined;
        }
        if (!work.left.live || !work.right.live) return undefined;
        const left = work.left.witness ?? work.left, right = work.right.witness ?? work.right;
        const source = work.node?.producer ?? producer;
        if (left.sign !== work.left.sign || right.sign !== work.right.sign) {
          const order = pairAgendaOrder(orders.get(left.sign)!.created, orders.get(right.sign)!.created, source.rule);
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
        const sign = source.realize(left.sign, right.sign, accept, pendingAccept, work.order,
          work.replay && left.sign === work.left.sign && right.sign === work.right.sign);
        if (!sign) { stats.rejected++; return undefined; }
        if (allowContinuation && !source.continues(sign, left.sign, right.sign)) {
          push(deferredContinuations, work); stats.continuationDeferrals++;
          return undefined;
        }
        if (!pendingAccept.called && !prepareAccept(sign.type, sign.span.start, sign.span.end, sign.synsem,
            sign.consumedTokenIndices.length, sign.score, evidenceLength(sign), undefined, sign, sign,
            projectedFeatures?.(sign))) return undefined;
        const replacement = pendingAccept.replacement;
        // Retain this accepted event itself; cursor resumption already owns
        // a separate continuation. Capture the actual witnesses before an
        // offer can be rebound by a later withdrawal.
        work.left = left; work.right = right;
        const value: LiveValue = { sign, node: work.node, source: work, live: true,
          slot: replacement ? replacement.slot : source === producer ? output.length : -1 };
        const priorFirst = replacement ? orders.get(replacement.sign)!.first : undefined;
        const firstOrder = priorFirst && compareAgendaOrder(priorFirst, work.order) <= 0 ? priorFirst : work.order;
        orders.set(sign, { created: work.order, first: firstOrder });
        if (replacement) {
          replacement.live = false;
          for (const offer of replacement.offers ?? []) withdraw(offer);
          retireDaughter(replacement);
          if (value.slot >= 0) output[value.slot] = sign;
          pendingAccept.bucket![pendingAccept.replacementIndex] = value;
        } else {
          if (value.slot >= 0) output.push(sign);
          stats.accepted++;
          if (pendingAccept.bucket) pendingAccept.bucket.push(value); else pendingAccept.cell!.set(pendingAccept.hash, [value]);
        }
        if (source === producer && sign.span.start === 0 && sign.span.end === limit) completed.push(value);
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
            const upper = bound(value.node), sign = value.sign;
            if (sign.score !== upper.score || evidenceLength(sign) !== upper.evidence)
              push(improving, { value, order: orders.get(sign)!.first });
          }
          while (improving.length && !improving[0].value.live) pop(improving);
          if (improving.length && compareAgendaOrder(improving[0].order, first) < 0)
            first = improving[0].order;
        }
        for (const node of closedRoots) {
          const own = ownedSourceBound?.(node.active);
          const feat = featureBound(node);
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
          // Once this demanded domain is exhausted it has no unseen optimal-edge values.
          // Outside the integer proof use the original upper score. A smaller
          // descendant bound can round up to a tie in an enclosing sum.
          if (isDemanded) {
            if (hasWork() && !dominates({ rule, ownedSource: own, features: feat, maximumFeatures, ...b, first }))
              return false;
            if (skippedOptimalEdge && wanted) {
              const oldLimit = b.score - 1;
              const residual = unitScoreGap ? undefined : omitted(node);
              // Preserve every demand already required by the old bound.
              const tighter = residual && residual.score > oldLimit ? residual : undefined;
              if (!dominates({ rule, ownedSource: own, features: feat, maximumFeatures,
                score: tighter ? tighter.score : oldLimit, evidence: tighter ? tighter.minEvidence : 0,
                first: earliestNative! })) return false;
            }
            continue;
          }
          if (!dominates({ rule, ownedSource: own, features: feat, maximumFeatures, ...b, first: earliestNative! })) return false;
        }
        if (maximumFeatures === Infinity) {
          // A general-family certificate must hold for the final original-order
          // fold, after every requested construction has settled. Include all
          // undemanded roots and any demanded root still owing skipped edges.
          if (hasWork()) return false;
          let remaining = false, sourceUpper: number | undefined = -Infinity;
          if (wanted) for (const node of closedRoots) {
            if (wanted.has(node) && !skippedOptimalEdge) continue;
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
        request(keys: ConstraintNode[]) {
          request(keys);
          for (const node of keys) if (deferredLeaves.has(node)) admitLeaf(node);
        },
        certified,
        expand,
        fragments
      };
    }
    function tryFirstNative(dominatesCandidate: (sign: HpsgSign, upper: HpsgUnpackBound) => boolean): HpsgSign | undefined {
      // A failed rank proof leaves its exact deductions available for
      // ordinary admission, with all competing obligations intact.
      if (!completeInterfaces || !direct || !envelope?.scope || features === undefined ||
          !Number.isFinite(maximumFeatures) || !closedRoots.length) return;
      const material = new WeakMap<NativeDerivation<ConstraintNode>, HpsgSign | false>();
      const nativeAcceptance: HpsgMotherAcceptance = Object.assign(() => true, { sharedDaughterDemand: true as const });
      if (stable) values ??= new WeakMap();
      let frozenBody: ConstraintNode | undefined;
      const nativeSnapshots = new WeakMap<ConstraintNode, readonly HpsgSign[]>();
      function snapshot(node: ConstraintNode): readonly HpsgSign[] | undefined {
        const prior = nativeSnapshots.get(node);
        if (prior) return prior;
        const choices = nativeSigns(node);
        if (choices) nativeSnapshots.set(node, choices);
        return choices;
      }
      function selectedLeaf(proof: NativeDerivation<ConstraintNode>): HpsgSign | undefined {
        const choices = snapshot(proof.node);
        if (!choices) return;
        if (proof.node.leaf) return choices[0];
        const choice = proof.leafChoice;
        if (choice === undefined || !choices[choice]) throw new TypeError("Missing native choice in source proof");
        return choices[choice];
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
        if (native) return native;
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
        for (const sign of choices) {
          const order = orders.get(sign)?.created;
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
      const observationScope = (node: ConstraintNode) => node.producer!.plan;
      const readDerivations = nativeDerivationReader({
        leaf, observe, observationScope, ruleIndex: sourceRule, daughters: node => node.edges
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
        if (choices) for (const sign of choices) if (matchesWitness(sign)) { nativeWitness = true; break; }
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
          for (const sign of choices) if (matchesWitness(sign)) matching.push(sign);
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
          for (const sign of choices) if (sign.score === upper.score) best.push(sign);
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
        leaf, observe, observationScope, ruleIndex: sourceRule, daughters: node => node.edges,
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
            failedGoals = new Set(closedRoots);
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
          if (chooseObserved(sign, observed, selected)) { observed = sign; observedPlan = plan; }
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
          if (!dominatesCandidate(sign, { rule, ...b, ownedSource: ownedSourceBound?.(root.active),
              features: featureBound(root), maximumFeatures, first: unseen ?? plan.order })) return;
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
    return { output,
      prepare,
      start() { prepare().start(); },
      receive(value: LiveValue, incidence?: ConstraintIncidence) { activeAgenda().receive(value, incidence); },
      receiveEdge(edge: ConstraintEdge) { activeAgenda().receiveEdge(edge); },
      discover(node: ConstraintNode) { activeAgenda().discover(node); },
      request(nodes: ConstraintNode[]) { activeAgenda().request(nodes); },
      step(work: Work) { return activeAgenda().step(work); },
      resume(node: ConstraintNode | undefined, cursor: Cursor) { activeAgenda().resume(node, cursor); },
      complete(visit: (sign: HpsgSign) => void, dominates: (upper: HpsgUnpackBound) => boolean,
        canStop?: (ownedSourceUpper: number | undefined) => boolean,
        dominatesCandidate?: (sign: HpsgSign, upper: HpsgUnpackBound) => boolean): RootSelection | undefined {
        const cover = dominatesCandidate && witnessedCover();
        if (cover && completeInterfaces && dominatesCandidate!(cover.sign, cover.bound)) {
          stats.skippedRootDomains++;
          visit(cover.sign);
          return;
        }
        if (direct && features !== undefined && !closedRoots.length) return;
        resumeAdmission();
        const early = dominatesCandidate && tryFirstNative(dominatesCandidate);
        if (early) { visit(early); return; }
        const current = activeAgenda();
        let nextTier = 1, expanded = false;
        return {
          certified: () => current.certified(dominates, canStop),
          advance() {
            if (deferredRanks) {
              appendTiers(deferredRanks.map(scoreRoot));
              deferredRanks = undefined;
            }
            while (nextTier < tiers.length) {
              const tier = tiers[nextTier++];
              const own = tier.own === Infinity ? undefined : tier.own;
              if (dominates({ rule, ownedSource: own, features: tier.feat, maximumFeatures,
                  score: tier.score, evidence: tier.evidence, first: earliestNative! })) {
                nextTier = tiers.length;
                break;
              }
              current.expand(tier.roots, true);
              return true;
            }
            if (expanded) return false;
            expanded = true;
            current.expand(closedRoots, false);
            return true;
          }
        };
      },
      fragments() {
        resumeAdmission();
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
    carrierPaths = completeSpanPaths(limit, starts, ends, leaf => {
      const roles = leaf.roles!;
      return (leaf.start && roles.right || leaf.end < limit && roles.left) ? leaf : undefined;
    });
    // MUST_REMOVE_BEFORE_033_MERGE: Structural owns replacing whole viable graph closure
    // with the common demanded incidence frontier, or proving its native width bound.
    for (const seed of graphSeeds) seed();
    drainCarrier();
  }
  // The diagnostic consumer continues exactly the same readers.
  function readFragments(canStop?: (upper: number) => boolean,
    publish?: (slots: HpsgSign[], index: number) => void) {
    requireInterfaces();
    if (publish) for (const family of families) {
      const slots = family.output;
      for (let i = 0; i < slots.length; i++) publish(slots, i);
    }
    const readers = families.map(family => family.fragments());
    for (;;) {
      let upper = 0;
      for (const reader of readers) upper = Math.max(upper, reader.upper);
      if (!upper) return;
      if (canStop?.(upper)) {
        for (const reader of readers) reader.pending();
        return;
      }
      for (const reader of readers) if (reader.upper === upper) reader.read();
      requireInterfaces();
      const held = deferredContinuations[0];
      if (held || hasWork()) {
        let value: LiveValue | undefined;
        if (held && (!hasWork() || compareAgendaOrder(held.order, firstWork()!.order) < 0)) {
          stats.releasedContinuations++;
          value = stepWork(pop(deferredContinuations));
        } else value = stepWork();
        if (value && value.slot >= 0) publish?.(value.node.producer!.output, value.slot);
      }
    }
  }
  return { stats, get completeInterfaces() { return completeInterfaces; }, replaceBlocked, get extendClosed() { return extendClosed; }, get closedThrough() { return through; }, get output() {
      requireInterfaces();
      if (families.length === 1) return families[0].output;
      const values: HpsgSign[] = [];
      for (const family of families) for (const sign of family.output) values.push(sign);
      return values;
    },
    selectComplete(visit: (sign: HpsgSign) => void, dominates: (upper: HpsgUnpackBound) => boolean,
        canStop?: (ownedSourceUpper: number | undefined) => boolean,
      dominatesCandidate?: (sign: HpsgSign, upper: HpsgUnpackBound) => boolean) {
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
          if (value && value.sign.span.start === 0 && value.sign.span.end === limit) {
            requireInterfaces();
            visit(value.sign); check = true;
          }
          continue;
        }
        let expanded = false;
        for (const selection of selections) if (!selection.certified() && selection.advance()) expanded = true;
        if (!expanded) return;
        check = true;
      }
    },
    selectFragments: readFragments,
    all() { readFragments(); }
  };
}
