import { selectedActionOrigin } from "../action-origin";
import { AdviceRelation, type AdviceFrame, type TextRange } from "../types";
import {
  composeProcedureSequenceTechnique, composeProcedureSequenceTechniquePayload,
  type ProcedureSequenceTechnique
} from "./administration-technique";
import type { HpsgEventSelection } from "./event-constituents-contracts";
import type {
  HpsgAdministrationTechnique, HpsgInstructionDirective, HpsgInstructionFeature, HpsgInstructionRelation,
  HpsgInstructionRelationMarker, HpsgMethodFeature, HpsgSynsem
} from "./signature";
import { joinOrderedActionSources, materializeOrderedActionSource } from "./action-binding";
import { selectedInstructionBoundaryRelation } from "./instruction-relations";
import {
  joinDisjointProcedureMethodSources, materializeProcedureMethodSource,
  type ProcedureMethodSource
} from "./procedure-method-source";
import { JoinedVector, materialize, type SourceVector } from "./source-history";

/** Already selected native columns. The producing declaration owns their
 * complete, ordered, disjoint source proof and the absence of open semantic
 * obligations. A local Method/material operation must finish before supplying
 * these records; a row's Event-local frame is not replaced by its Action. */
export interface ProcedureSequenceLeaf {
  readonly head?: HpsgSynsem["head"];
  readonly site?: HpsgSynsem["valence"]["site"];
  readonly technique: ProcedureSequenceTechnique;
  readonly path?: HpsgAdministrationTechnique;
  readonly actions: AdviceFrame[];
  readonly directives: readonly HpsgInstructionDirective[];
  readonly instructions?: HpsgInstructionFeature[];
  readonly events?: readonly HpsgEventSelection[];
  readonly relations?: readonly HpsgInstructionRelation[];
  readonly method?: ProcedureMethodSource;
  readonly clause?: HpsgSynsem["cont"]["clauseKind"];
  readonly sourceStart: number;
  readonly sourceEnd: number;
}

/** Actual selected records on their original ordered source vectors. This is
 * neither a canonical SYNSEM nor an independent-coordination source. A marker
 * attachment belongs to its original producing operation outside this value. */
export interface ProcedureSequenceSource {
  readonly kind: "procedure-sequence";
  readonly technique: ProcedureSequenceTechnique;
  readonly path: HpsgAdministrationTechnique | undefined;
  readonly head: HpsgSynsem["head"] | undefined;
  readonly site?: HpsgSynsem["valence"]["site"];
  readonly actions: SourceVector<AdviceFrame>;
  readonly directives: SourceVector<HpsgInstructionDirective>;
  readonly instructions: SourceVector<HpsgInstructionFeature> | undefined;
  readonly events: SourceVector<HpsgEventSelection> | undefined;
  readonly relations: SourceVector<HpsgInstructionRelation> | undefined;
  readonly method: ProcedureMethodSource | undefined;
  readonly clause: HpsgSynsem["cont"]["clauseKind"];
  readonly firstAction: AdviceFrame;
  readonly lastAction: AdviceFrame;
  readonly firstActionRange: TextRange;
  readonly lastActionRange: TextRange;
  readonly sourceStart: number;
  readonly sourceEnd: number;
}

/** Borrow the actual immutable native array; no record or list is copied. */
function retainedColumn<T>(values: readonly T[] | undefined): SourceVector<T> | undefined {
  return values as T[] | undefined;
}

function retainedProcedurePath(leaf: ProcedureSequenceLeaf): HpsgAdministrationTechnique | undefined {
  const declared = leaf.technique.path, actual = leaf.path;
  if (!declared && !actual) return;
  if (!declared || !actual || declared.kind !== actual.kind ||
      leaf.actions[declared.head.position] !== actual.head ||
      leaf.actions[declared.complement.position] !== actual.complement ||
      (declared.continuation === undefined) !== (actual.continuation === undefined) ||
      declared.continuation && leaf.actions[declared.continuation.position] !== actual.continuation)
    throw new TypeError("A declared procedure technique must select its actual source-column Actions");
  return actual;
}

export function procedureSequenceSource(leaf: ProcedureSequenceLeaf): ProcedureSequenceSource {
  const firstAction = leaf.actions[0], lastAction = leaf.actions[leaf.actions.length - 1];
  if (!firstAction || !lastAction || !leaf.directives.length)
    throw new TypeError("Declared procedure source requires selected Action and directive columns");
  const firstActionRange = selectedActionOrigin(firstAction).span;
  const lastActionRange = selectedActionOrigin(lastAction).span;
  if (leaf.sourceStart > firstActionRange.start || lastActionRange.end > leaf.sourceEnd ||
      firstActionRange.start >= firstActionRange.end || lastActionRange.start >= lastActionRange.end)
    throw new TypeError("Declared procedure source must contain its actual boundary Action origins");
  return {
    kind: "procedure-sequence", technique: leaf.technique, path: retainedProcedurePath(leaf),
    head: leaf.head, site: leaf.site, actions: leaf.actions, directives: retainedColumn(leaf.directives)!,
    instructions: leaf.instructions, events: retainedColumn(leaf.events), relations: retainedColumn(leaf.relations),
    method: leaf.method, clause: leaf.clause, firstAction, lastAction, firstActionRange, lastActionRange,
    sourceStart: leaf.sourceStart, sourceEnd: leaf.sourceEnd
  };
}

