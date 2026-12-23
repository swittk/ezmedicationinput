import { guardNominalCount, withoutGuardNominals } from "./guard-support";
import { JoinedVector, SourceCursor, type PhaseList } from "./source-history";
import type { IndependentActionSource, NativeProcedureSequenceSource } from "./unification-contracts";
type NativeSelectedSource = IndependentActionSource | NativeProcedureSequenceSource;
import type { AdviceArgument, AdviceFrame } from "../types";
import type { HpsgEventSyntax, HpsgEventSelection, HpsgEventHead, HpsgEventComplement, HpsgEventNominal } from "./event-constituents-contracts";
import type { EventOffsetQuantity } from "./selected-position-offsets";
import type { HpsgSynsem, HpsgInstructionAmount, HpsgType, HpsgInstructionRelation, HpsgInstructionRelationMarker, HpsgInstructionRelationEndpoint, HpsgInstructionDirective, HpsgInstructionCoordination } from "./signature";
import {
  HPSG_TYPE_SYSTEM,
  featureAtom,
  featureNode,
  unifyFeatureStructures,
  validateFeatureStructure,
  validateFeatureStructureShallow,
  isValidFeatureStructureShallow,
  type HpsgFeatureNode,
  type HpsgFeatureValue
} from "./type-system";

// Typed feature graphs are immutable once constructed. The domain parser has a
// small finite set of structural SYNSEM shapes, so cache them instead of
// repeatedly allocating and re-validating equivalent AVMs for chart derivations.
const SYNSEM_CACHE = new Map<string, HpsgFeatureNode>();
const SIGN_CACHE = new Map<string, HpsgFeatureNode>();
// Source-specific semantic graphs use weak caches; the finite shape cache above
// must never retain one entry per parsed medication instruction.
const ACTION_CACHE = new WeakMap<AdviceFrame, HpsgFeatureNode>();
const ACTION_SYNSEM_CACHE = new WeakMap<HpsgSynsem, HpsgFeatureNode>();
const ACTION_SIGN_CACHE = new WeakMap<HpsgSynsem, Map<HpsgType, HpsgFeatureNode>>();

const LAZY_SYNSEM_SOURCE = Symbol("lazySynsemSource");
const LAZY_SYNSEM_FEATURES = Symbol("lazySynsemFeatures");
const NATIVE_SYNSEM_SOURCE = Symbol("nativeSynsemSource");
const selectedFeatureSources = new WeakMap<HpsgFeatureValue,
  HpsgSynsem | NativeSelectedSource | (() => NativeSelectedSource)>();

/** The actual constructor inputs of a selected typed graph. Reading this
 * provenance never asks a deferred semantic source to materialize. */
export function selectedFeatureSource(node: HpsgFeatureValue): HpsgSynsem | NativeSelectedSource | undefined {
  const source = selectedFeatureSources.get(node);
  if (typeof source !== "function") return source;
  const value = source();
  selectedFeatureSources.set(node, value);
  return value;
}

type LazySynsemSource = HpsgSynsem | (() => HpsgSynsem);

interface LazySynsemFeatureNode extends HpsgFeatureNode {
  [LAZY_SYNSEM_SOURCE]: LazySynsemSource | undefined;
  [LAZY_SYNSEM_FEATURES]: Record<string, HpsgFeatureValue> | undefined;
  [NATIVE_SYNSEM_SOURCE]: (() => NativeSelectedSource) | undefined;
}

class LazySynsemNode implements LazySynsemFeatureNode {
  readonly kind = "node" as const;
  readonly type = "synsem" as const;
  [LAZY_SYNSEM_SOURCE]: LazySynsemSource | undefined;
  [LAZY_SYNSEM_FEATURES]: Record<string, HpsgFeatureValue> | undefined;
  [NATIVE_SYNSEM_SOURCE]: (() => NativeSelectedSource) | undefined;

  constructor(synsem: LazySynsemSource, native?: () => NativeSelectedSource) {
    this[LAZY_SYNSEM_SOURCE] = synsem;
    this[LAZY_SYNSEM_FEATURES] = undefined;
    this[NATIVE_SYNSEM_SOURCE] = native;
    if (native) selectedFeatureSources.set(this, native);
    else if (typeof synsem !== "function") selectedFeatureSources.set(this, synsem);
  }

  // Declared for TypeScript; implemented as an enumerable prototype getter below.
  declare features: Record<string, HpsgFeatureValue>;
}

Object.defineProperty(LazySynsemNode.prototype, "features", {
  enumerable: true,
  configurable: true,
  get(this: LazySynsemFeatureNode): Record<string, HpsgFeatureValue> {
    let features = this[LAZY_SYNSEM_FEATURES];
    if (!features) {
      const native = this[NATIVE_SYNSEM_SOURCE]?.();
      const source = native ?? this[LAZY_SYNSEM_SOURCE]!;
      features = selectedSynsemFeatures(typeof source === "function" ? source() : source);
      if (native) selectedFeatureSources.set(this, native);
      this[LAZY_SYNSEM_FEATURES] = features;
      this[LAZY_SYNSEM_SOURCE] = undefined;
      this[NATIVE_SYNSEM_SOURCE] = undefined;
    }
    return features;
  }
});

const SOURCE_LIST_STATE = Symbol("sourceListState");

class SourceFeatureList<T> implements HpsgFeatureNode {
  readonly kind = "node" as const;
  readonly type: string;
  readonly [SOURCE_LIST_STATE]: {
    cursor: SourceCursor<T>; remaining: number; endType: string;
    project: (item: T) => HpsgFeatureValue;
    item?: { value: T }; features?: Record<string, HpsgFeatureValue>;
  };

  constructor(type: string, endType: string, cursor: SourceCursor<T>, remaining: number,
    project: (item: T) => HpsgFeatureValue) {
    this.type = type;
    this[SOURCE_LIST_STATE] = { cursor, remaining, endType, project };
  }

  get features(): Record<string, HpsgFeatureValue> {
    const state = this[SOURCE_LIST_STATE];
    if (!state.features) {
      const item = state.item ??= { value: state.cursor.next()! };
      state.features = {
        FIRST: state.project(item.value),
        REST: state.remaining === 1 ? featureNode(state.endType) :
          new SourceFeatureList(this.type, state.endType, state.cursor, state.remaining - 1, state.project)
      };
    }
    return state.features;
  }
}

/** The same finite list graph as the ordinary constructor, expanded only
 * at the demanded cell. The source and all of its prefixes remain vectors. */
function sourceFeatureList<T>(kind: string, source: PhaseList<T>,
  project: (item: T) => HpsgFeatureValue): HpsgFeatureNode {
  return source.length ? new SourceFeatureList(kind + "-cell", kind + "-end",
    new SourceCursor(source), source.length, project) : featureNode(kind + "-end");
}

function selectedActionArgumentFeature(argument: AdviceArgument): HpsgFeatureNode {
  const values: Record<string, ReturnType<typeof featureAtom>> = {
    ROLE: featureAtom(argument.role, "string"), VALUE: featureAtom(argument.normalized ?? argument.text, "string")
  };
  if (argument.relation) values.RELATION = featureAtom(argument.relation, "string");
  if (argument.relationAlternatives?.length)
    values.RELATION_ALTERNATIVES = featureAtom(argument.relationAlternatives, "json");
  if (argument.clockAlternatives?.length)
    values.CLOCK_ALTERNATIVES = featureAtom(argument.clockAlternatives, "json");
  if (argument.conceptId) values.CONCEPT = featureAtom(argument.conceptId, "string");
  if (argument.administrationSiteReference) values.SITE_REFERENCE = featureAtom(true, "boolean");
  if (argument.quantity) values.QUANTITY = featureAtom({
    value: argument.quantity.value, range: argument.quantity.range,
    unit: argument.quantity.unit, comparator: argument.quantity.comparator
  }, "json");
  if (argument.coding) values.CODING = featureAtom({
    system: argument.coding.system, code: argument.coding.code, version: argument.coding.version
  }, "json");
  return featureNode("action-argument-feature", values);
}

function selectedActionFeature(frame: AdviceFrame): HpsgFeatureNode {
  const cached = ACTION_CACHE.get(frame);
  if (cached) return cached;
  let args = featureNode("action-argument-list-end");
  for (let index = frame.args.length - 1; index >= 0; index--) {
    args = featureNode("action-argument-list-cell", {
      FIRST: selectedActionArgumentFeature(frame.args[index]), REST: args
    });
  }
  const values: Record<string, HpsgFeatureNode | ReturnType<typeof featureAtom>> = {
    PREDICATE: featureAtom(frame.predicate.lemma, "string"), FORCE: featureAtom(frame.force, "string"),
    SOURCE_START: featureAtom(frame.span.start, "number"), SOURCE_END: featureAtom(frame.span.end, "number"),
    ARGUMENTS: args
  };
  if (frame.polarity) values.POLARITY = featureAtom(frame.polarity, "string");
  if (frame.modality) values.MODALITY = featureAtom(frame.modality, "string");
  if (frame.relation) values.RELATION = featureAtom(frame.relation, "string");
  const selected = featureNode("selected-action-feature", values);
  const issues = validateFeatureStructure(selected, HPSG_TYPE_SYSTEM);
  if (issues.length) throw new Error(issues.map(issue => issue.path + ": " + issue.message).join("; "));
  ACTION_CACHE.set(frame, selected);
  return selected;
}

function selectedActionValenceFeature(frames: PhaseList<AdviceFrame>): HpsgFeatureNode {
  if (frames instanceof JoinedVector)
    return featureNode("action-valence-feature", {
      MEMBERS: sourceFeatureList("action-list", frames, selectedActionFeature)
    });
  let members = featureNode("action-list-end");
  for (let index = frames.length - 1; index >= 0; index--)
    members = featureNode("action-list-cell", { FIRST: selectedActionFeature(frames[index]), REST: members });
  return featureNode("action-valence-feature", { MEMBERS: members });
}


