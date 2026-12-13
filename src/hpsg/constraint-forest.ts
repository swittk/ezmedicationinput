import { compareAgendaOrder, pairAgendaOrder, type AgendaOrder, type SignAgendaOrder } from "./agenda-order";
import { DaughterRelationIndex } from "./daughter-relation";
import type { HpsgDaughterRelation, HpsgActiveConstraint, HpsgGrammar, HpsgMotherAcceptance, HpsgPhraseRule, HpsgSign, HpsgSynsem, HpsgType } from "./signature";
import { equalSynsemMeaning, NativeRelationAdmissionHash } from "./native-relation-admission";
import { HPSG_TYPE_SYSTEM } from "./type-system";

export type ForestDaughterRelations<TContext> = Map<HpsgPhraseRule<TContext>,
  HpsgDaughterRelation | readonly HpsgDaughterRelation[]>;

interface ConstraintEdge {
  left: ConstraintNode; right: ConstraintNode;
  mother?: ConstraintNode; nextLeft?: ConstraintEdge; nextRight?: ConstraintEdge;
}
interface ConstraintNode {
  id: number; start: number; end: number; active: HpsgActiveConstraint; leaf?: HpsgSign;
  edges: ConstraintEdge[];
  asLeft?: ConstraintEdge; asRight?: ConstraintEdge;
  selection?: number;
  roles?: { left: number; right: number };
  omitted?: { score: number; minEvidence: number };
  bound?: { score: number; evidence: number };
}
interface LiveValue {
  sign: HpsgSign; node: ConstraintNode; live: boolean; slot: number;
  nativePrior?: boolean;
}
interface Work { left: LiveValue; right: LiveValue; node: ConstraintNode; order: AgendaOrder }
export interface HpsgUnpackBound {
  ownedSource?: number;
  features: number; maximumFeatures: number; score: number; evidence: number; first: AgendaOrder;
}
type CompareDerivation = (type: HpsgType, synsem: HpsgSynsem, consumed: number,
  score: number, evidence: number, incumbent: HpsgSign) => number;
