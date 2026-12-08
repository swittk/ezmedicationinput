import { compareAgendaOrder, pairAgendaOrder, type AgendaOrder, type SignAgendaOrder } from "./agenda-order";
import type { HpsgActiveConstraint, HpsgGrammar, HpsgMotherAcceptance, HpsgPhraseRule, HpsgSign, HpsgSynsem, HpsgType } from "./signature";
import { equalSynsemMeaning, NativeRelationAdmissionHash } from "./native-relation-admission";
import { HPSG_TYPE_SYSTEM } from "./type-system";

interface ConstraintNode {
  id: number; start: number; end: number; active: HpsgActiveConstraint; leaf?: HpsgSign;
  edges: { left: ConstraintNode; right: ConstraintNode }[];
  bound?: { score: number; evidence: number };
}
interface LiveValue { sign: HpsgSign; node: ConstraintNode; live: boolean; slot: number }
interface Work { left: LiveValue; right: LiveValue; node: ConstraintNode; order: AgendaOrder }
export interface HpsgUnpackBound {
  features: number; maximumFeatures: number; score: number; evidence: number; first: AgendaOrder;
}
type Prefer = (type: HpsgType, synsem: HpsgSynsem, consumed: number,
  score: number, evidence: number, incumbent: HpsgSign) => boolean;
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

/** Structural/filtering alternatives stay correlated on daughter edges.
 * Constructive obligations execute at their original FIFO admission event.
 * A complete selection stops execution only when every remaining root bound
 * is dominated; diagnostic forest access resumes this same agenda. */