function hasInstructionComplements(synsem: HpsgSynsem): boolean {
  return Boolean(synsem.valence.instructionDirectives?.length || synsem.valence.instructionCoordinations?.length ||
    synsem.valence.opaqueInstruction || synsem.valence.maximumBound || synsem.valence.instructionSupports?.length ||
    synsem.valence.instructionManners?.length || synsem.valence.instructionReferences?.length || synsem.valence.relativeInterval);
}

function instructionDirectiveFeature(directive: HpsgInstructionDirective): HpsgFeatureNode {
  return featureNode("instruction-complement-feature", {
    KIND: featureAtom("directive-head", "string"), OWNER: selectedActionFeature(directive.frame),
    SOURCE_START: featureAtom(directive.head.start, "number"), SOURCE_END: featureAtom(directive.head.end, "number"),
    ...(directive.explicit ? { EXPLICIT: featureAtom(true, "boolean") } : {}),
    ...(directive.dependent ? { DEPENDENT: featureAtom(true, "boolean") } : {}),
    ...(directive.safetyScopeTarget ? { SAFETY_SCOPE_TARGET: featureAtom(true, "boolean") } : {}),
    ...(directive.activityForm ? { FORM: featureAtom(directive.activityForm, "string") } : {}),
    ...(directive.directObjectRole ? { DIRECT_OBJECT_ROLE: featureAtom(directive.directObjectRole, "string") } : {}),
    ...(directive.directObjectCategory ? { DIRECT_OBJECT_CATEGORY: featureAtom(directive.directObjectCategory, "string") } : {}),
    ...(directive.complementRelation ? { RELATION: featureAtom(directive.complementRelation, "string") } : {}),
    ...(directive.complementSource ? {
      COMPLEMENT_START: featureAtom(directive.complementSource.start, "number"),
      COMPLEMENT_END: featureAtom(directive.complementSource.end, "number") } : {}),
    ...(directive.requiredPolarity ? { POLARITY: featureAtom(directive.requiredPolarity, "string") } : {})
  });
}

function instructionCoordinationFeature(coordination: HpsgInstructionCoordination): HpsgFeatureNode {
  return featureNode("instruction-complement-feature", {
    KIND: featureAtom("action-coordination", "string"), OWNER: selectedActionFeature(coordination.left),
    COORDINATE: selectedActionFeature(coordination.right), COORDINATION: featureAtom(coordination.coordination, "string"),
    ...(coordination.implicit ? { IMPLICIT: featureAtom(true, "boolean") } : {}),
    SOURCE_START: featureAtom(coordination.sourceRange.start, "number"),
    SOURCE_END: featureAtom(coordination.sourceRange.end, "number")
  });
}

function instructionSourceComplementFeature(
  item: HpsgInstructionDirective | HpsgInstructionCoordination
): HpsgFeatureNode {
  return "frame" in item ? instructionDirectiveFeature(item) : instructionCoordinationFeature(item);
}

function instructionComplementsFeature(synsem: HpsgSynsem | NativeSelectedSource): HpsgFeatureNode {
  if ("procedure" in synsem)
    return sourceFeatureList("instruction-complement-list", synsem.procedure.directives, instructionDirectiveFeature);
  if ("producing" in synsem) {
    // This native declaration admits closed frame/head directives only.
    // Its columns preserve the ordinary directives-then-coordinations order.
    const members = new JoinedVector<HpsgInstructionDirective | HpsgInstructionCoordination>(
      synsem.directives, synsem.coordinations);
    return sourceFeatureList("instruction-complement-list", members, instructionSourceComplementFeature);
  }
  const members: HpsgFeatureNode[] = [];
  for (const directive of synsem.valence.instructionDirectives ?? []) {
    members.push(instructionDirectiveFeature(directive));
    for (const nominal of directive.directObjectCoordinations ?? []) members.push(featureNode("instruction-complement-feature", {
      KIND: featureAtom("direct-object-coordination", "string"), OWNER: selectedActionFeature(directive.frame),
      ARGUMENT: selectedActionArgumentFeature(nominal.argument),
      LEFT_ARGUMENT: selectedActionArgumentFeature(nominal.left), RIGHT_ARGUMENT: selectedActionArgumentFeature(nominal.right),
      COORDINATION: featureAtom(nominal.coordination, "string"),
      SOURCE_START: featureAtom(nominal.sourceRange.start, "number"),
      SOURCE_END: featureAtom(nominal.sourceRange.end, "number")
    }));
    const measure = directive.possibleRepeatAmount;
    if (measure?.span) members.push(featureNode("instruction-complement-feature", {
      KIND: featureAtom("possible-repeat-amount", "string"), OWNER: selectedActionFeature(directive.frame),
      ARGUMENT: selectedActionArgumentFeature(measure),
      SOURCE_START: featureAtom(measure.span.start, "number"), SOURCE_END: featureAtom(measure.span.end, "number")
    }));
    const site = directive.indicatedSite;
    if (site?.span) members.push(featureNode("instruction-complement-feature", {
      KIND: featureAtom("indicated-site", "string"), OWNER: selectedActionFeature(directive.frame),
      ARGUMENT: selectedActionArgumentFeature(site),
      SOURCE_START: featureAtom(site.span.start, "number"), SOURCE_END: featureAtom(site.span.end, "number")
    }));
    const medium = directive.preparedMedium;
    if (medium?.span) members.push(featureNode("instruction-complement-feature", {
      KIND: featureAtom("prepared-medium", "string"), OWNER: selectedActionFeature(directive.frame),
      ARGUMENT: selectedActionArgumentFeature(medium),
      SOURCE_START: featureAtom(medium.span.start, "number"), SOURCE_END: featureAtom(medium.span.end, "number")
    }));
    const manner = directive.terminalMethodManner;
    if (manner?.span) members.push(featureNode("instruction-complement-feature", {
      KIND: featureAtom("terminal-method-manner", "string"), OWNER: selectedActionFeature(directive.frame),
      ARGUMENT: selectedActionArgumentFeature(manner),
      SOURCE_START: featureAtom(manner.span.start, "number"), SOURCE_END: featureAtom(manner.span.end, "number")
    }));
    const prefix = directive.prefixMethodManner;
    if (prefix?.span) members.push(featureNode("instruction-complement-feature", {
      KIND: featureAtom("prefix-method-manner", "string"), OWNER: selectedActionFeature(directive.frame),
      ARGUMENT: selectedActionArgumentFeature(prefix),
      SOURCE_START: featureAtom(prefix.span.start, "number"), SOURCE_END: featureAtom(prefix.span.end, "number")
    }));
    const tail = directive.unresolvedCoordinationTail;
    if (tail) members.push(featureNode("instruction-complement-feature", {
      KIND: featureAtom("unresolved-coordination-tail", "string"), OWNER: selectedActionFeature(directive.frame),
      ARGUMENT: selectedActionArgumentFeature(tail.argument), COORDINATION: featureAtom(tail.coordination, "string"),
      SOURCE_START: featureAtom(tail.sourceRange.start, "number"), SOURCE_END: featureAtom(tail.sourceRange.end, "number"),
      ...(tail.closed ? { CLOSED: featureAtom(true, "boolean") } : {}),
      ...(tail.duration ? { DURATION: selectedActionArgumentFeature(tail.duration) } : {}),
      // The completed opaque row remains the actual scoped constituent value.
      ...(tail.instruction ? { INSTRUCTION: featureAtom(tail.instruction, "json") } : {})
    }));
    for (const candidate of directive.accompanimentAmounts ?? []) members.push(featureNode("instruction-complement-feature", {
      KIND: featureAtom("accompaniment-amount", "string"), OWNER: selectedActionFeature(directive.frame),
      ARGUMENT: selectedActionArgumentFeature(candidate.amount),
      SOURCE_START: featureAtom(candidate.sourceRange.start, "number"),
      SOURCE_END: featureAtom(candidate.sourceRange.end, "number")
    }));
  }
  for (const coordination of synsem.valence.instructionCoordinations ?? [])
    members.push(instructionCoordinationFeature(coordination));
  for (const support of synsem.valence.instructionSupports ?? []) members.push(featureNode("instruction-complement-feature", {
    KIND: featureAtom("support", "string"), OWNER: selectedActionFeature(support.frame),
    SOURCE_START: featureAtom(support.sourceRange.start, "number"),
    SOURCE_END: featureAtom(support.sourceRange.end, "number"),
    ...(support.condition ? { CONDITION: featureAtom(support.condition.predicate, "json") } : {}),
    ...(support.administration ? { ADMINISTRATION: selectedActionFeature(support.administration) } : {})
  }));
  for (const manner of synsem.valence.instructionManners ?? []) {
    const source = manner.argument.span ?? manner.instruction.frames?.[0]?.span ?? manner.frame.span;
    members.push(featureNode("instruction-complement-feature", {
      KIND: featureAtom("manner", "string"), OWNER: selectedActionFeature(manner.frame),
      ARGUMENT: selectedActionArgumentFeature(manner.argument),
      SOURCE_START: featureAtom(source.start, "number"), SOURCE_END: featureAtom(source.end, "number")
    }));
  }
  for (const reference of synsem.valence.instructionReferences ?? []) members.push(featureNode("instruction-complement-feature", {
    KIND: featureAtom("administration-reference", "string"), OWNER: selectedActionFeature(reference.frame),
    ARGUMENT: selectedActionArgumentFeature(reference.argument),
    SOURCE_START: featureAtom(reference.sourceRange.start, "number"),
    SOURCE_END: featureAtom(reference.sourceRange.end, "number")
  }));
  const maximum = synsem.valence.maximumBound;
  if (maximum) members.push(featureNode("instruction-complement-feature", {
    KIND: featureAtom("maximum-bound", "string"),
    SOURCE_START: featureAtom(maximum.sourceRange.start, "number"),
    SOURCE_END: featureAtom(maximum.sourceRange.end, "number")
  }));
  const opaque = synsem.valence.opaqueInstruction;
  if (opaque) members.push(featureNode("instruction-complement-feature", {
    KIND: featureAtom("opaque-instruction", "string"),
    SOURCE_START: featureAtom(opaque.sourceRange.start, "number"),
    SOURCE_END: featureAtom(opaque.sourceRange.end, "number")
  }));
  const interval = synsem.valence.relativeInterval;
  if (interval) members.push(featureNode("instruction-complement-feature", {
    KIND: featureAtom("relative-interval", "string"),
    SOURCE_START: featureAtom(interval.sourceRange.start, "number"),
    SOURCE_END: featureAtom(interval.sourceRange.end, "number"),
    ...(interval.relation ? { RELATION: featureAtom(interval.relation, "string") } : {})
  }));
  let list = featureNode("instruction-complement-list-end");
  for (let index = members.length - 1; index >= 0; index--) list = featureNode("instruction-complement-list-cell", {
    FIRST: members[index], REST: list
  });
  return list;
}

