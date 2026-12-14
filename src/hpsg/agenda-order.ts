/** Relative FIFO admission events. These are derivation provenance, not a
 * clinical score. A phrase event is ordered by the actual daughter being
 * processed, the agenda phase, its partner and the registered production. */
export type AgendaOrder = { readonly kind: "lexical"; readonly index: number } | {
  readonly kind: "phrase"; readonly owner: AgendaOrder; readonly phase: number;
  readonly partner: AgendaOrder; readonly rule: number; readonly serial: number;
};
/** A deferred window opens only after every sign through its owner has
 * completed both neighbor visits. The last sign itself has finished too. */
export const RELEASE_PHASE = 6;
export interface SignAgendaOrder { created: AgendaOrder; first: AgendaOrder }
type PhraseOrder = Extract<AgendaOrder, { kind: "phrase" }>;

interface OwnerChain {
  readonly depth: number;
  readonly origin: Extract<AgendaOrder, { kind: "lexical" }>;
}
const ownerChains = new WeakMap<AgendaOrder, OwnerChain>();
const ownerMetadata = Symbol("agenda-owner-chain");
type IndexedOrder = AgendaOrder & { readonly [ownerMetadata]?: OwnerChain };

/** Native events carry the immutable owner summary at creation. Copies
 * retain their visible fields and are indexed independently on demand. */
export function ownerChain(order: AgendaOrder): OwnerChain {
  return (order as IndexedOrder)[ownerMetadata] ?? ownerChains.get(order) ?? indexOwnerChain(order);
}
function indexOwnerChain(order: AgendaOrder): OwnerChain {
  const pending: PhraseOrder[] = [];
  let current = order, chain: OwnerChain | undefined;
  while (!(chain = (current as IndexedOrder)[ownerMetadata] ?? ownerChains.get(current))) {
    if (current.kind === "lexical") {
      chain = { depth: 0, origin: current };
      ownerChains.set(current, chain);
      break;
    }
    pending.push(current);
    current = current.owner;
  }
  for (let i = pending.length - 1; i >= 0; i--) {
    chain = { depth: chain!.depth + 1, origin: chain!.origin };
    ownerChains.set(pending[i], chain);
  }
  return chain!;
}

export function phraseAgendaOrder(owner: AgendaOrder, phase: number, partner: AgendaOrder,
  rule: number, serial: number): AgendaOrder {
  const inherited = ownerChain(owner);
  const event: AgendaOrder = { kind: "phrase", owner, phase, partner, rule, serial };
  Object.defineProperty(event, ownerMetadata, {
    value: { depth: inherited.depth + 1, origin: inherited.origin }
  });
  return event;
}

// Events are immutable. Store only pairs actually requested by a reader.
// Both axes are weak so one finished chart cannot retain another chart.
const comparedOrders = new WeakMap<AgendaOrder, WeakMap<AgendaOrder, number>>();

// Equality is transitive over immutable native event priorities. Union by
// size and path compression share its proof across separately built histories.
// Class records contain only parent links and sizes.
interface EqualOrderClass { parent?: EqualOrderClass; size: number }
const equalOrders = new WeakMap<AgendaOrder, EqualOrderClass>();
function orderClassRoot(value: EqualOrderClass): EqualOrderClass {
  let root = value;
  while (root.parent) root = root.parent;
  while (value.parent && value.parent !== root) {
    const next = value.parent;
    value.parent = root;
    value = next;
  }
  return root;
}
function joinEqualOrders(a: AgendaOrder, b: AgendaOrder): void {
  let left = equalOrders.get(a), right = equalOrders.get(b);
  if (!left) equalOrders.set(a, left = { size: 1 });
  if (!right) equalOrders.set(b, right = { size: 1 });
  left = orderClassRoot(left); right = orderClassRoot(right);
  if (left === right) return;
  if (left.size < right.size) { left.parent = right; right.size += left.size; }
  else { right.parent = left; left.size += right.size; }
}

function immediateOrder(a: AgendaOrder, b: AgendaOrder): number | undefined {
  if (a === b) return 0;
  if (a.kind === "lexical") return b.kind === "lexical" ? a.index - b.index : -1;
  if (b.kind === "lexical") return 1;
}