function push(queue: Work[], value: Work) {
  let index = queue.length; queue.push(value);
  while (index) {
    const parent = (index - 1) >> 1;
    if (compareAgendaOrder(value.order, queue[parent].order) >= 0) break;
    queue[index] = queue[parent]; index = parent;
  }
  queue[index] = value;
}
function pop(queue: Work[]): Work {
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
  admits?: (start: number, end: number) => boolean, deferredLeaves?: ReadonlySet<HpsgSign>,
  relations?: ForestDaughterRelations<TContext>,
  envelope?: { features: number; ownedSource: number; memberCount?(start: number, end: number): number | undefined; scope?: { bodyStart?: number; bodyEnd: number; complete: number }; localRankHeads?: ReadonlySet<HpsgSign> }) {
  const stats = { filteringPairs: 0, nodes: 0, edges: 0, demandedNodes: 0, actualFilteringPairs: 0,
    constructivePairs: 0, accepted: 0, rejected: 0, continuationDeferrals: 0, releasedContinuations: 0, admissionRequests: 0, duplicateRefusals: 0,
    rankEligible: 0, maximumFeatures: 0, skippedRootDomains: 0, queuedConstructions: 0, goalNodes: 0, restarts: 0,
    resumptions: 0, deferredConstructions: 0, releasedConstructions: 0, releasedLeaves: 0, retainedValuesAtRelease: 0 };
  const meaningHashes = new NativeRelationAdmissionHash();
  const families: ReturnType<typeof buildFamily>[] = [];

  function buildFamily(rule: HpsgPhraseRule<TContext>, ruleIndex: number) {
    const production = rule.restricted!;
    const scope = envelope?.scope;
    const bodyStart = scope?.bodyStart, bodyEnd = scope?.bodyEnd;
    const permitsScope = bodyStart === undefined || bodyEnd === undefined ? undefined :
      (start: number, end: number) => end <= bodyEnd || start >= bodyEnd || start === bodyStart;

    const relation = relations?.get(rule);
    const output: HpsgSign[] = [];
    const features = production.ranking?.memberFeatures(context, envelope?.localRankHeads?.size
      ? native.filter(sign => !envelope.localRankHeads!.has(sign)) : native);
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
    const index = (node: ConstraintNode) => {
      nodes.push(node); (byStart[node.start] ??= []).push(node); (byEnd[node.end] ??= []).push(node);
    };
    const sharedSources = production.ranking?.sharedSources?.(native, features);
    for (const sign of native) {
      if (deferredLeaves?.has(sign)) continue;
      const active = production.classify(context, sign, nodes.length, features, sharedSources);
      if (!active) continue;
      const node = { id: nodes.length, start: sign.span.start, end: sign.span.end, active, leaf: sign, edges: [] };
      index(node); leaves.push(node);
    }
    // Every complete binary derivation tiles [0, limit) with adjacent leaf
    // spans. A leaf can participate only if its start is reachable from 0
    // and its end can reach limit. Leave every original leaf in the live
    // inventory: these two indexes serve the preliminary proof only.
    let prefix: Uint8Array | undefined, suffix: Uint8Array | undefined;
    if (projectRootRanks && features !== undefined && leaves.length &&
        leaves.every(n => Number.isInteger(n.start) && Number.isInteger(n.end) &&
          n.start >= 0 && n.start < n.end && n.end <= limit)) {
      ({ prefix, suffix } = completeSpanPaths(limit, byStart, byEnd, leaf => leaf));
      // The loop above sees only leaves. Compact each bucket in place
      // without changing birth order or the identity numbers from classify.
      const compact = (bucket: ConstraintNode[]) => {
        let size = 0;
        for (const leaf of bucket) {
          if (prefix![leaf.start] && suffix![leaf.end]) bucket[size++] = leaf;
        }
        bucket.length = size;
      };
      for (let i = 0; i <= limit; i++) {
        if (byStart[i]) compact(byStart[i]!);
        if (byEnd[i]) compact(byEnd[i]!);
      }
    }
    // Active daughter terms of this native family completely determine
    // structural composition. Keep each correlated edge as one obligation
    // both for mother demand and for the two directions of live delivery.
    const direct = Boolean(prefix && suffix && production.nativeConstraintEdges?.(context));
    const roles = direct ? production.daughterRoles : undefined;
    const pair = (left: ConstraintNode, right: ConstraintNode) => {
      if (roles && !(left.roles!.left & right.roles!.right)) return;
      if (admits && !admits(left.start, right.end) ||
          permitsScope && !permitsScope(left.start, right.end)) return;
      // This domain proved the actual consequent supplies the external
      // modifier. A fragment ending before it cannot select the body.
      if (scope && left.end === scope.bodyEnd && right.end < scope.complete) return;
      stats.filteringPairs++;
      const active = production.compose(context, left.active, right.active, left.start, left.end, right.end);
      if (!active) return;
      // In the certified fixed-recipient domain, an interval between
      // the actual signed boundaries contains precisely those members.
      // A structural proposal with a different count cannot construct.
      const count = envelope?.memberCount?.(left.start, right.end);
      if (count !== undefined && production.ranking?.memberCount(active) !== count) return;
      let node = getCell(left.start, right.end, active.key);
      if (!node) {
        node = { id: nodes.length, start: left.start, end: right.end, active, edges: [] };
        setCell(left.start, right.end, active.key, node); index(node); stats.nodes++;
      }
      const edge: ConstraintEdge = { left, right };
      if (direct) {
        edge.mother = node;
        // In a mixed pair the native daughter enters once. Until its
        // activation there is no task for any constructed neighbour.
        if (left.leaf || !right.leaf) {
          edge.nextLeft = left.asLeft; left.asLeft = edge;
        }
        if (right.leaf || !left.leaf) {
          edge.nextRight = right.asRight; right.asRight = edge;
        }
      }
      node.edges.push(edge); stats.edges++;
    };
    // A preliminary forest is useful only when a consumer can prove a rank
    // bound. Unbounded families ask these same partial constraints directly
    // from the constructive agenda, without first expanding every possibility.
    if (features !== undefined) for (let cursor = 0; cursor < nodes.length; cursor++) {
      const current = nodes[cursor];
      if (prefix && (!prefix[current.start] || !suffix![current.end])) continue;
      if (roles) current.roles = roles(current.active);
      for (const neighbor of byEnd[current.start] ?? []) if (neighbor.id < current.id) pair(neighbor, current);
      for (const neighbor of byStart[current.end] ?? []) if (neighbor.id < current.id) pair(current, neighbor);
    }
    const originalFeatureBound = (node: ConstraintNode) => production.ranking!.featureBound?.(node.active) ??
      production.ranking!.memberCount(node.active) * features!;
    const featureBound = (node: ConstraintNode) => Math.min(originalFeatureBound(node), envelope?.features ?? Infinity);
    const nodeOwnedSourceBound = production.ranking?.ownedSourceBound;
    const familyOwnedSourceBound = envelope?.ownedSource ?? production.ranking?.familyOwnedSourceBound?.(context, native, features);
    const ownedSourceBound = familyOwnedSourceBound === undefined ? nodeOwnedSourceBound
      : (active: HpsgActiveConstraint): number => {
        const bound = nodeOwnedSourceBound?.(active);
        return bound === undefined ? familyOwnedSourceBound : Math.min(bound, familyOwnedSourceBound);
      };
    const isPending = production.ranking?.isPending;
    const roots: ConstraintNode[] = [];
    const closedRoots: ConstraintNode[] = [];
    let maximumFeatures = 0;
    for (const node of nodes) if (!node.leaf && node.start === 0 && node.end === limit) {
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
    let canContinue = closedRoots.length
      ? production.prepareContinuation?.(context, native, features) : undefined;
    // A discarded edge is strictly below its node bound. Only a safe
    // integer score lattice guarantees a full point of slack all the way
    // to the root. Caller grammars can assign fractional scores.
    let unitScoreGap = true;
    let evidenceInc = Infinity;
    function bound(node: ConstraintNode): { score: number; evidence: number } {
      if (node.bound) return node.bound;
      if (node.leaf) {
        const score = node.leaf.score;
        if (!Number.isSafeInteger(score)) unitScoreGap = false;
        return node.bound = { score, evidence: node.leaf.evidence.length };
      }
      let score = -Infinity, evidence = Infinity;
      for (const edge of node.edges) {
        const a = bound(edge.left), b = bound(edge.right);
        const sum = a.score + b.score, increment = production.ranking!.scoreIncrement;
        const candidate = sum + increment;
        if (unitScoreGap && (!Number.isSafeInteger(sum) || !Number.isSafeInteger(increment) ||
            !Number.isSafeInteger(candidate))) unitScoreGap = false;
        const stepEvidence = production.ranking!.evidenceIncrement;
        const proofs = a.evidence + b.evidence + stepEvidence;
        if (stepEvidence < evidenceInc) evidenceInc = stepEvidence;
        if (candidate > score || candidate === score && proofs < evidence) { score = candidate; evidence = proofs; }
      }
      return node.bound = { score, evidence };
    }
    // Demand the highest-bound complete root tier first, following only
    // score-optimal edges. Every deferred root and skipped non-optimal edge
    // remains live for exact release if the top tier does not certify best.
    interface RootTier { own: number; feat: number; score: number; evidence: number; roots: ConstraintNode[] }
    const tiers: RootTier[] = [];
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
            prev.score === item.score && prev.evidence === item.evidence) {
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
    const scoreInc = production.ranking?.scoreIncrement ?? 0;
    // For non-integral families bound the actual omitted subforest. Every
    // omitted proof first crosses a locally lower edge, either here or under
    // an otherwise maximal edge. Preserve the original operand order because
    // a descendant's strict loss can round to a tie at the root. Evidence is
    // a separate lower bound over *all* proofs, including rounded ties.
    function omitted(node: ConstraintNode): { score: number; minEvidence: number } {
      if (node.omitted) return node.omitted;
      if (node.leaf) return node.omitted = { score: -Infinity, minEvidence: bound(node).evidence };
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
        minEvidence = Math.min(minEvidence, l.minEvidence + r.minEvidence + evidenceInc);
      }
      return node.omitted = { score, minEvidence };
    }
    // A selection property is an entailment of the entire inside domain.
    // In particular, an optimal-only traversal cannot infer it by ignoring a
    // lower-ranked edge. No SYNSEM, edge decision or rank is stored here.
    const selection = direct ? production.selection : undefined;
    function project(node: ConstraintNode): number {
      if (node.selection !== undefined) return node.selection;
      if (node.leaf) return node.selection = selection!.leaf(node.active);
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
    function collectTierNodes(tierRoots: readonly ConstraintNode[], target: Set<ConstraintNode>, optimalEdgesOnly: boolean): void {
      // When distributed arguments separate source tiers, a higher tier
      // can be infeasible. Exhaust its full support before descending. Leaving
      // a lower-score edge live would require reopening that source tier.
      if (sharedSources) optimalEdgesOnly = false;
      const pending: ConstraintNode[] = tierRoots.slice();
      // Full dependency closure must revisit previously optimal-only nodes.
      const seen = optimalEdgesOnly ? target : new Set<ConstraintNode>();
      while (pending.length) {
        const node = pending.pop()!;
        if (seen.has(node)) continue;
        seen.add(node);
        target.add(node);
        const nodeScore = optimalEdgesOnly ? bound(node).score : -Infinity;
        for (const edge of node.edges) {
          if (optimalEdgesOnly && bound(edge.left).score + bound(edge.right).score + scoreInc < nodeScore) {
            skippedOptimalEdge = true;
            continue;
          }
          // Demand is the union of all supported contexts. Leave incident
          // edges intact for other contexts and for unrestricted release.
          if (selection && edge.left.leaf && !edge.right.leaf) {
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
      const order = orders.get(node.leaf!)!.first;
      if (!earliestNative || compareAgendaOrder(order, earliestNative) < 0) earliestNative = order;
    }
    function execute(initialWanted?: Set<ConstraintNode>) {
      let wanted: Set<ConstraintNode> | undefined = initialWanted;
      const queue: Work[] = [], deferred: Work[] = [], deferredContinuations: Work[] = [];
      const actualStarts: (LiveValue[] | undefined)[] = new Array<LiveValue[] | undefined>(spanStride);
      const actualEnds: (LiveValue[] | undefined)[] = new Array<LiveValue[] | undefined>(spanStride);
      // Split only the boundaries at which a constructed daughter requires
      // a native left operand. Keep those daughters available to later leaves,
      // including leaves admitted during unrestricted diagnostic release.
      const needsNativeLeft = features !== undefined && production.needsNativeLeft &&
        production.canDeferPartial?.(context) ? production.needsNativeLeft : undefined;
      interface NativeBoundary { priors: LiveValue[]; followings: LiveValue[] }
      let nativeBoundaries: (NativeBoundary | undefined)[] | undefined;
      const deferredLeaves: ConstraintNode[] = [];
      const phraseMeaningCells: (Map<number, LiveValue[]> | undefined)[] | undefined =
        limit <= 256 ? new Array<Map<number, LiveValue[]> | undefined>(spanStride * spanStride) : undefined;
      const phraseMeaningMap = phraseMeaningCells ? undefined : new Map<number, Map<number, LiveValue[]>>();
      const otherMeanings = new Map<string, Map<number, LiveValue[]>>();
      const demanded = new Set<ConstraintNode>(), completed: LiveValue[] = [];
      let lastEvent: AgendaOrder | undefined;
      interface PendingAcceptState {
        called: boolean;
        bucket?: LiveValue[];
        cell?: Map<number, LiveValue[]>;
        hash: number;
        replacement?: LiveValue;
        replacementIndex: number;
        order: AgendaOrder | undefined;
      }
      const pendingAccept: PendingAcceptState = { called: false, hash: 0, replacementIndex: -1, order: undefined };
      function resetPendingAccept(state: PendingAcceptState, order: AgendaOrder): void {
        state.order = order;
        state.called = false;
        state.bucket = undefined;
        state.cell = undefined;
        state.replacement = undefined;
        state.replacementIndex = -1;
      }
      const accept: HpsgMotherAcceptance = (type, start, end, synsem, consumed, score, evidence) => {
        stats.admissionRequests++;
        pendingAccept.called = true;
        const isPhrase = type === "phrase-sign" || HPSG_TYPE_SYSTEM.isSubtype(type, "phrase-sign");
        let cell: Map<number, LiveValue[]> | undefined;
        if (isPhrase) {
          const spanKey = start * spanStride + end;
          if (phraseMeaningCells) {
            cell = phraseMeaningCells[spanKey];
            if (!cell) phraseMeaningCells[spanKey] = cell = new Map<number, LiveValue[]>();
          } else {
            cell = phraseMeaningMap!.get(spanKey);
            if (!cell) { cell = new Map<number, LiveValue[]>(); phraseMeaningMap!.set(spanKey, cell); }
          }
        } else {
          const cellKey = `${type}:${start}:${end}`;
          cell = otherMeanings.get(cellKey);
          if (!cell) { cell = new Map<number, LiveValue[]>(); otherMeanings.set(cellKey, cell); }
        }
        const hash = meaningHashes.hash(synsem);
        const bucket = cell.get(hash);
        pendingAccept.cell = cell;
        pendingAccept.hash = hash;
        pendingAccept.bucket = bucket;
        pendingAccept.replacement = undefined;
        pendingAccept.replacementIndex = -1;
        if (bucket) for (let index = 0; index < bucket.length; index++) {
          const prior = bucket[index];
          if (!prior.live || !equalSynsemMeaning(prior.sign.synsem, synsem)) continue;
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
      Object.assign(accept, { sharedDaughterDemand: true as const });
      function offer(left: LiveValue, right: LiveValue) {
        if (!left.live || !right.live) return;
        if (admits && !admits(left.node.start, right.node.end) ||
            permitsScope && !permitsScope(left.node.start, right.node.end)) return;
        stats.actualFilteringPairs++;
        const active = production.compose(context, left.node.active, right.node.active,
          left.sign.span.start, left.sign.span.end, right.sign.span.end);
        if (!active) return;
        let node = getCell(left.sign.span.start, right.sign.span.end, active.key);
        if (!node) {
          // A diagnostic release may reach a partial span outside the
          // preliminary domain. Keep the check strict everywhere inside it.
          if (features !== undefined && (!prefix || prefix[left.sign.span.start] && suffix![right.sign.span.end]))
            throw new Error("Constructive input escaped its declared partial constraint domain");
          node = { id: nodes.length, start: left.sign.span.start, end: right.sign.span.end, active, edges: [] };
          setCell(left.sign.span.start, right.sign.span.end, active.key, node); nodes.push(node); stats.nodes++;
        }
        schedule(left, right, node);
      }
      function schedule(left: LiveValue, right: LiveValue, node: ConstraintNode) {
        const order = pairAgendaOrder(orders.get(left.sign)!.created, orders.get(right.sign)!.created, ruleIndex);
        if (wanted && !wanted.has(node)) {
          deferred.push({ left, right, node, order }); stats.deferredConstructions++;
          return;
        }
        if (lastEvent && compareAgendaOrder(order, lastEvent) < 0)
          throw new Error("A deferred construction was offered before its original admission event");
        push(queue, { left, right, node, order }); stats.queuedConstructions++;
      }
      // Every live span has an actual path of leaves. For adjacent spans,
      // their union has a complete outside path iff both do: each sibling
      // supplies the other's missing segment. Keep the compiled incidence
      // for this entire domain, including during unrestricted release.
      const domains = direct && prefix![limit]
        ? new Array<LiveValue[] | undefined>(nodes.length) : undefined;
      let detachedStarts: (LiveValue[] | undefined)[] | undefined;
      let detachedEnds: (LiveValue[] | undefined)[] | undefined;
      // Resolve constraints on the live operands, including partners
      // outside the compiled incidence graph. No deferred Work or active
      // product is created for an impossible binding. The pair agenda
      // orders every surviving construction before rule.combine executes.
      const index = relation && new DaughterRelationIndex<LiveValue>(relation);
      function connect(value: LiveValue, entries: LiveValue[], onLeft: boolean,
        mother?: ConstraintNode, onlyNative = false) {
        if (index) index.select(value.sign, onLeft, entries, post);
        else post(entries);
        function post(group: LiveValue[]) {
          const length = group.length;
          for (let i = 0; i < length; i++) {
            const neighbor = group[i];
            if (!neighbor.live || onlyNative && !neighbor.node.leaf ||
                !onLeft && neighbor.nativePrior && !value.node.leaf) continue;
            const left = onLeft ? neighbor : value, right = onLeft ? value : neighbor;
            if (mother) schedule(left, right, mother);
            else offer(left, right);
          }
        }
      }
      function deliver(value: LiveValue, nativePrior: boolean, active: (LiveValue[] | undefined)[]) {
        const node = value.node;
        for (let e = node.asRight; e; e = e.nextRight) {
          if (nativePrior && !e.left.leaf) continue;
          // All earlier partners are in the active domain. Future partners
          // can visit this same edge once the native value is present.
          if (node.leaf && !e.left.leaf) {
            e.nextLeft = e.left.asLeft; e.left.asLeft = e;
          }
          const prior = active[e.left.id];
          if (prior) connect(value, prior, true, e.mother!);
        }
        for (let e = node.asLeft; e; e = e.nextLeft) {
          if (node.leaf && !e.right.leaf) {
            e.nextRight = e.right.asRight; e.right.asRight = e;
          }
          const following = active[e.right.id];
          if (following) connect(value, following, false, e.mother!);
        }
        if (nativePrior) value.nativePrior = true;
        (active[node.id] ??= []).push(value);
      }
      function admit(value: LiveValue) {
        const { start, end } = value.sign.span;
        let priors = actualEnds[start];
        const nativeOnly = start && !value.node.leaf && needsNativeLeft?.(value.sign);
        const covered = domains && prefix![start] && suffix![end];
        if (covered) {
          deliver(value, Boolean(nativeOnly), domains!);
          // Only earlier disconnected partners need dynamic composition.
          const before = detachedEnds?.[start], after = detachedStarts?.[end];
          if (before) connect(value, before, true, undefined, Boolean(nativeOnly));
          if (after) connect(value, after, false);
        } else if (domains) {
          if (nativeOnly) value.nativePrior = true;
          ((detachedStarts ??= [])[start] ??= []).push(value);
          ((detachedEnds ??= [])[end] ??= []).push(value);
        }
        // A disconnected arrival still needs every eligible earlier partner.
        if (nativeOnly) {
          let boundary = nativeBoundaries?.[start];
          if (!boundary) {
            boundary = { priors: [], followings: [] };
            if (priors) for (const prior of priors) if (prior.node.leaf) boundary.priors.push(prior);
            (nativeBoundaries ??= [])[start] = boundary;
          }
          priors = boundary.priors;
        }
        if (!covered && priors) connect(value, priors, true);
        const followings = actualStarts[end];
        if (!covered && followings) connect(value, followings, false);
        const boundary = nativeBoundaries?.[end];
        if (boundary && value.node.leaf) {
          if (!covered) connect(value, boundary.followings, false);
          boundary.priors.push(value);
        }
        if (nativeOnly) nativeBoundaries![start]!.followings.push(value);
        else {
          const startsBucket = actualStarts[start];
          if (startsBucket) startsBucket.push(value); else actualStarts[start] = [value];
        }
        const endsBucket = actualEnds[end];
        if (endsBucket) endsBucket.push(value); else actualEnds[end] = [value];
      }
      for (const node of leaves) {
        if (wanted && !wanted.has(node)) deferredLeaves.push(node);
        else admit({ sign: node.leaf!, node, live: true, slot: -1 });
      }
      function expand(nextRoots: readonly ConstraintNode[], optimalEdgesOnly: boolean) {
        if (!wanted) return;
        const priorSize = wanted.size;
        collectTierNodes(nextRoots, wanted, optimalEdgesOnly);
        if (wanted.size === priorSize) return;
        stats.resumptions++; stats.retainedValuesAtRelease += output.length;
        lastEvent = undefined;
        let keptWork = 0;
        for (let i = 0; i < deferred.length; i++) {
          const work = deferred[i];
          if (wanted.has(work.node)) {
            push(queue, work); stats.queuedConstructions++; stats.releasedConstructions++;
          } else {
            deferred[keptWork++] = work;
          }
        }
        deferred.length = keptWork;
        // Only the native full-dependency expansion can postpone a leaf.
        // Earlier tiers and unrestricted release keep the original agenda.
        let discharged: ((alternative: HpsgSign) => boolean) | undefined;
        if (!optimalEdgesOnly && production.closedDependencies && deferredLeaves.length) {
          for (const value of completed) {
            if (!value.live || value.sign.consumedTokenIndices.length !== limit) continue;
            function* demandedLeaves() {
              for (const node of leaves) if (wanted!.has(node)) yield node.leaf!;
            }
            discharged = production.closedDependencies(context, value.sign, demandedLeaves());
            break;
          }
        }
        let keptLeaves = 0;
        const toAdmit: ConstraintNode[] = [];
        for (let i = 0; i < deferredLeaves.length; i++) {
          const leaf = deferredLeaves[i];
          if (wanted.has(leaf) && !discharged?.(leaf.leaf!)) toAdmit.push(leaf);
          else deferredLeaves[keptLeaves++] = leaf;
        }
        deferredLeaves.length = keptLeaves;
        for (const leaf of toAdmit) {
          admit({ sign: leaf.leaf!, node: leaf, live: true, slot: -1 }); stats.releasedLeaves++;
        }
      }
      function release() {
        if (!wanted) return;
        wanted = undefined;
        skippedOptimalEdge = false;
        stats.resumptions++; stats.retainedValuesAtRelease += output.length;
        // Release the retained original obligations, including those before the
        // demanded frontier. Accepted values and their actual daughter objects
        // stay in this execution; no production is restarted or copied.
        lastEvent = undefined;
        for (const work of deferred) {
          push(queue, work); stats.queuedConstructions++; stats.releasedConstructions++;
        }
        deferred.length = 0;
        for (const node of deferredLeaves) {
          admit({ sign: node.leaf!, node, live: true, slot: -1 }); stats.releasedLeaves++;
        }
        deferredLeaves.length = 0;
      }
      function resumeContinuations(): void {
        canContinue = undefined;
        if (!deferredContinuations.length) return;
        // Like releasing other undemanded edges, this resumes earlier native
        // events. Their original orders, live-parent checks and packing apply.
        lastEvent = undefined;
        for (const work of deferredContinuations) {
          push(queue, work); stats.queuedConstructions++; stats.releasedContinuations++;
        }
        deferredContinuations.length = 0;
      }
      function step(): LiveValue | undefined {
        const work = pop(queue);
        if (!work.left.live || !work.right.live) return undefined;
        if (lastEvent && compareAgendaOrder(work.order, lastEvent) < 0)
          throw new Error("Deferred construction events are not ordered");
        lastEvent = work.order;
        if (!demanded.has(work.node)) { demanded.add(work.node); stats.demandedNodes++; }
        stats.constructivePairs++;
        resetPendingAccept(pendingAccept, work.order);
        const sign = rule.combine(context, work.left.sign, work.right.sign, accept);
        if (!sign) { stats.rejected++; return undefined; }
        if (canContinue && !canContinue(sign.synsem)) {
          // This actual deduction cannot supply a complete result, but its
          // partial value can matter later. Retain the original obligation,
          // not a cached semantic result, for unrestricted native execution.
          deferredContinuations.push(work); stats.continuationDeferrals++;
          return undefined;
        }
        if (!pendingAccept.called && !accept(sign.type, sign.span.start, sign.span.end, sign.synsem,
            sign.consumedTokenIndices.length, sign.score, sign.evidence.length)) return undefined;
        const replacement = pendingAccept.replacement;
        const value: LiveValue = { sign, node: work.node, live: true, slot: replacement ? replacement.slot : output.length };
        const priorFirst = replacement ? orders.get(replacement.sign)!.first : undefined;
        const firstOrder = priorFirst && compareAgendaOrder(priorFirst, work.order) <= 0 ? priorFirst : work.order;
        orders.set(sign, { created: work.order, first: firstOrder });
        if (replacement) {
          replacement.live = false;
          output[value.slot] = sign;
          pendingAccept.bucket![pendingAccept.replacementIndex] = value;
        } else {
          output.push(sign); stats.accepted++;
          if (pendingAccept.bucket) pendingAccept.bucket.push(value); else pendingAccept.cell!.set(pendingAccept.hash, [value]);
        }
        if (sign.span.start === 0 && sign.span.end === limit) completed.push(value);
        admit(value);
        return value;
      }
      function certified(dominates: (upper: HpsgUnpackBound) => boolean,
        canStop?: (ownedSourceUpper: number | undefined) => boolean): boolean {
        if (features === undefined) return !queue.length && !wanted;
        let first = queue[0]?.order ?? earliestNative!;
        // An earlier full semantic slot may still receive a better derivation.
        // Keep its original priority live until its static derivation bound is met.
        for (const value of completed) {
          if (!value.live) continue;
          const upper = bound(value.node), sign = value.sign;
          if (sign.score === upper.score && sign.evidence.length === upper.evidence) continue;
          const earlier = orders.get(sign)!.first;
          if (compareAgendaOrder(earlier, first) < 0) first = earlier;
        }
        for (const node of closedRoots) {
          const own = ownedSourceBound?.(node.active);
          const feat = featureBound(node);
          if (deferredRanks && !node.bound && wanted && !wanted.has(node)) {
            // The rank comparator reaches these getters only after source
            // and feature ties. No synthetic score or repeated comparison.
            if (!dominates({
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
            if (queue.length && !dominates({ ownedSource: own, features: feat, maximumFeatures, ...b, first }))
              return false;
            if (skippedOptimalEdge && wanted) {
              const oldLimit = b.score - 1;
              const residual = unitScoreGap ? undefined : omitted(node);
              // Preserve every demand already required by the old bound.
              const tighter = residual && residual.score > oldLimit ? residual : undefined;
              if (!dominates({ ownedSource: own, features: feat, maximumFeatures,
                score: tighter ? tighter.score : oldLimit, evidence: tighter ? tighter.minEvidence : 0,
                first: earliestNative! })) return false;
            }
            continue;
          }
          if (!dominates({ ownedSource: own, features: feat, maximumFeatures, ...b, first: earliestNative! })) return false;
        }
        if (maximumFeatures === Infinity) {
          // A general-family certificate must hold for the final original-order
          // fold, after every requested construction has settled. Include all
          // undemanded roots and any demanded root still owing skipped edges.
          if (queue.length) return false;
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
        selectComplete(visit: (sign: HpsgSign) => void, dominates: (upper: HpsgUnpackBound) => boolean,
        canStop?: (ownedSourceUpper: number | undefined) => boolean) {
          let check = true;
          while (queue.length) {
            if (check && certified(dominates, canStop)) return true;
            check = false;
            const value = step();
            if (value && value.sign.span.start === 0 && value.sign.span.end === limit) { visit(value.sign); check = true; }
          }
          return certified(dominates, canStop);
        },
        expand,
        release,
        all() { resumeContinuations(); while (queue.length) step(); }
      };
    }
    const agenda = execute(preferred);
    return { output,
      selectComplete(visit: (sign: HpsgSign) => void, dominates: (upper: HpsgUnpackBound) => boolean,
        canStop?: (ownedSourceUpper: number | undefined) => boolean) {
        if (agenda.selectComplete(visit, dominates, canStop)) return;
        if (deferredRanks) {
          appendTiers(deferredRanks.map(scoreRoot));
          deferredRanks = undefined;
        }
        // Incrementally expand remaining tiers before falling back to full release.
        for (let t = 1; t < tiers.length; t++) {
          const tier = tiers[t];
          const own = tier.own === Infinity ? undefined : tier.own;
          if (dominates({ ownedSource: own, features: tier.feat, maximumFeatures,
              score: tier.score, evidence: tier.evidence, first: earliestNative! })) break;
          agenda.expand(tier.roots, true);
          if (agenda.selectComplete(visit, dominates, canStop)) return;
        }
        // Every closed complete result is reachable from these correlated
        // root edges. Only known native callbacks permit deferring unrelated
        // partial values; unknown/effectful capabilities keep their old order.
        if (production.canDeferPartial?.(context)) agenda.expand(closedRoots, false);
        else agenda.release();
        agenda.selectComplete(visit, dominates, canStop);
      },
      all() { agenda.release(); agenda.all(); }
    };
  }
  for (let index = 0; index < grammar.phraseRules.length; index++) {
    const rule = grammar.phraseRules[index];
    if (stagedRules.has(rule)) families.push(buildFamily(rule, index));
  }
  return { stats, get output() {
      if (families.length === 1) return families[0].output;
      const values: HpsgSign[] = [];
      for (const family of families) for (const sign of family.output) values.push(sign);
      return values;
    },
    selectComplete(visit: (sign: HpsgSign) => void, dominates: (upper: HpsgUnpackBound) => boolean,
        canStop?: (ownedSourceUpper: number | undefined) => boolean) {
      for (const family of families) family.selectComplete(visit, dominates,
        upper => families.length === 1 && Boolean(canStop?.(upper)));
    },
    all() { for (const family of families) family.all(); }
  };
}