const EVENT_NODE_CACHE = new WeakMap<object, HpsgFeatureNode>();

function eventNominalFeature(nominal: HpsgEventNominal): HpsgFeatureNode {
  const cached = EVENT_NODE_CACHE.get(nominal);
  if (cached) return cached;
  const argument = nominal.argument;
  const node = featureNode("event-nominal-feature", {
    KIND: featureAtom(nominal.kind), START: featureAtom(nominal.start, "number"),
    END: featureAtom(nominal.end, "number"),
    ...(nominal.event ? { EVENT: featureAtom(nominal.event.timing) } : {}),
    ...(nominal.temporalActivity ? { ACTIVITY: featureAtom(nominal.temporalActivity, "json") } : {}),
    ...(nominal.eventPhase ? { EVENT_PHASE: featureAtom(nominal.eventPhase) } : {}),
    ...(nominal.modifiedMealState ? { MODIFIED_MEAL_STATE: featureAtom(true, "boolean") } : {}),
    ...(nominal.qualifiedEventHead ? { QUALIFIED_EVENT_HEAD: featureAtom(true, "boolean") } : {}),
    ...(nominal.lexicalPosition ? { LEXICAL_POSITION: featureAtom(true, "boolean") } : {}),
    ...(nominal.action ? { ACTION: selectedActionFeature(nominal.action) } : {}),
    ...(nominal.actionSynsem ? { ACTION_SYNSEM: synsemFeatureStructure(nominal.actionSynsem) } : {}),
    ...(nominal.administrationRange ? { ADMINISTRATION_RANGE: featureAtom(nominal.administrationRange, "json") } : {}),
    ...(nominal.siteValence ? { SITE_VALENCE: featureAtom(nominal.siteValence) } : {}),
    ...(nominal.adjuncts?.length ? { ADJUNCTS: eventHeadsFeature(nominal.adjuncts) } : {}),
    ...(nominal.locations?.length ? { LOCATIONS: featureAtom(nominal.locations.map(location => ({
      source: location.source, text: location.site.text, coding: location.site.coding,
      range: location.site.range, attachmentClass: location.site.attachmentClass
    })), "json") } : {}),
    ...(argument ? { ROLE: featureAtom(argument.role), VALUE: featureAtom(argument.normalized ?? argument.text),
      ...(argument.conceptId ? { CONCEPT: featureAtom(argument.conceptId) } : {}) } : {})
  });
  EVENT_NODE_CACHE.set(nominal, node); return node;
}
function eventQuantityFeature(quantity: EventOffsetQuantity): HpsgFeatureNode {
  const cached = EVENT_NODE_CACHE.get(quantity);
  if (cached) return cached;
  const node = featureNode("event-quantity-feature", {
    VALUE: featureAtom(quantity.value, "number"), UNIT: featureAtom(quantity.unit),
    ...(quantity.bound ? { BOUND: featureAtom(quantity.bound) } : {}),
    ...(quantity.comparator ? { COMPARATOR: featureAtom(quantity.comparator) } : {}),
    ...(quantity.minutes !== undefined ? { MINUTES: featureAtom(quantity.minutes, "number") } : {}),
    ...(quantity.ranged ? { RANGED: featureAtom(true, "boolean") } : {})
  });
  EVENT_NODE_CACHE.set(quantity, node); return node;
}
function eventHeadsFeature(heads: readonly HpsgEventHead[]): HpsgFeatureNode {
  let members = featureNode("event-head-list-end");
  for (let index = heads.length - 1; index >= 0; index--) {
    const head = heads[index] as HpsgEventComplement;
    const node = featureNode("event-head-feature", {
      START: featureAtom(head.start, "number"), END: featureAtom(head.end, "number"),
      ...(head.relation ? { RELATION: featureAtom(head.relation) } : {}),
      ...(head.bare ? { BARE: featureAtom(true, "boolean") } : {}),
      ...(head.recurring ? { RECURRING: featureAtom(true, "boolean") } : {}),
      ...(head.recurring === "calendar" ? { CALENDAR_COMPLEMENT: featureAtom(true, "boolean") } : {}),
      ...(head.unresolved ? { UNRESOLVED: featureAtom(true, "boolean") } : {}),
      ...(head.nominalRelation ? { NOMINAL_RELATION: featureAtom(head.nominalRelation) } : {}),
      ...(head.argumentRelation ? { ARGUMENT_RELATION: featureAtom(head.argumentRelation) } : {}),
      ...(head.quantity ? { QUANTITY: eventQuantityFeature(head.quantity) } : {}),
      ...(head.nominal ? { NOMINAL: eventNominalFeature(head.nominal) } : {}),
      ...(head.immediateSource ? {
        IMMEDIATE_START: featureAtom(head.immediateSource.start, "number"),
        IMMEDIATE_END: featureAtom(head.immediateSource.end, "number")
      } : {}),
      ...(head.timing ? { EVENT: featureAtom(head.timing) } : {}),
      ...(head.connector ? { CONNECTOR: featureAtom(head.connector) } : {}),
      ...(head.positionBoundary ? { POSITION_BOUNDARY: featureAtom(true, "boolean") } : {})
    });
    members = featureNode("event-head-list-cell", { FIRST: node, REST: members });
  }
  return members;
}
function eventSelectionFeature(selection: HpsgEventSelection): HpsgFeatureNode {
  const cached = EVENT_NODE_CACHE.get(selection);
  if (cached) return cached;
  let localArguments = featureNode("action-argument-list-end");
  for (let index = (selection.timing?.arguments.length ?? 0) - 1; index >= 0; index--)
    localArguments = featureNode("action-argument-list-cell", {
      FIRST: selectedActionArgumentFeature(selection.timing!.arguments[index]), REST: localArguments
    });
  const node = featureNode("event-selection-feature", {
    ...(selection.timing ? { TIMING: featureAtom(selection.timing.schedule, "json"), LOCAL_ARGUMENTS: localArguments } : {}),
    ...(selection.owner ? { OWNER: selectedActionFeature(selection.owner) } : {}),
    ...(selection.condition ? { CONDITION_START: featureAtom(selection.condition.sourceStart, "number"),
      CONDITION_END: featureAtom(selection.condition.sourceEnd, "number") } : {}),
    KIND: featureAtom(selection.kind), SOURCE_START: featureAtom(selection.source.start, "number"),
    SOURCE_END: featureAtom(selection.source.end, "number"), SOURCE_TEXT: featureAtom(selection.sourceText, "string"),
    DAUGHTERS: eventHeadsFeature(selection.daughters),
    ...(selection.initialActivity ? { INITIAL_ACTIVITY: featureAtom(true, "boolean") } : {}),
    ...(selection.immediateBase ? { IMMEDIATE_BASE: eventSelectionFeature(selection.immediateBase) } : {}),
    ...(selection.coordination ? { COORDINATION: featureAtom(selection.coordination) } : {}),
    ...(selection.representation ? { REPRESENTATION: featureAtom(selection.representation) } : {}),
    ...(selection.inheritedAdministration ? { INHERITED_ADMINISTRATION: featureAtom(true, "boolean") } : {}),
    ...(selection.administration ? {
      ADMINISTRATION_START: featureAtom(selection.administration.head.start, "number"),
      ADMINISTRATION_END: featureAtom(selection.administration.head.end, "number"),
      ...(selection.administration.refines ? {
        REFINES_START: featureAtom(selection.administration.refines.start, "number"),
        REFINES_END: featureAtom(selection.administration.refines.end, "number")
      } : {})
    } : {})
  });
  EVENT_NODE_CACHE.set(selection, node); return node;
}
function eventSyntaxFeature(syntax: HpsgEventSyntax): HpsgFeatureNode {
  const cached = EVENT_NODE_CACHE.get(syntax);
  if (cached) return cached;
  const values: Record<string, HpsgFeatureNode | ReturnType<typeof featureAtom>> = { KIND: featureAtom(syntax.kind) };
  if (syntax.kind === "nominal") values.NOMINAL = eventNominalFeature(syntax.nominal);
  if (syntax.kind === "modifier") {
    values.MODIFIER = featureAtom(syntax.text); values.ARTICLE = featureAtom(syntax.article, "boolean");
    values.REQUIRES = featureAtom("nominal");
  }
  if (syntax.kind === "head") {
    values.HEADS = eventHeadsFeature(syntax.heads); values.REQUIRES = featureAtom("nominal");
    if (syntax.coordination) values.COORDINATION = featureAtom(syntax.coordination);
  }
  if (syntax.kind === "measure" || syntax.kind === "measure-choice") {
    values.QUANTITY = eventQuantityFeature(syntax.quantity); values.REQUIRES = featureAtom("event");
    if (syntax.kind === "measure-choice") values.DAUGHTER = eventSyntaxFeature(syntax.tail);
  }
  if (syntax.kind === "connector" || syntax.kind === "tail") {
    values.CONNECTOR = featureAtom(syntax.connector); values.COORDINATION = featureAtom(syntax.coordination);
    values.REQUIRES = featureAtom(syntax.kind === "connector" ? "right-conjunct" :
      syntax.positionOnly ? "left-position" : "left-conjunct");
    if (syntax.kind === "tail") {
      values.DAUGHTER = eventSyntaxFeature(syntax.daughter);
      if (syntax.positionOnly) values.POSITION_BOUNDARY = featureAtom(true, "boolean");
    }
  }
  if (syntax.kind === "clock-reference") {
    values.HEADS = eventHeadsFeature([syntax.head]);
    values.NOMINAL = eventNominalFeature(syntax.nominal);
    // NOMINAL.ACTION_SYNSEM carries the actual Clock arguments and owners.
    values.REQUIRES = featureAtom(syntax.link ? "clock" : "connector");
    if (syntax.link) {
      values.CONNECTOR = featureAtom(syntax.link.connector);
      values.COORDINATION = featureAtom("disjunction");
    }
  }
  if (syntax.kind === "phrase") values.SELECTION = eventSelectionFeature(syntax.selection);
  const node = featureNode("event-syntax-feature", values);
  EVENT_NODE_CACHE.set(syntax, node); return node;
}
function eventSelectionsFeature(selections: PhaseList<HpsgEventSelection>): HpsgFeatureNode {
  if (selections instanceof JoinedVector)
    return sourceFeatureList("event-selection-list", selections, eventSelectionFeature);
  let members = featureNode("event-selection-list-end");
  for (let index = selections.length - 1; index >= 0; index--)
    members = featureNode("event-selection-list-cell", {
      FIRST: eventSelectionFeature(selections[index]), REST: members
    });
  return members;
}

