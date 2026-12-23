/** Shared lineage of an authored instruction Action. Constructors still
 * belong to HPSG; readers use the same recorded data without importing it. */
import type { AdviceArgument, AdviceFrame, TextRange } from "./types";
import type { HpsgEventSelection } from "./hpsg/event-constituents-contracts";

/** Evidence that a registered Action construction may refine; lineage
 * itself is always provided by that construction's exact predecessor. */
export interface BoundAction {
  readonly localPrn?: AdviceArgument;
  readonly events: readonly HpsgEventSelection[];
  readonly dischargedArguments?: readonly AdviceArgument[];
  readonly selectedArguments?: readonly AdviceArgument[];
  readonly sourceText?: (start: number, end: number) => string;
}
type MutableLocalIndication = Omit<BoundAction, "localPrn"> & { localPrn?: AdviceArgument };
interface ActionBindingRecord {
  readonly origin: AdviceFrame;
  readonly predecessor: AdviceFrame;
  evidence: MutableLocalIndication;
}
const bindings = new WeakMap<AdviceFrame, ActionBindingRecord>();

/** The read port cannot expose or mutate the lineage record. */
export function selectedActionBinding(frame: AdviceFrame): BoundAction | undefined {
  return bindings.get(frame)?.evidence;
}

/** Called only by original Action constructors. Evidence cannot supply a
 * different lexical origin or predecessor, even when re-seating a value. */
export function recordSelectedActionRefinement(source: AdviceFrame, next: AdviceFrame,
  evidence?: BoundAction): AdviceFrame {
  if (next === source || bindings.has(next)) return next;
  const prior = bindings.get(source);
  const selected = evidence ?? prior?.evidence;
  bindings.set(next, { origin: prior?.origin ?? source, predecessor: source,
    evidence: { events: selected?.events ?? [], localPrn: selected?.localPrn,
      dischargedArguments: selected?.dischargedArguments, selectedArguments: selected?.selectedArguments,
      sourceText: selected?.sourceText } });
  return next;
}

/** Publishing already selected Events cannot write an Action lineage. */
export function replaceSelectedActionEvents(frame: AdviceFrame, events: readonly HpsgEventSelection[]): void {
  const prior = bindings.get(frame);
  if (prior) prior.evidence = { ...prior.evidence, events };
}

/** Publish the exact local PRN without changing the source binding's
 * identity. Other completed refinements already refer to that binding. */
export function publishSelectedActionIndication(frame: AdviceFrame, localPrn: AdviceArgument): void {
  const prior = bindings.get(frame);
  if (prior) prior.evidence.localPrn = localPrn;
}

// The lexical material operation selects an actual quantity and nominal
// in either authored order. It is not a medication Amount port.
const qualifiedMaterialNominals = new WeakMap<AdviceArgument, AdviceArgument>();
export function selectQualifiedMaterial(quantity: AdviceArgument, nominal: AdviceArgument): void {
  qualifiedMaterialNominals.set(quantity, nominal);
}
export function selectedQualifiedMaterialEnd(frame: AdviceFrame): number | undefined {
  for (const quantity of frame.args) {
    const nominal = qualifiedMaterialNominals.get(quantity);
    if (nominal?.span && quantity.span && frame.args.indexOf(nominal) >= 0)
      return Math.max(nominal.span.end, quantity.span.end);
  }
}

/** A complete coordinated vehicle selected with an internal measurement.
 * Its whole phrase intentionally has no scalar quantity. */
const measuredMaterialGroups = new WeakMap<AdviceArgument, readonly TextRange[]>();
export function selectMeasuredMaterialGroup(argument: AdviceArgument, nouns: readonly TextRange[]): AdviceArgument {
  measuredMaterialGroups.set(argument, nouns);
  return argument;
}
export function selectedMeasuredMaterialGroup(argument: AdviceArgument): readonly TextRange[] | undefined {
  return measuredMaterialGroups.get(argument);
}

// A product qualifier can have exactly the same words as an independent
// Time or Action. Only the original argument selected by the grammar owns it.
const productPurposes = new WeakSet<AdviceArgument>();
export function selectProductPurpose(argument: AdviceArgument): AdviceArgument {
  productPurposes.add(argument);
  return argument;
}
export function isSelectedProductPurpose(argument: AdviceArgument): boolean {
  return productPurposes.has(argument);
}

/** Original complete interval chosen by the lexical Action, not a
 * range recovered from displayed Time text. */
const authoredClockWindows = new WeakSet<AdviceArgument>();
export function selectAuthoredClockWindow(argument: AdviceArgument): AdviceArgument {
  authoredClockWindows.add(argument);
  return argument;
}
export function isSelectedAuthoredClockWindow(argument: AdviceArgument): boolean {
  return authoredClockWindows.has(argument);
}

export function selectedActionOrigin(frame: AdviceFrame): AdviceFrame {
  return bindings.get(frame)?.origin ?? frame;
}

/** Exact input to the recorded refinement constructor, not an origin match. */
export function selectedActionPredecessor(frame: AdviceFrame): AdviceFrame | undefined {
  return bindings.get(frame)?.predecessor;
}

interface ActionLineage {
  readonly frame: AdviceFrame;
  readonly depth: number;
  readonly ancestors: readonly ActionLineage[];
}
// Native constructors publish a fresh Action with one actual predecessor.
// Later Event publication preserves that predecessor. Index the constructor
// relation lazily; no selected meaning or consumer decision is retained.
const actionLineages = new WeakMap<AdviceFrame, ActionLineage>();

function actionLineage(frame: AdviceFrame): ActionLineage {
  let lineage = actionLineages.get(frame);
  if (lineage) return lineage;
  const pending: AdviceFrame[] = [];
  let current = frame;
  for (;;) {
    lineage = actionLineages.get(current);
    if (lineage) break;
    const predecessor = bindings.get(current)?.predecessor;
    if (!predecessor) {
      lineage = { frame: current, depth: 0, ancestors: [] };
      actionLineages.set(current, lineage);
      break;
    }
    pending.push(current);
    current = predecessor;
  }
  for (let i = pending.length - 1; i >= 0; i--) {
    const ancestors: ActionLineage[] = [lineage];
    for (let level = 0; level < ancestors.length; level++) {
      const higher = ancestors[level].ancestors[level];
      if (!higher) break;
      ancestors.push(higher);
    }
    lineage = { frame: pending[i], depth: lineage.depth + 1, ancestors };
    actionLineages.set(pending[i], lineage);
  }
  return lineage;
}

/** Exact current-or-predecessor membership. Each indexed jump follows
 * 2^k actual constructor edges, so point queries take logarithmic work
 * without equating independent refinements of the same lexical origin. */
export function selectedActionDescendsFrom(frame: AdviceFrame, owner: AdviceFrame): boolean {
  if (frame === owner) return true;
  const predecessor = bindings.get(frame)?.predecessor;
  if (!predecessor) return false;
  if (predecessor === owner) return true;
  let current = actionLineage(frame);
  // Indexing the current Action also indexed every actual predecessor.
  // An unseen candidate cannot belong to that chain.
  const target = actionLineages.get(owner);
  if (!target) return false;
  let distance = current.depth - target.depth;
  if (distance < 0) return false;
  for (let level = 0; distance; level++, distance = Math.floor(distance / 2)) {
    if (distance % 2) current = current.ancestors[level];
  }
  return current.frame === owner;
}

/** Preserve the selected authored head when compiling a detached output shell. */
export function preserveSelectedActionOrigin(source: AdviceFrame, copy: AdviceFrame): AdviceFrame {
  return recordSelectedActionRefinement(source, copy);
}

