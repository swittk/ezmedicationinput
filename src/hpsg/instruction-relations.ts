import { selectedActionDescendsFrom, selectedActionOrigin } from "../action-origin";
import { conditionInputCoverage, conditionInputToken, type HpsgConditionInput } from "./condition-input";
import { JoinedCoverage, SourceCursor } from "./source-history";
import type { HpsgInstructionRelationView } from "./native-relation-projection";
import type { NativeUnificationSource } from "./unification-contracts";
import { isCadenceArgument, isRepeatTime } from "./cadence-argument";
import { isDirectElapsedRepeat, isElapsedRepeatReference, selectsRepeatDose, isMeasuredFollowUpAdministration } from "../instruction-concept-terminology";
import { LexKind } from "../lexer/token-types";
import { AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, EventTiming, type AdviceFrame, type TextRange } from "../types";
import { getUniqueAdviceRelationByGrammarFeature, relationHasGrammarFeature, relationHasSemanticClass } from "../relation-terminology";
import { selectedActionOccurrences, hasOrderedActionOrigins, orderedOriginPosition } from "./action-binding";
import type {
  HpsgDaughterRelation, HpsgInstructionRelation, HpsgInstructionRelationEndpoint,
  HpsgInstructionRelationMarker, HpsgScopedAdministrationFeature, HpsgSign, HpsgSynsem
} from "./signature";

function compareRelation(left: HpsgInstructionRelation, right: HpsgInstructionRelation): number {
  return left.sourceRange.start - right.sourceRange.start ||
    left.sourceRange.end - right.sourceRange.end ||
    left.from.sourceRange.start - right.from.sourceRange.start ||
    left.from.sourceRange.end - right.from.sourceRange.end ||
    left.to.sourceRange.start - right.to.sourceRange.start ||
    left.to.sourceRange.end - right.to.sourceRange.end ||
    (left.kind < right.kind ? -1 : left.kind > right.kind ? 1 : 0);
}

/** Punctuation alone does not order independently qualified advice.
 * Overt temporal relations keep their own authority in both views. */
function independentAdvice(action: AdviceFrame | undefined): boolean {
  return action?.force === AdviceForce.Warning || action?.force === AdviceForce.Caution ||
    action?.force === AdviceForce.Instruction && !!action.modality;
}

const EMPTY_RELATION_CONTENT: Pick<
  HpsgSynsem["cont"], "instructionRelations" | "instructionRelationMarkers"
> = {};


type NativeRelationEndpoint = AdviceFrame | TextRange;

function materializeNativeEndpoint(value: NativeRelationEndpoint,
  records?: Map<NativeRelationEndpoint, HpsgInstructionRelationEndpoint>): HpsgInstructionRelationEndpoint {
  const prior = records?.get(value);
  if (prior) return prior;
  const endpoint: HpsgInstructionRelationEndpoint = "span" in value
    ? { action: value, sourceRange: selectedActionOrigin(value).span }
    : { sourceRange: value, administration: true };
  records?.set(value, endpoint);
  return endpoint;
}

/** Original constructor for one already selected boundary edge. Callers
 * supply actual current Action occurrences or already published endpoints,
 * not alternative readings sharing an origin. Endpoint and marker ranges
 * retain their original source identities. */
export function selectedInstructionBoundaryRelation(
  marker: HpsgInstructionRelationMarker,
  from: AdviceFrame | HpsgInstructionRelationEndpoint,
  to: AdviceFrame | HpsgInstructionRelationEndpoint
): HpsgInstructionRelation {
  const selectedFrom = "span" in from ? materializeNativeEndpoint(from) : from;
  const selectedTo = "span" in to ? materializeNativeEndpoint(to) : to;
  return marker.implicit
    ? { kind: marker.kind, from: selectedFrom, to: selectedTo, sourceRange: marker.sourceRange, implicit: true }
    : { kind: marker.kind, from: selectedFrom, to: selectedTo, sourceRange: marker.sourceRange };
}

/** Original relation-result constructor. Retain the selected containers and
 * their actual relation and marker records without a publication-only copy. */
export function withSelectedInstructionRelations(
  synsem: HpsgSynsem, relations: readonly HpsgInstructionRelation[], markers: readonly HpsgInstructionRelationMarker[]
): HpsgSynsem {
  return { ...synsem, cont: { ...synsem.cont,
    instructionRelations: relations.length ? relations : undefined,
    instructionRelationMarkers: markers.length ? markers : undefined
  } };
}

/** One native edge change plus inherited components. Slots borrow actual
 * records; filtering and insertion need no speculative parent arrays. */
class NativeInstructionRelationView implements HpsgInstructionRelationView {
  readonly relationSlots: number;
  readonly markerSlots: number;
  private readonly insertion: number;