function instructionEndpointFeature(endpoint: HpsgInstructionRelationEndpoint): HpsgFeatureNode {
  return featureNode("instruction-relation-endpoint", {
    KIND: featureAtom(endpoint.action ? "action" : "administration", "string"),
    SOURCE_START: featureAtom(endpoint.sourceRange.start, "number"),
    SOURCE_END: featureAtom(endpoint.sourceRange.end, "number"),
    ...(endpoint.action ? { ACTION: selectedActionFeature(endpoint.action) } : {})
  });
}

function instructionRelationFeature(
  value: HpsgInstructionRelation | HpsgInstructionRelationMarker
): HpsgFeatureNode {
  return featureNode("from" in value ? "instruction-relation-feature" : "instruction-relation-marker-feature", {
    KIND: featureAtom(value.kind, "string"),
    SOURCE_START: featureAtom(value.sourceRange.start, "number"),
    SOURCE_END: featureAtom(value.sourceRange.end, "number"),
    ...(value.implicit ? { IMPLICIT: featureAtom(true, "boolean") } : {}),
    ...("from" in value ? { FROM: instructionEndpointFeature(value.from), TO: instructionEndpointFeature(value.to) } : {})
  });
}

function instructionRelationsFeature(
  values: PhaseList<HpsgInstructionRelation | HpsgInstructionRelationMarker>
): HpsgFeatureNode {
  if (values instanceof JoinedVector)
    return sourceFeatureList("instruction-relation-list", values, instructionRelationFeature);
  let members = featureNode("instruction-relation-list-end");
  for (let index = values.length - 1; index >= 0; index--)
    members = featureNode("instruction-relation-list-cell", {
      FIRST: instructionRelationFeature(values[index]), REST: members
    });
  return members;
}

function hasTemporalDaughters(synsem: HpsgSynsem): boolean {
  const temporal = synsem.valence.temporal;
  return Boolean(temporal?.constraints?.length || temporal?.clocks?.length || temporal?.eventAnchors?.length ||
    temporal?.countCadences?.length || temporal?.coordinationRanges?.length ||
    temporal?.durations?.some(daughter => daughter.phaseOrigin !== undefined));
}

function temporalSourceDaughtersFeature(
  values: readonly ({ sourceRange: { start: number; end: number }; owner?: AdviceFrame;
    selectedScope?: "administration" | "procedure"; occurrenceScope?: string; value?: unknown; event?: unknown;
    lexicalArgument?: AdviceArgument })[]
): HpsgFeatureNode {
  let members = featureNode("temporal-source-list-end");
  for (let index = values.length - 1; index >= 0; index--) {
    const value = values[index];
    members = featureNode("temporal-source-list-cell", { FIRST: featureNode("temporal-source-feature", {
      SOURCE_START: featureAtom(value.sourceRange.start, "number"), SOURCE_END: featureAtom(value.sourceRange.end, "number"),
      VALUE: featureAtom(value.occurrenceScope
        ? { value: value.value, occurrenceScope: value.occurrenceScope } : value.value ?? value.event, "json"),
      ...(value.lexicalArgument ? { LEXICAL_ARGUMENT: selectedActionArgumentFeature(value.lexicalArgument) } : {}),
      ...(value.owner ? { OWNER: selectedActionFeature(value.owner) } : {}),
      ...(value.selectedScope ? { SCOPE: featureAtom(value.selectedScope, "string") } : {})
    }), REST: members });
  }
  return members;
}

function temporalDaughtersFeature(temporal: NonNullable<HpsgSynsem["valence"]["temporal"]>): HpsgFeatureNode {
  return featureNode("temporal-valence-feature", {
    ...(temporal.singleDayDefault ? { SINGLE_DAY_DEFAULT: featureAtom(temporal.singleDayDefault, "string") } : {}),
    ...(temporal.dailyFrequencyDefault ? { DAILY_FREQUENCY_DEFAULT: featureAtom(true, "boolean") } : {}),
    ...(temporal.weeklySelectorFrequency ? { WEEKLY_SELECTOR_FREQUENCY: featureAtom(true, "boolean") } : {}),
    ...(temporal.independentCadence ? { INDEPENDENT_CADENCE: featureAtom(true, "boolean") } : {}),
    ...(temporal.durations?.some(daughter => daughter.phaseOrigin !== undefined) ? {
      PHASE_ORIGINS: temporalSourceDaughtersFeature(temporal.durations.filter(daughter =>
        daughter.phaseOrigin !== undefined).map(daughter => ({
          sourceRange: daughter.sourceRange, value: daughter.phaseOrigin, selectedScope: daughter.selectedScope
        })))
    } : {}),
    ...(temporal.constraints?.length ? { CONSTRAINTS: temporalSourceDaughtersFeature(temporal.constraints) } : {}),
    ...(temporal.clocks?.length ? { CLOCKS: clockDaughtersFeature(temporal.clocks) } : {}),
    ...(temporal.eventAnchors?.length ? { EVENTS: temporalSourceDaughtersFeature(temporal.eventAnchors) } : {}),
    ...(temporal.countCadences?.length ? { COUNT_CADENCES: temporalSourceDaughtersFeature(
      temporal.countCadences.map(sourceRange => ({ sourceRange, value: true }))
    ) } : {}),
    ...(temporal.coordinationRanges?.length ? { COORDINATIONS: temporalSourceDaughtersFeature(
      temporal.coordinationRanges.map(sourceRange => ({ sourceRange,
        value: sourceRange.implicit ? { coordination: sourceRange.coordination, implicit: true } : sourceRange.coordination }))
    ) } : {})
  });
}

function clockDaughtersFeature(clocks: NonNullable<NonNullable<HpsgSynsem["valence"]["temporal"]>["clocks"]>): HpsgFeatureNode {
  let members = featureNode("clock-daughter-list-end");
  for (let index = clocks.length - 1; index >= 0; index--) {
    const clock = clocks[index];
    members = featureNode("clock-daughter-list-cell", { FIRST: featureNode("clock-daughter-feature", {
      VALUES: featureAtom(clock.values, "json"),
      ...(clock.relation ? { RELATION: featureAtom(clock.relation, "string") } : {}),
      SOURCE_START: featureAtom(clock.sourceRange.start, "number"),
      SOURCE_END: featureAtom(clock.sourceRange.end, "number"),
      ...(clock.owner ? { OWNER: selectedActionFeature(clock.owner) } : {}),
      ...(clock.selectedScope ? { SCOPE: featureAtom(clock.selectedScope, "string") } : {})
    }), REST: members });
  }
  return members;
}

function synsemShapeKey(synsem: HpsgSynsem): string {
  return synsemShapeKeyFields(synsem.head, synsem.valence, synsem.cont, synsem.nonlocal,
    Boolean(synsem.valence.instructions?.length));
}

function synsemShapeKeyFields(head: HpsgSynsem["head"], valence: HpsgSynsem["valence"],
  cont: HpsgSynsem["cont"], nonlocal: HpsgSynsem["nonlocal"], hasInstructions: boolean): string {
  return [
    head.method ? "M" : "",
    head.route ? "R" : "",
    head.dose ? "D" : "",
    head.schedule ? "T" : "",
    valence.site ? "S" : "",
    valence.site?.locationOnly ? "L" : "",
    valence.site?.lateralComplement ?? "",
    valence.site?.lateralComplementRequired ? "R" : "",
    valence.prn ? "P" : "",
    valence.temporal ? "E" +
      (valence.temporal.dailyFrequencyDefault ? "D" : "") +
      (valence.temporal.singleDayDefault ? "O" : "") +
      (valence.temporal.weeklySelectorFrequency ? "W" : "") +
      (valence.temporal.independentCadence ? "C" : "") : "",
    hasInstructions ? "I" : "",
    valence.patientInstruction ? "U" : "",
    cont.condition ? "C" : "",
    cont.clinicalAdjunct ? "A" : "",
    cont.guard ? `G${cont.guard.marker ?? cont.guard.operator ?? "predicate"}` : "",
    cont.scopedAdministrations?.length ? "X" : "",
    cont.scopeClosed ? "K" : "",
    cont.coordinationMarker
      ? `O${cont.coordinationMarker.coordination}:${cont.coordinationMarker.sourceRange?.start ?? ""}:${cont.coordinationMarker.sourceRange?.end ?? ""}`
      : "",
    cont.siteRelativeMarker ? "W" : "",
    cont.sitePredicate ? "V" : "",
    cont.siteRestriction ? "J" : "",
    nonlocal?.scopeRequirements?.length ? `Q${nonlocal.scopeRequirements.length}` : "",
    cont.regimenAdjustment ?? "",
    cont.clauseKind ?? ""
  ].join("|");
}

