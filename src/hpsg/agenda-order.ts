/** Relative FIFO admission events. These are derivation provenance, not a
 * clinical score. A phrase event is ordered by the actual daughter being
 * processed, the agenda phase, its partner and the registered production. */
export type AgendaOrder = { kind: "lexical"; index: number } | {
  kind: "phrase"; owner: AgendaOrder; phase: number; partner: AgendaOrder; rule: number; serial: number;
};
/** A deferred window opens only after every sign through its owner has
 * completed both neighbor visits. The last sign itself has finished too. */
export const RELEASE_PHASE = 6;
export interface SignAgendaOrder { created: AgendaOrder; first: AgendaOrder }
export function compareAgendaOrder(a: AgendaOrder, b: AgendaOrder): number {
  if (a === b) return 0;
  if (a.kind === "lexical") return b.kind === "lexical" ? a.index - b.index : -1;
  if (b.kind === "lexical") return 1;
  const owner = compareAgendaOrder(a.owner, b.owner);
  if (owner) return owner;
  if (a.phase !== b.phase) return a.phase - b.phase;
  if (a.phase !== 2 && a.phase !== 4) return a.serial - b.serial;
  return compareAgendaOrder(a.partner, b.partner) || a.rule - b.rule;
}
/** A release follows the owner's completed visit. An ordinary phrase
 * can still meet that owner during the visit that created it. */
export function visitBeforeBirth(visit: AgendaOrder, event: AgendaOrder): boolean {
  if (event.kind === "lexical") return false;
  const order = compareAgendaOrder(visit, event.owner);
  return order < 0 || order === 0 && event.phase === RELEASE_PHASE;
}
export function pairAgendaOrder(left: AgendaOrder, right: AgendaOrder, rule: number): AgendaOrder {
  const leftFirst = compareAgendaOrder(left, right) < 0;
  const first = leftFirst ? left : right, later = leftFirst ? right : left;
  // The earlier daughter cannot visit a partner born after that visit. The
  // later daughter then owns the pair's first actual agenda opportunity.
  // At equal events the right daughter's phase two visit is first,
  // whether or not the two derivations share an order object.
  const onLeft = visitBeforeBirth(first, later) ? !leftFirst : leftFirst;
  return { kind: "phrase", owner: onLeft ? left : right, phase: onLeft ? 4 : 2,
    partner: onLeft ? right : left, rule, serial: 0 };
}