/** The original instruction and Event merges omit a jointly empty column.
 * Positive disjoint supports make their remaining operation an ordered join. */
function joinColumn<T>(left: SourceVector<T> | undefined,
  right: SourceVector<T> | undefined): SourceVector<T> | undefined {
  if (!left?.length) return right?.length ? right : undefined;
  if (!right?.length) return left;
  return new JoinedVector(left, right);
}

/** Join the original selected, explicit temporal boundary. Both
 * sources keep every current Action, directive, local row, Event and inherited
 * relation record unchanged. Their declared source locality orders the new
 * relation between the left and right relation columns, without reading them.
 * An incompatible Method is the shared scalar merge's original refusal. */
export function joinDisjointProcedureSequenceSources(
  left: ProcedureSequenceSource, right: ProcedureSequenceSource,
  marker: HpsgInstructionRelationMarker
): ProcedureSequenceSource | undefined {
  const range = marker.sourceRange;
  if (marker.implicit && marker.kind !== AdviceRelation.Then ||
      marker.kind !== AdviceRelation.Before && marker.kind !== AdviceRelation.After && marker.kind !== AdviceRelation.Then ||
      left.sourceEnd > range.start || range.end > right.sourceStart ||
      left.lastActionRange.end > range.start || range.end > right.firstActionRange.start)
    throw new TypeError("Declared procedure sequence requires its ordered disjoint temporal boundary");
  if ((left.site || right.site) && (left.method || right.method || left.events?.length || right.events?.length))
    throw new TypeError("Closed independent procedure Site requires the declared owner projection");
  // This is the original distinct-owner Then equation. Two independently
  // owned Sites remain on their actual Action arguments, and neither is
  // made a shared recipient. One Site retains its original selected object.
  if (left.site && right.site && (marker.kind !== AdviceRelation.Then || !left.site.actionOwner ||
      !right.site.actionOwner || left.site.actionOwner.span.end > right.site.actionOwner.span.start))
    throw new TypeError("Ordered procedure Sites lost their distinct native owners");
  const site = left.site && right.site ? undefined : left.site ?? right.site;
  const method = joinDisjointProcedureMethodSources(left.method, right.method);
  if (left.method && right.method && !method) return undefined;
  const edge = selectedInstructionBoundaryRelation(marker, left.lastAction, right.firstAction);
  const technique = composeProcedureSequenceTechnique(left.technique, right.technique,
    left.actions.length, right.actions.length, marker.kind);
  const path = composeProcedureSequenceTechniquePayload(left.technique, right.technique,
    left.lastAction, right.firstAction, marker.kind, left.path, right.path);
  return {
    kind: "procedure-sequence", technique, path, site,
    head: method === left.method ? left.head : method === right.method ? right.head : undefined,
    actions: joinOrderedActionSources(left.actions, right.actions),
    directives: new JoinedVector(left.directives, right.directives),
    instructions: joinColumn(left.instructions, right.instructions),
    events: joinColumn(left.events, right.events),
    relations: joinColumn(joinColumn(left.relations, [edge]), right.relations),
    method, clause: left.clause ?? right.clause,
    firstAction: left.firstAction, lastAction: right.lastAction,
    firstActionRange: left.firstActionRange, lastActionRange: right.lastActionRange,
    sourceStart: left.sourceStart, sourceEnd: right.sourceEnd
  };
}

/** Dense columns supplied only to the original canonical publisher. The
 * arrays contain the retained records themselves, including local row frames
 * and Event owners; publication performs no rebinding or second interpretation. */
export interface MaterializedProcedureSequence {
  readonly path: HpsgAdministrationTechnique | undefined;
  readonly head: HpsgSynsem["head"] | undefined;
  readonly site?: HpsgSynsem["valence"]["site"];
  readonly actions: AdviceFrame[];
  readonly directives: HpsgInstructionDirective[];
  readonly instructions: HpsgInstructionFeature[] | undefined;
  readonly events: HpsgEventSelection[] | undefined;
  readonly relations: HpsgInstructionRelation[] | undefined;
  readonly method: HpsgMethodFeature | undefined;
  readonly clause: HpsgSynsem["cont"]["clauseKind"];
}

const publications = new WeakMap<ProcedureSequenceSource, HpsgSynsem>();

/** An actual final consumer requests this publication explicitly. The owning
 * operation supplies its original closed-body canonical constructor; each
 * source is published once, without materializing any intermediate prefix
 * SYNSEM. A separately attached marker is published outside this body cache. */
export function materializeProcedureSequenceSource(
  source: ProcedureSequenceSource,
  publish: (columns: MaterializedProcedureSequence) => HpsgSynsem
): HpsgSynsem {
  const previous = publications.get(source);
  if (previous) return previous;
  const result = publish({
    path: source.path, head: source.head, site: source.site,
    actions: source.actions instanceof JoinedVector
      ? materializeOrderedActionSource(source.actions) : source.actions,
    directives: materialize(source.directives),
    instructions: source.instructions === undefined ? undefined : materialize(source.instructions),
    events: source.events === undefined ? undefined : materialize(source.events),
    relations: source.relations === undefined ? undefined : materialize(source.relations),
    method: source.method === undefined ? undefined : materializeProcedureMethodSource(source.method),
    clause: source.clause
  });
  publications.set(source, result);
  return result;
}