function optionalFeature(present: boolean, type: string): HpsgFeatureNode | undefined {
  return present ? featureNode(type) : undefined;
}

function selectedDoseFeature(dose: NonNullable<HpsgSynsem["head"]["dose"]>): HpsgFeatureNode {
  const binding = dose.actionBinding;
  return featureNode("dose-feature", {
    ...(dose.occurrenceMaximum ? { OCCURRENCE_MAXIMUM: featureAtom(true, "boolean") } : {}),
    ...(dose.allocation ? { ALLOCATION: featureAtom(dose.allocation, "string") } : {}),
    ...(binding ? {
      OWNER: selectedActionFeature(binding.administration ?? binding.frame),
      ARGUMENT: selectedActionArgumentFeature(binding.argument),
      ...(binding.nominal ? { NOMINAL: selectedActionArgumentFeature(binding.nominal) } : {})
    } : {})
  });
}

function selectedAmountsFeature(amounts: readonly HpsgInstructionAmount[]): HpsgFeatureNode {
  let list = featureNode("selected-amount-list-end");
  for (let index = amounts.length - 1; index >= 0; index--) {
    const member = amounts[index], binding = member.dose.actionBinding;
    if (!binding) continue;
    list = featureNode("selected-amount-list-cell", {
      FIRST: featureNode("selected-amount-feature", {
        DOSE: selectedDoseFeature(member.dose),
        ...(member.method?.sourceRange ? {
          METHOD_CODE: featureAtom(member.method.coding?.code ?? member.method.verb, "string"),
          HEAD_START: featureAtom(member.method.sourceRange.start, "number"),
          HEAD_END: featureAtom(member.method.sourceRange.end, "number")
        } : {})
      }), REST: list
    });
  }
  return list;
}

function instructionConditionFeature(value: NonNullable<HpsgSynsem["valence"]["instructionCondition"]>): HpsgFeatureNode {
  return featureNode("instruction-condition-daughter-feature", {
    RELATION: featureAtom(value.relation, "string"),
    SOURCE_START: featureAtom(value.sourceStart, "number"),
    SOURCE_END: featureAtom(value.sourceEnd, "number"),
    ...(value.predicate ? { PREDICATE: featureAtom(value.predicate, "json") } : {}),
    ...(value.predicateTiming ? { TIMING: selectedActionArgumentFeature(value.predicateTiming) } : {}),
    ...(value.clinicalCondition ? { CLINICAL: featureAtom(value.clinicalCondition, "json") } : {}),
    ...(value.calendarDayCondition ? { CALENDAR: featureAtom(value.calendarDayCondition, "json") } : {}),
    ...(value.clinicalGuard ? { CLINICAL_GUARD: featureAtom(true, "boolean") } : {}),
    ...(value.symptomOnset ? { SYMPTOM_ONSET: featureAtom(true, "boolean") } : {}),
    ...(value.prnReading ? { PRN_READING: featureAtom(value.prnReading, "json") } : {}),
    ...(value.alternative ? { ALTERNATIVE: featureAtom(true, "boolean") } : {}),
    ...(value.antecedent ? { ANTECEDENT: instructionConditionFeature(value.antecedent) } : {}),
    ...("targetStart" in value ? { TARGET_START: featureAtom(value.targetStart, "number"),
      TARGET_END: featureAtom((value as import("./signature").HpsgClosedInstructionCondition).targetEnd, "number"),
      ACTIONS: selectedActionValenceFeature((value as import("./signature").HpsgClosedInstructionCondition).frames) } : {})
  });
}

function instructionConditionDaughtersFeature(values: readonly NonNullable<HpsgSynsem["valence"]["instructionCondition"]>[]): HpsgFeatureNode {
  let result = featureNode("instruction-condition-antecedent-list-end");
  for (let index = values.length - 1; index >= 0; index--) result = featureNode("instruction-condition-antecedent-list-cell", {
    FIRST: instructionConditionFeature(values[index]), REST: result
  });
  return result;
}

function instructionWithholdingFeature(values: NonNullable<HpsgSynsem["valence"]["instructionWithholding"]>): HpsgFeatureNode {
  let result = featureNode("instruction-withholding-list-end");
  for (let index = values.length - 1; index >= 0; index--) result = featureNode("instruction-withholding-list-cell", {
    FIRST: featureNode("instruction-withholding-daughter-feature", {
      OWNER: selectedActionFeature(values[index].frame), TARGET: featureAtom(values[index].target, "json"),
      ...(values[index].calendarAdviceOnly ? { CALENDAR_ADVICE_ONLY: featureAtom(true, "boolean") } : {}),
      ...(values[index].adviceOnly ? { ADVICE_ONLY: featureAtom(true, "boolean") } : {}),
      ...(values[index].requiresNegation ? { NEGATIVE_REQUIRED: featureAtom(true, "boolean") } : {}),
      ...(values[index].targetSource ? { TARGET_SOURCE: featureAtom(values[index].targetSource, "json") } : {}),
      ...(values[index].targetComplete ? { TARGET_COMPLETE: featureAtom(true, "boolean") } : {})
    }), REST: result
  });
  return result;
}

function mealPatternFeature(value: NonNullable<NonNullable<HpsgSynsem["cont"]["utterance"]>["mealPattern"]>): HpsgFeatureNode {
  let slots = featureNode("meal-pattern-slot-list-end");
  for (let index = value.slots.length - 1; index >= 0; index--) {
    const slot = value.slots[index];
    slots = featureNode("meal-pattern-slot-list-cell", { FIRST: featureNode("meal-pattern-slot-feature", {
      VALUE: featureAtom(slot.value, "number"), EVENT: featureAtom(slot.event, "string"),
      SOURCE_START: featureAtom(slot.sourceRange.start, "number"), SOURCE_END: featureAtom(slot.sourceRange.end, "number")
    }), REST: slots });
  }
  return featureNode("meal-pattern-feature", { SLOTS: slots,
    SOURCE_START: featureAtom(value.sourceRange.start, "number"), SOURCE_END: featureAtom(value.sourceRange.end, "number"),
    ...(value.relation ? { RELATION: featureAtom(value.relation, "string") } : {}) });
}

function utteranceFeature(value: NonNullable<HpsgSynsem["cont"]["utterance"]>): HpsgFeatureNode {
  const choiceFeature = (choice: NonNullable<typeof value.members[number]["choice"]>): HpsgFeatureNode =>
    featureNode("utterance-choice-feature", { GROUP: featureAtom(choice.groupId, "string"),
      BRANCH: featureAtom(choice.branchId, "string"),
      ...(choice.nested ? { NESTED: choiceFeature(choice.nested) } : {}) });
  const memberList = (items: typeof value.members): HpsgFeatureNode => {
    let members = featureNode("utterance-member-list-end");
  for (let index = items.length - 1; index >= 0; index--) {
    const member = items[index];
    members = featureNode("utterance-member-list-cell", {
      FIRST: featureNode("utterance-member-feature", {
        SYNSEM: synsemFeatureStructure(member.synsem), PHASE: featureAtom(member.phase, "number"),
        SOURCE_START: featureAtom(member.sourceRange.start, "number"),
        SOURCE_END: featureAtom(member.sourceRange.end, "number"),
        ...(member.authored === false ? { AUTHORED: featureAtom(false, "boolean") } : {}),
        ...(member.administrationGroup ? { ADMINISTRATION_GROUP: featureAtom(member.administrationGroup, "string") } : {}),
        ...(member.allowance ? { ALLOWANCE: featureNode("utterance-allowance-feature", {
          GROUP: featureAtom(member.allowance.groupId, "string"),
          ...(member.allowance.count !== undefined ? { COUNT: featureAtom(member.allowance.count, "number") } : {}),
          ...(member.allowance.countMax !== undefined ? { COUNT_MAX: featureAtom(member.allowance.countMax, "number") } : {}),
          ...(member.allowance.sameAdministration ? { SAME_ADMINISTRATION: featureAtom(true, "boolean") } : {})
        }) } : {}),
        ...(member.choice ? { CHOICE: choiceFeature(member.choice) } : {}),
        ...(member.daughters ? { DAUGHTERS: memberList(member.daughters) } : {}),
        ...(member.daughterLinks ? { DAUGHTER_LINKS: linkList(member.daughterLinks) } : {})
      }), REST: members
    });
  }
    return members;
  };
  const linkFeature = (link: NonNullable<typeof value.pending> | typeof value.links[number]) =>
    featureNode("utterance-link-feature", {
      KIND: featureAtom(link.kind, "string"), SOURCE_START: featureAtom(link.sourceRange.start, "number"),
      SOURCE_END: featureAtom(link.sourceRange.end, "number"),
      ...("from" in link ? { FROM: featureAtom(link.from, "number"), TO: featureAtom(link.to, "number") } : {}),
      ...("phaseBoundary" in link && link.phaseBoundary ? { PHASE_BOUNDARY: featureAtom(true, "boolean") } : {}),
      ...("replacedPosition" in link && link.replacedPosition ? { REPLACED_POSITION: featureAtom(true, "boolean") } : {}),
      ...(link.implicit ? { IMPLICIT: featureAtom(true, "boolean") } : {}),
      ...("cadenceDonor" in link && link.cadenceDonor !== undefined
        ? { CADENCE_DONOR: featureAtom(link.cadenceDonor, "number") } : {}),
      ...("prnAmountEllipsis" in link && link.prnAmountEllipsis
        ? { PRN_AMOUNT_ELLIPSIS: featureAtom(true, "boolean") } : {}),
      ...(link.condition ? { CONDITION: instructionConditionFeature(link.condition) } : {}),
      ...("repeatedAdministration" in link && link.repeatedAdministration
        ? { REPEATED_ADMINISTRATION: selectedActionFeature(link.repeatedAdministration) } : {}),
      ...("recipientDomain" in link && link.recipientDomain ? {
        RECIPIENT_DOMAIN: featureNode("recipient-domain-feature", {
          OWNER: selectedActionFeature(link.recipientDomain.owner),
          NOMINAL: selectedActionArgumentFeature(link.recipientDomain.nominal),
          SOURCE_START: featureAtom(link.recipientDomain.nominal.span!.start, "number"),
          SOURCE_END: featureAtom(link.recipientDomain.nominal.span!.end, "number"),
          LEFT_AMOUNT: selectedDoseFeature(link.recipientDomain.leftAmount),
          RIGHT_AMOUNT: selectedDoseFeature(link.recipientDomain.rightAmount),
          LEFT_START: featureAtom(link.recipientDomain.leftSite.range!.start, "number"),
          LEFT_END: featureAtom(link.recipientDomain.leftSite.range!.end, "number"),
          RIGHT_START: featureAtom(link.recipientDomain.rightSite.range!.start, "number"),
          RIGHT_END: featureAtom(link.recipientDomain.rightSite.range!.end, "number")
        })
      } : {})
    });
  const linkList = (values: typeof value.links): HpsgFeatureNode => {
    let links = featureNode("utterance-link-list-end");
    for (let index = values.length - 1; index >= 0; index--)
      links = featureNode("utterance-link-list-cell", { FIRST: linkFeature(values[index]), REST: links });
    return links;
  };
  const members = memberList(value.members), links = linkList(value.links);
  let adjuncts = featureNode("utterance-adjunct-list-end");
  for (let index = (value.adjuncts?.length ?? 0) - 1; index >= 0; index--) {
    const scope = value.adjuncts![index];
    adjuncts = featureNode("utterance-adjunct-list-cell", { FIRST: featureNode("utterance-adjunct-feature", {
      SYNSEM: synsemFeatureStructure(scope.synsem), FROM: featureAtom(scope.from, "number"),
      TO: featureAtom(scope.to, "number"), SOURCE_START: featureAtom(scope.sourceRange.start, "number"),
      SOURCE_END: featureAtom(scope.sourceRange.end, "number"),
      ...(scope.alternativeGroup ? { ALTERNATIVE_GROUP: featureAtom(scope.alternativeGroup, "string") } : {}),
      ...(scope.boundaryPending ? { BOUNDARY_PENDING: featureAtom(true, "boolean") } : {})
    }), REST: adjuncts });
  }
  return featureNode("utterance-feature", { MEMBERS: members, LINKS: links,
    ...(value.mealPattern ? { MEAL_PATTERN: mealPatternFeature(value.mealPattern) } : {}),
    ...(value.adjuncts?.length ? { ADJUNCTS: adjuncts } : {}),
    ...(value.kind ? { KIND: featureAtom(value.kind, "string") } : {}),
    ...(value.pending ? { PENDING: linkFeature(value.pending) } : {}) });
}