function directOrder(a: AgendaOrder, b: AgendaOrder): number | undefined {
  const immediate = immediateOrder(a, b);
  if (immediate !== undefined) return immediate;
  const x = a as PhraseOrder, y = b as PhraseOrder;
  const owner = immediateOrder(x.owner, y.owner);
  if (owner !== undefined) {
    if (owner) return owner;
    if (x.phase !== y.phase) return x.phase - y.phase;
    if (x.phase !== 2 && x.phase !== 4) return x.serial - y.serial;
    const partner = immediateOrder(x.partner, y.partner);
    if (partner !== undefined) return partner || x.rule - y.rule;
  }
  // Lexical events precede every phrase event. Different owner depths
  // are therefore decided before phase or partner, then the lexical root.
  const left = ownerChain(a), right = ownerChain(b);
  if (left.depth !== right.depth) return left.depth < right.depth ? -1 : 1;
  const origin = left.origin.index - right.origin.index;
  if (origin) return origin;
  // Constant-size leaf comparisons need no retained pair or continuation.
  const prior = comparedOrders.get(a)?.get(b);
  if (prior !== undefined) return prior;
  const firstClass = equalOrders.get(a), secondClass = firstClass && equalOrders.get(b);
  if (firstClass && secondClass && orderClassRoot(firstClass) === orderClassRoot(secondClass)) return 0;
}

export function compareAgendaOrder(a: AgendaOrder, b: AgendaOrder): number {
  const known = directOrder(a, b);
  if (known !== undefined) return known;
  // Owner and partner histories may share arbitrarily many subexpressions.
  // Evaluate each requested ordered pair once, using explicit continuations
  // so a long owner chain also remains independent of the JavaScript stack.
  const pending = [{ a: a as PhraseOrder, b: b as PhraseOrder, partner: false }];
  a = (a as PhraseOrder).owner; b = (b as PhraseOrder).owner;
  let result: number;
  for (;;) {
    const saved = directOrder(a, b);
    if (saved === undefined) {
      pending.push({ a: a as PhraseOrder, b: b as PhraseOrder, partner: false });
      a = (a as PhraseOrder).owner; b = (b as PhraseOrder).owner;
      continue;
    }
    result = saved;
    while (pending.length) {
      const frame = pending[pending.length - 1], x = frame.a, y = frame.b;
      if (!frame.partner) {
        if (!result) {
          if (x.phase !== y.phase) result = x.phase - y.phase;
          else if (x.phase !== 2 && x.phase !== 4) result = x.serial - y.serial;
          else {
            frame.partner = true;
            a = x.partner; b = y.partner;
            break;
          }
        }
      } else result = result || x.rule - y.rule;
      if (result === 0) joinEqualOrders(x, y);
      else {
        let rights = comparedOrders.get(x);
        if (!rights) comparedOrders.set(x, rights = new WeakMap());
        rights.set(y, result);
      }
      pending.pop();
    }
    if (!pending.length) return result;
  }
}
/** A release follows the owner's completed visit. An ordinary phrase
 * can still meet that owner during the visit that created it. */
export function visitBeforeBirth(visit: AgendaOrder, event: AgendaOrder): boolean {
  if (event.kind === "lexical") return false;
  const order = compareAgendaOrder(visit, event.owner);
  return order < 0 || order === 0 && event.phase === RELEASE_PHASE;
}
const pairOrders = new WeakMap<AgendaOrder, WeakMap<AgendaOrder, Map<number, AgendaOrder>>>();

export function pairAgendaOrder(left: AgendaOrder, right: AgendaOrder, rule: number): AgendaOrder {
  const rights = pairOrders.get(left), rules = rights?.get(right), prior = rules?.get(rule);
  if (prior) return prior;
  const leftFirst = compareAgendaOrder(left, right) < 0;
  const first = leftFirst ? left : right, later = leftFirst ? right : left;
  // The earlier daughter cannot visit a partner born after that visit. The
  // later daughter then owns the pair's first actual agenda opportunity.
  // At equal events the right daughter's phase two visit is first,
  // whether or not the two derivations share an order object.
  const onLeft = visitBeforeBirth(first, later) ? !leftFirst : leftFirst;
  const result = phraseAgendaOrder(onLeft ? left : right, onLeft ? 4 : 2,
    onLeft ? right : left, rule, 0);
  let row = rights;
  if (!row) pairOrders.set(left, row = new WeakMap());
  let byRule = rules;
  if (!byRule) row.set(right, byRule = new Map());
  byRule.set(rule, result);
  return result;
}