export function constraintForest<TContext>(context: TContext, grammar: HpsgGrammar<TContext>,
  stagedRules: ReadonlySet<HpsgPhraseRule<TContext>>, native: HpsgSign[], limit: number,
  prefer: Prefer, orders: WeakMap<HpsgSign, SignAgendaOrder>) {
  const stats = { filteringPairs: 0, nodes: 0, edges: 0, demandedNodes: 0, actualFilteringPairs: 0,
    constructivePairs: 0, accepted: 0, rejected: 0, admissionRequests: 0, duplicateRefusals: 0,
    rankEligible: 0, maximumFeatures: 0, skippedRootDomains: 0, queuedConstructions: 0, goalNodes: 0, restarts: 0,
    resumptions: 0, deferredConstructions: 0, releasedConstructions: 0, releasedLeaves: 0, retainedValuesAtRelease: 0 };
  const meaningHashes = new NativeRelationAdmissionHash();
  const families: ReturnType<typeof buildFamily>[] = [];

  function buildFamily(rule: HpsgPhraseRule<TContext>, ruleIndex: number) {
    const production = rule.restricted!;
    const output: HpsgSign[] = [];
    const features = production.ranking?.memberFeatures(context, native);
    const spanStride = limit + 1;
    const nodes: ConstraintNode[] = [];
    const byStart: (ConstraintNode[] | undefined)[] = new Array<ConstraintNode[] | undefined>(spanStride);
    const byEnd: (ConstraintNode[] | undefined)[] = new Array<ConstraintNode[] | undefined>(spanStride);
    const cellsBySpan: (Map<string, ConstraintNode> | undefined)[] | undefined =
      limit <= 256 ? new Array<Map<string, ConstraintNode> | undefined>(spanStride * spanStride) : undefined;
    const cellsBySpanMap = cellsBySpan ? undefined : new Map<number, Map<string, ConstraintNode>>();
    const leaves: ConstraintNode[] = [];
    const getCell = (start: number, end: number, activeKey: string): ConstraintNode | undefined => {
      const span = start * spanStride + end;
      const map = cellsBySpan ? cellsBySpan[span] : cellsBySpanMap!.get(span);
      return map?.get(activeKey);
    };
    const setCell = (start: number, end: number, activeKey: string, node: ConstraintNode): void => {
      const span = start * spanStride + end;
      let map = cellsBySpan ? cellsBySpan[span] : cellsBySpanMap!.get(span);
      if (!map) {
        map = new Map<string, ConstraintNode>();
        if (cellsBySpan) cellsBySpan[span] = map;
        else cellsBySpanMap!.set(span, map);
      }
      map.set(activeKey, node);
    };
    const index = (node: ConstraintNode) => {
      nodes.push(node); (byStart[node.start] ??= []).push(node); (byEnd[node.end] ??= []).push(node);
    };
    for (const sign of native) {
      const active = production.classify(context, sign, nodes.length, features);
      if (!active) continue;
      const node = { id: nodes.length, start: sign.span.start, end: sign.span.end, active, leaf: sign, edges: [] };
      index(node); leaves.push(node);
    }
    const pair = (left: ConstraintNode, right: ConstraintNode) => {
      stats.filteringPairs++;
      const active = production.compose(context, left.active, right.active, left.start, left.end, right.end);
      if (!active) return;
      let node = getCell(left.start, right.end, active.key);
      if (!node) {
        node = { id: nodes.length, start: left.start, end: right.end, active, edges: [] };
        setCell(left.start, right.end, active.key, node); index(node); stats.nodes++;
      }
      node.edges.push({ left, right }); stats.edges++;
    };
    // A preliminary forest is useful only when a consumer can prove a rank
    // bound. Unbounded families ask these same partial constraints directly
    // from the constructive agenda, without first expanding every possibility.
    if (features !== undefined) for (let cursor = 0; cursor < nodes.length; cursor++) {
      const current = nodes[cursor];
      for (const neighbor of byEnd[current.start] ?? []) if (neighbor.id < current.id) pair(neighbor, current);
      for (const neighbor of byStart[current.end] ?? []) if (neighbor.id < current.id) pair(current, neighbor);
    }
    const featureBound = (node: ConstraintNode) => production.ranking!.featureBound?.(node.active) ??
      production.ranking!.memberCount(node.active) * features!;
    const roots: ConstraintNode[] = [];
    let maximumFeatures = 0;
    for (const node of nodes) if (!node.leaf && node.start === 0 && node.end === limit) {
      roots.push(node);
      if (features !== undefined) maximumFeatures = Math.max(maximumFeatures, featureBound(node));
    }
    if (features !== undefined) { stats.rankEligible++; stats.maximumFeatures = Math.max(stats.maximumFeatures, maximumFeatures); }
    function bound(node: ConstraintNode): { score: number; evidence: number } {
      if (node.bound) return node.bound;
      if (node.leaf) return node.bound = { score: node.leaf.score, evidence: node.leaf.evidence.length };
      let score = -Infinity, evidence = Infinity;
      for (const edge of node.edges) {
        const a = bound(edge.left), b = bound(edge.right);
        const candidate = a.score + b.score + production.ranking!.scoreIncrement;
        const proofs = a.evidence + b.evidence + production.ranking!.evidenceIncrement;
        if (candidate > score || candidate === score && proofs < evidence) { score = candidate; evidence = proofs; }
      }
      return node.bound = { score, evidence };
    }
    // Demand the complete alternatives with the greatest semantic feature
    // bound first. Every derivation edge feeding those roots remains live;
    // this does not choose a bracketing or discard a lower-scoring proof.
    let preferred: Set<ConstraintNode> | undefined;
    const pending: ConstraintNode[] = [];
    let lowerBoundExists = false;
    if (features !== undefined) for (const root of roots) {
      if (featureBound(root) === maximumFeatures) pending.push(root);
      else lowerBoundExists = true;
    }
    if (lowerBoundExists) {
      preferred = new Set<ConstraintNode>();
      while (pending.length) {
        const node = pending.pop()!;
        if (preferred.has(node)) continue;
        preferred.add(node);
        for (const edge of node.edges) { pending.push(edge.left); pending.push(edge.right); }
      }
      stats.goalNodes += preferred.size;
    }
    let earliestNative: AgendaOrder | undefined;
    if (features !== undefined) for (const node of leaves) {
      const order = orders.get(node.leaf!)!.first;
      if (!earliestNative || compareAgendaOrder(order, earliestNative) < 0) earliestNative = order;
    }
    function execute(wanted?: ReadonlySet<ConstraintNode>) {
      const queue: Work[] = [], deferred: Work[] = [];
      const actualStarts: (LiveValue[] | undefined)[] = new Array<LiveValue[] | undefined>(spanStride);
      const actualEnds: (LiveValue[] | undefined)[] = new Array<LiveValue[] | undefined>(spanStride);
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
      }
      const pendingAccept: PendingAcceptState = { called: false, hash: 0, replacementIndex: -1 };
      function resetPendingAccept(state: PendingAcceptState): void {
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
          if (!prefer(type, synsem, consumed, score, evidence, prior.sign)) { stats.duplicateRefusals++; return false; }
          pendingAccept.replacement = prior; pendingAccept.replacementIndex = index; break;
        }
        return true;
      };
      function offer(left: LiveValue, right: LiveValue) {
        if (!left.live || !right.live) return;
        stats.actualFilteringPairs++;
        const active = production.compose(context, left.node.active, right.node.active,
          left.sign.span.start, left.sign.span.end, right.sign.span.end);
        if (!active) return;
        let node = getCell(left.sign.span.start, right.sign.span.end, active.key);
        if (!node) {
          if (features !== undefined) throw new Error("Constructive input escaped its declared partial constraint domain");
          node = { id: nodes.length, start: left.sign.span.start, end: right.sign.span.end, active, edges: [] };
          setCell(left.sign.span.start, right.sign.span.end, active.key, node); nodes.push(node); stats.nodes++;
        }
        const order = pairAgendaOrder(orders.get(left.sign)!.created, orders.get(right.sign)!.created, ruleIndex);
        if (wanted && !wanted.has(node)) {
          deferred.push({ left, right, node, order }); stats.deferredConstructions++;
          return;
        }
        if (lastEvent && compareAgendaOrder(order, lastEvent) < 0)
          throw new Error("A deferred construction was offered before its original admission event");
        push(queue, { left, right, node, order }); stats.queuedConstructions++;
      }
      function admit(value: LiveValue) {
        const { start, end } = value.sign.span;
        const priors = actualEnds[start];
        if (priors) for (let i = 0; i < priors.length; i++) offer(priors[i], value);
        const followings = actualStarts[end];
        if (followings) for (let i = 0; i < followings.length; i++) offer(value, followings[i]);
        const startsBucket = actualStarts[start];
        if (startsBucket) startsBucket.push(value); else actualStarts[start] = [value];
        const endsBucket = actualEnds[end];
        if (endsBucket) endsBucket.push(value); else actualEnds[end] = [value];
      }
      for (const node of leaves) {
        if (wanted && !wanted.has(node)) deferredLeaves.push(node);
        else admit({ sign: node.leaf!, node, live: true, slot: -1 });
      }
      function release() {
        if (!wanted) return;
        wanted = undefined;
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
      function step(): LiveValue | undefined {
        const work = pop(queue);
        if (!work.left.live || !work.right.live) return undefined;
        if (lastEvent && compareAgendaOrder(work.order, lastEvent) < 0)
          throw new Error("Deferred construction events are not ordered");
        lastEvent = work.order;
        if (!demanded.has(work.node)) { demanded.add(work.node); stats.demandedNodes++; }
        stats.constructivePairs++;
        resetPendingAccept(pendingAccept);
        const sign = rule.combine(context, work.left.sign, work.right.sign, accept);
        if (!sign) { stats.rejected++; return undefined; }
        if (!pendingAccept.called && !accept(sign.type, sign.span.start, sign.span.end, sign.synsem,
            sign.consumedTokenIndices.length, sign.score, sign.evidence.length)) return undefined;
        const replacement = pendingAccept.replacement;
        const value: LiveValue = { sign, node: work.node, live: true, slot: replacement ? replacement.slot : output.length };
        orders.set(sign, { created: work.order, first: replacement ? orders.get(replacement.sign)!.first : work.order });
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
      function certified(dominates: (upper: HpsgUnpackBound) => boolean): boolean {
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
        for (const node of roots) {
          // Once this demanded domain is exhausted it has no unseen values.
          // Excluded roots retain a conservative priority before every phrase.
          if (!queue.length && (!wanted || wanted.has(node))) continue;
          const priority = wanted && !wanted.has(node) ? earliestNative! : first;
          if (!dominates({ features: featureBound(node), maximumFeatures, ...bound(node), first: priority })) return false;
        }
        stats.skippedRootDomains += roots.length;
        return true;
      }
      return {
        selectComplete(visit: (sign: HpsgSign) => void, dominates: (upper: HpsgUnpackBound) => boolean) {
          let check = true;
          while (queue.length) {
            if (check && certified(dominates)) return true;
            check = false;
            const value = step();
            if (value && value.sign.span.start === 0 && value.sign.span.end === limit) { visit(value.sign); check = true; }
          }
          return certified(dominates);
        },
        release,
        all() { while (queue.length) step(); }
      };
    }
    const agenda = execute(preferred);
    return { output,
      selectComplete(visit: (sign: HpsgSign) => void, dominates: (upper: HpsgUnpackBound) => boolean) {
        if (!agenda.selectComplete(visit, dominates)) {
          agenda.release(); agenda.selectComplete(visit, dominates);
        }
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
    selectComplete(visit: (sign: HpsgSign) => void, dominates: (upper: HpsgUnpackBound) => boolean) {
      for (const family of families) family.selectComplete(visit, dominates);
    },
    all() { for (const family of families) family.all(); }
  };
}