function guardNominalComplementsFeature(
  values: NonNullable<NonNullable<HpsgSynsem["cont"]["guard"]>["nominalComplements"]>
): HpsgFeatureNode {
  let result = featureNode("guard-nominal-list-end");
  for (let index = values.length - 1; index >= 0; index--) {
    const value = values[index];
    result = featureNode("guard-nominal-list-cell", {
      FIRST: featureNode("guard-nominal-complement-feature", {
        CATEGORY: featureAtom(value.category, "string"), HEAD: featureAtom(value.head, "json"),
        AMOUNT: featureAtom(value.amount, "json"), MARKER: featureAtom(value.marker, "json")
      }), REST: result
    });
  }
  return result;
}

/** Expand the existing selected AVM only when its feature values are read. */
function selectedSynsemFeatures(synsem: HpsgSynsem | NativeSelectedSource): HpsgFeatureNode["features"] {
  const native = "producing" in synsem ? synsem : undefined;
  const procedure = "procedure" in synsem ? synsem.procedure : undefined;
  const coordinate = "producing" in synsem && !("procedure" in synsem) ? synsem : undefined;
  const ordinary = "producing" in synsem ? undefined : synsem;
  // The original AVM observes Method presence, head class and actual owner.
  // Its head projection never reads sourceRanges; retain those on the source.
  const head: HpsgSynsem["head"] = "procedure" in synsem ? { method: synsem.procedure.method?.fields } : synsem.head;
  const inputValence: HpsgSynsem["valence"] = ordinary?.valence ?? {};
  const inputContent: HpsgSynsem["cont"] = ordinary?.cont ?? {};
  const site = coordinate ? coordinate.site : inputValence.site;
  const actions = procedure ? procedure.actions : coordinate ? coordinate.actions : inputValence.instructionActions;
  const events = procedure ? procedure.events : coordinate ? coordinate.events : inputContent.eventSelections;
  const markers = native ? native.terminal : inputContent.instructionRelationMarkers;
  const relations = procedure ? procedure.relations : inputContent.instructionRelations;
  const technique = procedure ? procedure.path : coordinate ? coordinate.path : inputContent.administrationTechnique;
  const predicateDaughters: NonNullable<HpsgSynsem["valence"]["instructionCondition"]>[] = [];
  for (const scope of inputContent.scopedAdministrations ?? [])
    if (scope.condition.predicateDaughter) predicateDaughters.push(scope.condition.predicateDaughter);
  const headCopy = Object.assign({}, head, {
    method: head.method ? Object.assign({}, head.method, { procedureHead: undefined, actionOwner: undefined }) : undefined,
    dose: head.dose ? Object.assign({}, head.dose, { actionBinding: undefined, allocation: undefined, occurrenceMaximum: undefined }) : undefined
  });
  const valenceCopy = Object.assign({}, inputValence, {
    instructionCondition: undefined, instructionConditionAntecedents: undefined, instructionWithholding: undefined,
    nominalArgument: undefined, opaqueInstruction: undefined, maximumBound: undefined,
    instructionAmounts: undefined, instructionActions: undefined, instructionSiteEllipsis: undefined,
    instructionDirectives: undefined, instructionCoordinations: undefined,
    instructionSupports: undefined, instructionManners: undefined, instructionReferences: undefined,
    relativeInterval: undefined,
    temporal: inputValence.temporal ? Object.assign({}, inputValence.temporal, {
      constraints: undefined, clocks: undefined, eventAnchors: undefined, countCadences: undefined,
      coordinationRanges: undefined, durations: undefined
    }) : undefined,
    site: site ? Object.assign({}, site, { actionOwner: undefined, nominalRange: undefined, destination: undefined }) : undefined
  });
  const contCopy = Object.assign({}, inputContent, {
    coordinationMarker: native && "procedure" in native ? native.incoming : inputContent.coordinationMarker,
    clauseKind: procedure ? procedure.clause : coordinate ? coordinate.clause : inputContent.clauseKind,
    utterance: undefined, condition: undefined, scopedAdministrations: undefined,
    guard: inputContent.guard ? Object.assign(withoutGuardNominals(inputContent.guard), { nominalComplements: undefined }) : undefined,
    eventSyntax: undefined, eventSelections: undefined,
    instructionRelations: undefined, instructionRelationMarkers: undefined, administrationTechnique: undefined
  });
  const base = shapeSynsemFeatureStructure(headCopy, valenceCopy, contCopy, ordinary?.nonlocal,
    procedure ? Boolean(procedure.instructions?.length) : coordinate ? Boolean(coordinate.instructions.length) :
      Boolean(inputValence.instructions?.length));
  const valence = base.features.VALENCE as HpsgFeatureNode;
  const content = base.features.CONT as HpsgFeatureNode;
  const selectedFeatures: HpsgFeatureNode["features"] = Object.assign({}, base.features);
  if (head.method?.procedureHead || head.method?.actionOwner || head.dose?.actionBinding || head.dose?.allocation || head.dose?.occurrenceMaximum) {
    const headFeatures: HpsgFeatureNode["features"] = Object.assign({}, (base.features.HEAD as HpsgFeatureNode).features);
    if (head.method?.procedureHead || head.method?.actionOwner) {
      headFeatures.METHOD = featureNode("method-feature", {
        ...(head.method.procedureHead ? { PROCEDURE_HEAD: featureAtom(true, "boolean") } : {}),
        ...(head.method.actionOwner ? { OWNER: selectedActionFeature(head.method.actionOwner) } : {}),
        HEAD_CLASS: featureAtom(head.method.headClass ?? "administration", "string")
      });
    }
    if (head.dose?.actionBinding || head.dose?.allocation || head.dose?.occurrenceMaximum) {
      headFeatures.DOSE = selectedDoseFeature(head.dose);
    }
    selectedFeatures.HEAD = featureNode("head", headFeatures);
  }
  const hasTemporal = !!ordinary && hasTemporalDaughters(ordinary);
  const hasComplements = procedure ? Boolean(procedure.directives.length) :
    coordinate ? Boolean(coordinate.directives.length || coordinate.coordinations.length) :
    hasInstructionComplements(ordinary!);
  if (inputValence.instructionCondition || inputValence.instructionConditionAntecedents?.length ||
      inputValence.instructionWithholding?.length || inputValence.instructionAmounts?.length ||
      inputValence.nominalArgument || hasTemporal || hasComplements ||
      actions?.length || inputValence.instructionSiteEllipsis ||
      site?.actionOwner || site?.destination || site?.nominalRange) {
    const valFeatures: HpsgFeatureNode["features"] = Object.assign({}, valence.features);
    if (inputValence.instructionCondition)
      valFeatures.INSTRUCTION_CONDITION = instructionConditionFeature(inputValence.instructionCondition);
    if (inputValence.instructionConditionAntecedents?.length)
      valFeatures.CONDITION_ANTECEDENTS = instructionConditionDaughtersFeature(inputValence.instructionConditionAntecedents);
    if (inputValence.instructionWithholding?.length)
      valFeatures.INSTRUCTION_WITHHOLDING = instructionWithholdingFeature(inputValence.instructionWithholding);
    if (inputValence.nominalArgument)
      valFeatures.NOMINAL = selectedActionArgumentFeature(inputValence.nominalArgument);
    if (inputValence.instructionAmounts?.length)
      valFeatures.AMOUNTS = selectedAmountsFeature(inputValence.instructionAmounts);
    if (hasTemporal)
      valFeatures.TEMPORAL = temporalDaughtersFeature(inputValence.temporal!);
    if (hasComplements)
      valFeatures.INSTRUCTION_COMPLEMENTS = instructionComplementsFeature(synsem);
    if (actions?.length)
      valFeatures.ACTIONS = selectedActionValenceFeature(actions);
    if (inputValence.instructionSiteEllipsis) {
      valFeatures.INSTRUCTION_ELLIPSIS = featureNode("instruction-site-ellipsis-feature", {
        ...(inputValence.instructionSiteEllipsis.governor ?
          { GOVERNOR: selectedActionFeature(inputValence.instructionSiteEllipsis.governor) } : {}),
        ARGUMENT: selectedActionArgumentFeature(inputValence.instructionSiteEllipsis.argument),
        POLARITY: featureAtom("negate", "string"),
        SOURCE_START: featureAtom(inputValence.instructionSiteEllipsis.span.start, "number"),
        SOURCE_END: featureAtom(inputValence.instructionSiteEllipsis.span.end, "number")
      });
    }
    if (site && (site.actionOwner || site.destination ||
        site.nominalRange)) {
      const siteFeatures: HpsgFeatureNode["features"] = Object.assign({}, (valence.features.SITE as HpsgFeatureNode).features);
      if (site.destination)
        siteFeatures.DESTINATION = selectedActionArgumentFeature(site.destination);
      if (site.actionOwner)
        siteFeatures.OWNER = selectedActionFeature(site.actionOwner);
      if (site.nominalRange) {
        siteFeatures.NOMINAL_START = featureAtom(site.nominalRange.start, "number");
        siteFeatures.NOMINAL_END = featureAtom(site.nominalRange.end, "number");
      }
      if (site.administrationOwner)
        siteFeatures.ADMINISTRATION_OWNER = selectedActionFeature(site.administrationOwner);
      if (site.preparationHeads?.length)
        siteFeatures.PREPARATION_HEADS = selectedActionValenceFeature(site.preparationHeads);
      if (site.distributive)
        siteFeatures.DISTRIBUTIVE = featureAtom(true, "boolean");
      if (site.treatmentLocus)
        siteFeatures.TREATMENT_LOCUS = featureAtom(true, "boolean");
      valFeatures.SITE = featureNode("site-feature", siteFeatures);
    }
    selectedFeatures.VALENCE = featureNode("valence", valFeatures);
  } else {
    selectedFeatures.VALENCE = valence;
  }
  const contFeatures: HpsgFeatureNode["features"] = Object.assign({}, content.features);
  if (guardNominalCount(inputContent.guard)) {
    contFeatures.GUARD = featureNode("guard-feature", {
      NOMINAL_COMPLEMENTS: guardNominalComplementsFeature(inputContent.guard!.nominalComplements!)
    });
  }
  if (inputContent.utterance)
    contFeatures.UTTERANCE = utteranceFeature(inputContent.utterance);
  if (technique) {
    const techFeatures: HpsgFeatureNode["features"] = {
      KIND: featureAtom(technique.kind, "string"),
      HEAD: selectedActionFeature(technique.head),
      COMPLEMENT: selectedActionFeature(technique.complement)
    };
    if (technique.continuation)
      techFeatures.CONTINUATION = selectedActionFeature(technique.continuation);
    contFeatures.ADMINISTRATION_TECHNIQUE = featureNode("administration-technique-feature", techFeatures);
  }
  if (inputContent.condition) {
    contFeatures.CONDITION = featureNode("condition-feature",
      inputContent.condition.predicateDaughter
        ? { PREDICATE_DAUGHTER: instructionConditionFeature(inputContent.condition.predicateDaughter) }
        : {});
  }
  if (inputContent.scopedAdministrations?.length) {
    contFeatures.SCOPED_ADMINISTRATION = featureNode("scoped-administration-feature",
      predicateDaughters.length ? { PREDICATE_DAUGHTERS: instructionConditionDaughtersFeature(predicateDaughters) } : {});
  }
  if (inputContent.eventSyntax)
    contFeatures.EVENT_SYNTAX = eventSyntaxFeature(inputContent.eventSyntax);
  if (events?.length)
    contFeatures.EVENTS = eventSelectionsFeature(events);
  if (relations?.length)
    contFeatures.INSTRUCTION_RELATIONS = instructionRelationsFeature(relations);
  if (markers?.length)
    contFeatures.INSTRUCTION_LINKERS = instructionRelationsFeature(markers);
  selectedFeatures.CONT = featureNode("content", contFeatures);
  return featureNode("synsem", selectedFeatures).features;
}