  constructor(
    private readonly inheritedRelations: readonly HpsgInstructionRelation[] | undefined,
    private readonly inheritedMarkers: readonly HpsgInstructionRelationMarker[] | undefined,
    private readonly removedMarker: number,
    private readonly edge: HpsgInstructionRelation | undefined,
    private readonly replaced: number,
    orderedPosition?: number
  ) {
    const inheritedLength = inheritedRelations?.length ?? 0;
    const remaining = inheritedLength - (replaced >= 0 ? 1 : 0);
    let insertion = orderedPosition ?? (replaced >= 0 ? replaced : inheritedLength);
    if (edge && orderedPosition === undefined) {
      while (insertion > 0 && compareRelation(this.inheritedAt(insertion - 1), edge) > 0) insertion--;
      while (insertion < remaining && compareRelation(edge, this.inheritedAt(insertion)) > 0) insertion++;
    }
    this.insertion = insertion;
    this.relationSlots = remaining + (edge ? 1 : 0);
    this.markerSlots = inheritedMarkers?.length ?? 0;
  }

  /** A shared deduction fixes the removed and ordered slots. The records
   * occupying them must still come from this support before competition. */
  withSupport(select: <T extends object>(record: T) => T,
    selectEdge: (edge: HpsgInstructionRelation) => HpsgInstructionRelation): NativeInstructionRelationView {
    const { relations, markers } = select({ relations: this.inheritedRelations, markers: this.inheritedMarkers });
    const edge = this.edge && selectEdge(this.edge);
    if (relations === this.inheritedRelations && markers === this.inheritedMarkers && edge === this.edge) return this;
    return new NativeInstructionRelationView(relations, markers, this.removedMarker, edge, this.replaced, this.insertion);
  }

  private inheritedAt(index: number): HpsgInstructionRelation {
    return this.inheritedRelations![this.replaced >= 0 && index >= this.replaced ? index + 1 : index];
  }

  relationAtSlot(index: number): HpsgInstructionRelation | undefined {
    const relation = this.edge && index === this.insertion ? this.edge
      : this.inheritedAt(this.edge && index > this.insertion ? index - 1 : index);
    // This view is constructed only when every scoped domain is absent.
    return relation.implicit && (independentAdvice(relation.from.action) || independentAdvice(relation.to.action))
      ? undefined : relation;
  }

  markerAtSlot(index: number): HpsgInstructionRelationMarker | undefined {
    return index === this.removedMarker ? undefined : this.inheritedMarkers![index];
  }

  materialize(synsem: HpsgSynsem): HpsgSynsem {
    const relations: HpsgInstructionRelation[] = [];
    for (let index = 0; index < this.relationSlots; index++) {
      const relation = this.relationAtSlot(index);
      if (relation) relations.push(relation);
    }
    const markers: HpsgInstructionRelationMarker[] = [];
    for (let index = 0; index < this.markerSlots; index++) {
      const marker = this.markerAtSlot(index);
      if (marker) markers.push(marker);
    }
    return withSelectedInstructionRelations(synsem, relations, markers);
  }
}

/** Lower only actions selected by the chart, including event daughters. */
export function selectedInstructionActions(synsem: HpsgSynsem): AdviceFrame[] {
  // Direct readings of the root are complementary and must all reach
  // projection. Each nested member or endpoint contributes only its first
  // reading of an origin, in the same parent / member / endpoint order.
  const actions = [...(synsem.valence.instructionActions ?? [])];
  if (synsem.cont.instructionRelations?.length || synsem.cont.utterance && !synsem.cont.utterance.pending) {
    const origins = new Set(actions.map(selectedActionOrigin));
    const visited = new Set<HpsgSynsem>();
    const append = (action: AdviceFrame) => {
      const origin = selectedActionOrigin(action);
      if (!origins.has(origin)) {
        origins.add(origin);
        actions.push(action);
      }
    };
    const visit = (node: HpsgSynsem) => {
      // This union only grows. A shared member encountered again has
      // already contributed every exposed head, including its endpoints.
      if (visited.has(node)) return;
      visited.add(node);
      if (node !== synsem) for (const action of node.valence.instructionActions ?? []) append(action);
      const utterance = node.cont.utterance;
      if (utterance && !utterance.pending) for (const member of utterance.members) visit(member.synsem);
      if (!node.cont.instructionRelations?.length) return;
      // A bound support blocks publication as a relation endpoint only
      // in the member that selected its administration.
      const bound = new Set<AdviceFrame>();
      for (const support of node.valence.instructionSupports ?? [])
        if (support.administration) bound.add(selectedActionOrigin(support.frame));
      for (const relation of node.cont.instructionRelations)
        for (const { action } of [relation.from, relation.to])
          if (action && !bound.has(selectedActionOrigin(action))) append(action);
    };
    visit(synsem);
  }
  // Every reading of an origin shares its sort key. Sorting once retains
  // both the first reading and the stable order of coincident origins.
  return actions.sort((left, right) => selectedActionOrigin(left).span.start - selectedActionOrigin(right).span.start);
}