/** A sign may share by shape only when its SYNSEM can. Both selected
 * domains preserve the source object's identity; keep the corresponding
 * shallow or full sign validation even on the first occurrence. */
function synsemSharing(synsem: HpsgSynsem): "shape" | "selected" | "selected-full" {
  if (synsem.head.method?.procedureHead ||
      synsem.head.dose?.allocation ||
      synsem.head.dose?.occurrenceMaximum ||
      synsem.head.dose?.actionBinding ||
      synsem.valence.instructionAmounts?.length ||
      synsem.valence.nominalArgument ||
      hasTemporalDaughters(synsem) ||
      hasInstructionComplements(synsem) ||
      synsem.valence.instructionActions?.length ||
      synsem.valence.instructionSiteEllipsis ||
      synsem.valence.site?.actionOwner ||
      synsem.valence.site?.destination ||
      synsem.valence.site?.nominalRange ||
      synsem.cont.utterance ||
      synsem.cont.eventSyntax ||
      synsem.cont.eventSelections?.length ||
      synsem.cont.instructionRelations?.length ||
      synsem.cont.instructionRelationMarkers?.length ||
      synsem.cont.administrationTechnique ||
      guardNominalCount(synsem.cont.guard)) return "selected";
  if (synsem.head.method?.actionOwner || synsem.valence.instructionCondition ||
      synsem.valence.instructionConditionAntecedents?.length ||
      synsem.valence.instructionWithholding?.length || synsem.cont.condition?.predicateDaughter ||
      synsem.cont.scopedAdministrations?.some(scope => scope.condition.predicateDaughter)) return "selected-full";
  return "shape";
}

interface DeferredSelectedSynsem {
  (): HpsgSynsem;
  readonly featureNode: HpsgFeatureNode;
}

/** The native operation has already chosen the selected SYNSEM equation.
 * Its typed AVM reads retained source fields through the original constructors.
 * Only publication asks the semantic materializer for a selected SYNSEM. */
export function deferSelectedSynsem(materialize: () => HpsgSynsem,
  native?: () => NativeSelectedSource): DeferredSelectedSynsem {
  let synsem: HpsgSynsem | undefined;
  let build: (() => HpsgSynsem) | undefined = materialize;
  function read(): HpsgSynsem {
    if (!synsem) {
      synsem = build!();
      build = undefined;
      ACTION_SYNSEM_CACHE.set(synsem, node);
      if (!selectedFeatureSources.has(node)) selectedFeatureSources.set(node, synsem);
    }
    return synsem;
  }
  const node = new LazySynsemNode(read, native);
  return Object.assign(read, { featureNode: node });
}

export function synsemFeatureStructure(synsem: HpsgSynsem): HpsgFeatureNode {
  if (synsemSharing(synsem) !== "shape") {
    const cached = ACTION_SYNSEM_CACHE.get(synsem);
    if (cached) return cached;
    // Type and shallow appropriateness remain available immediately via a
    // fast-properties class prototype getter without per-node defineProperty
    // dictionary-mode transitions, while retaining ACTION_SYNSEM_CACHE identity
    // so formal HPSG graph reentrancy (canonicalFeatureStructure refs) is exact.
    const selected = new LazySynsemNode(synsem);
    ACTION_SYNSEM_CACHE.set(synsem, selected);
    return selected;
  }
  return shapeSynsemFeatureStructure(synsem.head, synsem.valence, synsem.cont, synsem.nonlocal,
    Boolean(synsem.valence.instructions?.length));
}

function shapeSynsemFeatureStructure(head: HpsgSynsem["head"], valence: HpsgSynsem["valence"],
  cont: HpsgSynsem["cont"], nonlocal: HpsgSynsem["nonlocal"], hasInstructions: boolean): HpsgFeatureNode {
  const cacheKey = synsemShapeKeyFields(head, valence, cont, nonlocal, hasInstructions);
  const cached = SYNSEM_CACHE.get(cacheKey);
  if (cached) return cached;
  const headFeatures: Record<string, HpsgFeatureNode> = {};
  const method = optionalFeature(Boolean(head.method), "method-feature");
  const route = optionalFeature(Boolean(head.route), "route-feature");
  const dose = optionalFeature(Boolean(head.dose), "dose-feature");
  const schedule = optionalFeature(Boolean(head.schedule), "schedule-feature");
  if (method) headFeatures.METHOD = method;
  if (route) headFeatures.ROUTE = route;
  if (dose) headFeatures.DOSE = dose;
  if (schedule) headFeatures.SCHEDULE = schedule;

  const valenceFeatures: Record<string, HpsgFeatureNode> = {};
  const site = valence.site ? featureNode("site-feature", {
    ...(valence.site.locationOnly ? { LOCATION_ONLY: featureAtom(true, "boolean") } : {}),
    ...(valence.site.lateralComplement
      ? { LATERAL_COMPLEMENT: featureAtom(valence.site.lateralComplement, "string") } : {}),
    ...(valence.site.lateralComplementRequired
      ? { LATERAL_COMPLEMENT_REQUIRED: featureAtom(true, "boolean") } : {})
  }) : undefined;
  const prn = optionalFeature(Boolean(valence.prn), "prn-feature");
  const instructions = optionalFeature(hasInstructions, "instruction-feature");
  const patientInstruction = optionalFeature(Boolean(valence.patientInstruction), "patient-instruction-feature");
  if (site) valenceFeatures.SITE = site;
  if (prn) valenceFeatures.PRN = prn;
  if (valence.temporal) valenceFeatures.TEMPORAL = temporalDaughtersFeature(valence.temporal!);
  if (instructions) valenceFeatures.INSTRUCTIONS = instructions;
  if (patientInstruction) valenceFeatures.PATIENT_INSTRUCTION = patientInstruction;

  const contentFeatures: Record<string, HpsgFeatureNode | ReturnType<typeof featureAtom>> = {};
  if (cont.clauseKind) {
    contentFeatures.CLAUSE_KIND = featureAtom(cont.clauseKind);
  }
  if (cont.regimenAdjustment) {
    contentFeatures.REGIMEN_ADJUSTMENT = featureAtom(cont.regimenAdjustment);
  }
  if (cont.condition) contentFeatures.CONDITION = featureNode("condition-feature");
  if (cont.clinicalAdjunct) {
    contentFeatures.CLINICAL_ADJUNCT = featureNode("clinical-adjunct-feature");
  }
  if (cont.guard) contentFeatures.GUARD = featureNode("guard-feature");
  if (cont.scopedAdministrations?.length) {
    contentFeatures.SCOPED_ADMINISTRATION = featureNode("scoped-administration-feature");
  }
  if (cont.scopeClosed) contentFeatures.SCOPE_CLOSED = featureAtom(true, "boolean");
  if (cont.coordinationMarker) {
    contentFeatures.COORDINATION_MARKER = featureNode("coordination-marker-feature");
  }
  if (cont.siteRelativeMarker) {
    contentFeatures.SITE_RELATIVE_MARKER = featureNode("site-relative-marker-feature");
  }
  if (cont.sitePredicate) {
    contentFeatures.SITE_PREDICATE = featureNode("site-predicate-feature");
  }
  if (cont.siteRestriction) {
    contentFeatures.SITE_RESTRICTION = featureNode("site-restriction-feature");
  }

  const nonlocalFeatures: Record<string, HpsgFeatureNode> = {};
  if (nonlocal?.scopeRequirements?.length) {
    nonlocalFeatures.SCOPE_REQUIREMENT = featureNode("scope-requirement-feature");
  }

  const result = featureNode("synsem", {
    HEAD: featureNode("head", headFeatures),
    VALENCE: featureNode("valence", valenceFeatures),
    CONT: featureNode("content", contentFeatures),
    NONLOC: featureNode("nonlocal", nonlocalFeatures)
  });
  SYNSEM_CACHE.set(cacheKey, result);
  return result;
}

function validateSignStructure(sign: HpsgFeatureNode): void {
  const issues = validateFeatureStructure(sign, HPSG_TYPE_SYSTEM);
  if (issues.length) {
    throw new Error(`Invalid HPSG feature structure: ${issues.map((issue) => `${issue.path}: ${issue.message}`).join("; ")}`);
  }
}

export function signFeatureStructure(type: HpsgType, synsem: HpsgSynsem): HpsgFeatureNode {
  const sharing = synsemSharing(synsem);
  if (sharing !== "shape") {
    const cached = ACTION_SIGN_CACHE.get(synsem)?.get(type);
    if (cached) return cached;
    const sign = featureNode(type, { SYNSEM: synsemFeatureStructure(synsem) });
    if (sharing === "selected-full") validateSignStructure(sign);
    else if (!isValidFeatureStructureShallow(sign, HPSG_TYPE_SYSTEM)) {
      const issues = validateFeatureStructureShallow(sign, HPSG_TYPE_SYSTEM);
      if (issues.length) throw new Error(issues.map(issue => issue.path + ": " + issue.message).join("; "));
    }
    let byType = ACTION_SIGN_CACHE.get(synsem);
    if (!byType) {
      byType = new Map<HpsgType, HpsgFeatureNode>();
      ACTION_SIGN_CACHE.set(synsem, byType);
    }
    byType.set(type, sign);
    return sign;
  }
  const cacheKey = `${type}|${synsemShapeKey(synsem)}`;
  const cached = SIGN_CACHE.get(cacheKey);
  if (cached) return cached;
  const sign = featureNode(type, { SYNSEM: synsemFeatureStructure(synsem) });
  validateSignStructure(sign);
  SIGN_CACHE.set(cacheKey, sign);
  return sign;
}

interface CompiledPhraseTypeMeta {
  readonly headed: boolean;
  readonly validUnheaded: boolean;
  readonly validHeaded: boolean;
  readonly synsemType: string | undefined;
  readonly leftDtrType: string | undefined;
  readonly rightDtrType: string | undefined;
  readonly headDtrType: string | undefined;
  readonly nonHeadDtrType: string | undefined;
}
const PHRASE_META_CACHE = new Map<string, CompiledPhraseTypeMeta>();
let phraseMetaRevision = -1;

function phraseTypeMeta(motherType: HpsgType): CompiledPhraseTypeMeta {
  const rev = HPSG_TYPE_SYSTEM.revision;
  if (phraseMetaRevision !== rev) {
    PHRASE_META_CACHE.clear();
    phraseMetaRevision = rev;
  }
  let meta = PHRASE_META_CACHE.get(motherType);
  if (meta) return meta;
  if (!HPSG_TYPE_SYSTEM.hasType(motherType)) {
    meta = { headed: false, validUnheaded: false, validHeaded: false, synsemType: undefined,
      leftDtrType: undefined, rightDtrType: undefined, headDtrType: undefined, nonHeadDtrType: undefined };
    PHRASE_META_CACHE.set(motherType, meta);
    return meta;
  }
  const headed = HPSG_TYPE_SYSTEM.isSubtype(motherType, "headed-phrase");
  const appropriate = HPSG_TYPE_SYSTEM.appropriateFeatures(motherType);
  const required = HPSG_TYPE_SYSTEM.requiredFeatures(motherType);
  const synsemType = appropriate.SYNSEM?.valueType;
  const leftDtrType = appropriate.LEFT_DTR?.valueType;
  const rightDtrType = appropriate.RIGHT_DTR?.valueType;
  const headDtrType = appropriate.HEAD_DTR?.valueType;
  const nonHeadDtrType = appropriate.NON_HEAD_DTR?.valueType;
  let validUnheaded = Boolean(synsemType && leftDtrType && rightDtrType);
  let validHeaded = validUnheaded && Boolean(headDtrType && nonHeadDtrType);
  for (let i = 0; i < required.length; i++) {
    const req = required[i];
    if (req !== "SYNSEM" && req !== "LEFT_DTR" && req !== "RIGHT_DTR") {
      validUnheaded = false;
      if (req !== "HEAD_DTR" && req !== "NON_HEAD_DTR") validHeaded = false;
    }
  }
  meta = { headed, validUnheaded, validHeaded, synsemType, leftDtrType, rightDtrType, headDtrType, nonHeadDtrType };
  PHRASE_META_CACHE.set(motherType, meta);
  return meta;
}

export function combineSignFeatureStructures(
  left: HpsgFeatureNode,
  right: HpsgFeatureNode,
  motherType: HpsgType,
  headSide?: "left" | "right",
  synsemOverride?: HpsgSynsem | DeferredSelectedSynsem
): HpsgFeatureNode | undefined {
  // A mother belongs to its actual derivation. Retain its daughter DAG links
  // directly; a module-level cache of daughter pairs can retain whole trees
  // through globally shared finite-shape leaves.
  const leftSynsem = left.features.SYNSEM;
  const rightSynsem = right.features.SYNSEM;
  if (!leftSynsem || !rightSynsem) {
    return undefined;
  }
  const meta = phraseTypeMeta(motherType);
  const withHead = Boolean(meta.headed && headSide);
  if (!(withHead ? meta.validHeaded : meta.validUnheaded)) {
    return undefined;
  }
  if (!HPSG_TYPE_SYSTEM.isSubtype(left.type, meta.leftDtrType!) ||
      !HPSG_TYPE_SYSTEM.isSubtype(right.type, meta.rightDtrType!)) {
    return undefined;
  }
  if (withHead) {
    const headDtr = headSide === "left" ? left : right;
    const nonHeadDtr = headSide === "left" ? right : left;
    if (!HPSG_TYPE_SYSTEM.isSubtype(headDtr.type, meta.headDtrType!) ||
        !HPSG_TYPE_SYSTEM.isSubtype(nonHeadDtr.type, meta.nonHeadDtrType!)) {
      return undefined;
    }
  }
  let motherSynsem: HpsgFeatureNode;
  if (synsemOverride) {
    motherSynsem = typeof synsemOverride === "function" ? synsemOverride.featureNode :
      synsemFeatureStructure(synsemOverride);
  } else {
    const unified = unifyFeatureStructures(leftSynsem, rightSynsem, HPSG_TYPE_SYSTEM);
    if (!unified.value || unified.value.kind !== "node") return undefined;
    motherSynsem = unified.value;
  }
  if (motherSynsem.type !== meta.synsemType && !HPSG_TYPE_SYSTEM.isSubtype(motherSynsem.type, meta.synsemType!)) {
    return undefined;
  }
  const motherFeatures: Record<string, HpsgFeatureNode> = withHead
    ? {
      SYNSEM: motherSynsem,
      LEFT_DTR: left,
      RIGHT_DTR: right,
      HEAD_DTR: headSide === "left" ? left : right,
      NON_HEAD_DTR: headSide === "left" ? right : left
    }
    : {
      SYNSEM: motherSynsem,
      LEFT_DTR: left,
      RIGHT_DTR: right
    };
  return { kind: "node", type: motherType, features: motherFeatures };
}
