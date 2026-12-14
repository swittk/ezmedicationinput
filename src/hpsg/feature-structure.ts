import { guardNominalCount, withoutGuardNominals } from "./guard-support";
import type { AdviceArgument, AdviceFrame } from "../types";
import type { HpsgEventSyntax, HpsgEventSelection, HpsgEventHead, HpsgEventComplement, HpsgEventNominal } from "./event-constituents";
import type { EventOffsetQuantity } from "./event-lexicon";
import type { HpsgSynsem, HpsgInstructionAmount, HpsgType, HpsgInstructionRelation, HpsgInstructionRelationMarker, HpsgInstructionRelationEndpoint } from "./signature";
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
type LazySynsemSource = HpsgSynsem | (() => HpsgSynsem);

interface LazySynsemFeatureNode extends HpsgFeatureNode {
  [LAZY_SYNSEM_SOURCE]: LazySynsemSource | undefined;
  [LAZY_SYNSEM_FEATURES]: Record<string, HpsgFeatureValue> | undefined;
}

class LazySynsemNode implements LazySynsemFeatureNode {
  readonly kind = "node" as const;
  readonly type = "synsem" as const;
  [LAZY_SYNSEM_SOURCE]: LazySynsemSource | undefined;
  [LAZY_SYNSEM_FEATURES]: Record<string, HpsgFeatureValue> | undefined;

  constructor(synsem: LazySynsemSource) {
    this[LAZY_SYNSEM_SOURCE] = synsem;
    this[LAZY_SYNSEM_FEATURES] = undefined;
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
      const source = this[LAZY_SYNSEM_SOURCE]!;
      features = selectedSynsemFeatures(typeof source === "function" ? source() : source);
      this[LAZY_SYNSEM_FEATURES] = features;
      this[LAZY_SYNSEM_SOURCE] = undefined;
    }
    return features;
  }
});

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

function selectedActionValenceFeature(frames: readonly AdviceFrame[]): HpsgFeatureNode {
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

function instructionComplementsFeature(synsem: HpsgSynsem): HpsgFeatureNode {
  const members: HpsgFeatureNode[] = [];
  for (const directive of synsem.valence.instructionDirectives ?? []) {
    members.push(featureNode("instruction-complement-feature", {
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
    }));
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
  for (const coordination of synsem.valence.instructionCoordinations ?? []) members.push(featureNode("instruction-complement-feature", {
    KIND: featureAtom("action-coordination", "string"), OWNER: selectedActionFeature(coordination.left),
    COORDINATE: selectedActionFeature(coordination.right), COORDINATION: featureAtom(coordination.coordination, "string"),
    ...(coordination.implicit ? { IMPLICIT: featureAtom(true, "boolean") } : {}),
    SOURCE_START: featureAtom(coordination.sourceRange.start, "number"),
    SOURCE_END: featureAtom(coordination.sourceRange.end, "number")
  }));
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
      ...(head.connector ? { CONNECTOR: featureAtom(head.connector) } : {})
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
    values.REQUIRES = featureAtom(syntax.kind === "connector" ? "right-conjunct" : "left-conjunct");
    if (syntax.kind === "tail") values.DAUGHTER = eventSyntaxFeature(syntax.daughter);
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
function eventSelectionsFeature(selections: readonly HpsgEventSelection[]): HpsgFeatureNode {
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

function instructionRelationsFeature(
  values: readonly (HpsgInstructionRelation | HpsgInstructionRelationMarker)[]
): HpsgFeatureNode {
  let members = featureNode("instruction-relation-list-end");
  for (let index = values.length - 1; index >= 0; index--) {
    const value = values[index];
    const item = featureNode("from" in value ? "instruction-relation-feature" : "instruction-relation-marker-feature", {
      KIND: featureAtom(value.kind, "string"),
      SOURCE_START: featureAtom(value.sourceRange.start, "number"),
      SOURCE_END: featureAtom(value.sourceRange.end, "number"),
      ...(value.implicit ? { IMPLICIT: featureAtom(true, "boolean") } : {}),
      ...("from" in value ? { FROM: instructionEndpointFeature(value.from), TO: instructionEndpointFeature(value.to) } : {})
    });
    members = featureNode("instruction-relation-list-cell", { FIRST: item, REST: members });
  }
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

function temporalDaughtersFeature(synsem: HpsgSynsem): HpsgFeatureNode {
  const temporal = synsem.valence.temporal!;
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
  return [
    synsem.head.method ? "M" : "",
    synsem.head.route ? "R" : "",
    synsem.head.dose ? "D" : "",
    synsem.head.schedule ? "T" : "",
    synsem.valence.site ? "S" : "",
    synsem.valence.site?.locationOnly ? "L" : "",
    synsem.valence.site?.lateralComplement ?? "",
    synsem.valence.site?.lateralComplementRequired ? "R" : "",
    synsem.valence.prn ? "P" : "",
    synsem.valence.temporal ? "E" +
      (synsem.valence.temporal.dailyFrequencyDefault ? "D" : "") +
      (synsem.valence.temporal.singleDayDefault ? "O" : "") +
      (synsem.valence.temporal.weeklySelectorFrequency ? "W" : "") +
      (synsem.valence.temporal.independentCadence ? "C" : "") : "",
    synsem.valence.instructions?.length ? "I" : "",
    synsem.valence.patientInstruction ? "U" : "",
    synsem.cont.condition ? "C" : "",
    synsem.cont.clinicalAdjunct ? "A" : "",
    synsem.cont.guard ? `G${synsem.cont.guard.marker ?? synsem.cont.guard.operator ?? "predicate"}` : "",
    synsem.cont.scopedAdministrations?.length ? "X" : "",
    synsem.cont.scopeClosed ? "K" : "",
    synsem.cont.coordinationMarker
      ? `O${synsem.cont.coordinationMarker.coordination}:${synsem.cont.coordinationMarker.sourceRange?.start ?? ""}:${synsem.cont.coordinationMarker.sourceRange?.end ?? ""}`
      : "",
    synsem.cont.siteRelativeMarker ? "W" : "",
    synsem.cont.sitePredicate ? "V" : "",
    synsem.cont.siteRestriction ? "J" : "",
    synsem.nonlocal?.scopeRequirements?.length ? `Q${synsem.nonlocal.scopeRequirements.length}` : "",
    synsem.cont.regimenAdjustment ?? "",
    synsem.cont.clauseKind ?? ""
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
function selectedSynsemFeatures(synsem: HpsgSynsem): HpsgFeatureNode["features"] {
  const predicateDaughters: NonNullable<HpsgSynsem["valence"]["instructionCondition"]>[] = [];
  for (const scope of synsem.cont.scopedAdministrations ?? [])
    if (scope.condition.predicateDaughter) predicateDaughters.push(scope.condition.predicateDaughter);
  const headCopy = Object.assign({}, synsem.head, {
    method: synsem.head.method ? Object.assign({}, synsem.head.method, { procedureHead: undefined, actionOwner: undefined }) : undefined,
    dose: synsem.head.dose ? Object.assign({}, synsem.head.dose, { actionBinding: undefined, allocation: undefined, occurrenceMaximum: undefined }) : undefined
  });
  const valenceCopy = Object.assign({}, synsem.valence, {
    instructionCondition: undefined, instructionConditionAntecedents: undefined, instructionWithholding: undefined,
    nominalArgument: undefined, opaqueInstruction: undefined, maximumBound: undefined,
    instructionAmounts: undefined, instructionActions: undefined, instructionSiteEllipsis: undefined,
    instructionDirectives: undefined, instructionCoordinations: undefined,
    instructionSupports: undefined, instructionManners: undefined, instructionReferences: undefined,
    relativeInterval: undefined,
    temporal: synsem.valence.temporal ? Object.assign({}, synsem.valence.temporal, {
      constraints: undefined, clocks: undefined, eventAnchors: undefined, countCadences: undefined,
      coordinationRanges: undefined, durations: undefined
    }) : undefined,
    site: synsem.valence.site ? Object.assign({}, synsem.valence.site, { actionOwner: undefined, nominalRange: undefined, destination: undefined }) : undefined
  });
  const contCopy = Object.assign({}, synsem.cont, {
    utterance: undefined, condition: undefined, scopedAdministrations: undefined,
    guard: synsem.cont.guard ? Object.assign(withoutGuardNominals(synsem.cont.guard), { nominalComplements: undefined }) : undefined,
    eventSyntax: undefined, eventSelections: undefined,
    instructionRelations: undefined, instructionRelationMarkers: undefined, administrationTechnique: undefined
  });
  const baseSynsem: HpsgSynsem = synsem.nonlocal !== undefined
    ? { head: headCopy, valence: valenceCopy, cont: contCopy, nonlocal: synsem.nonlocal }
    : { head: headCopy, valence: valenceCopy, cont: contCopy };
  const base = synsemFeatureStructure(baseSynsem);
  const valence = base.features.VALENCE as HpsgFeatureNode;
  const content = base.features.CONT as HpsgFeatureNode;
  const selectedFeatures: HpsgFeatureNode["features"] = Object.assign({}, base.features);
  if (synsem.head.method?.procedureHead || synsem.head.method?.actionOwner || synsem.head.dose?.actionBinding || synsem.head.dose?.allocation || synsem.head.dose?.occurrenceMaximum) {
    const headFeatures: HpsgFeatureNode["features"] = Object.assign({}, (base.features.HEAD as HpsgFeatureNode).features);
    if (synsem.head.method?.procedureHead || synsem.head.method?.actionOwner) {
      headFeatures.METHOD = featureNode("method-feature", {
        ...(synsem.head.method.procedureHead ? { PROCEDURE_HEAD: featureAtom(true, "boolean") } : {}),
        ...(synsem.head.method.actionOwner ? { OWNER: selectedActionFeature(synsem.head.method.actionOwner) } : {}),
        HEAD_CLASS: featureAtom(synsem.head.method.headClass ?? "administration", "string")
      });
    }
    if (synsem.head.dose?.actionBinding || synsem.head.dose?.allocation || synsem.head.dose?.occurrenceMaximum) {
      headFeatures.DOSE = selectedDoseFeature(synsem.head.dose);
    }
    selectedFeatures.HEAD = featureNode("head", headFeatures);
  }
  const hasTemporal = hasTemporalDaughters(synsem);
  const hasComplements = hasInstructionComplements(synsem);
  if (synsem.valence.instructionCondition || synsem.valence.instructionConditionAntecedents?.length ||
      synsem.valence.instructionWithholding?.length || synsem.valence.instructionAmounts?.length ||
      synsem.valence.nominalArgument || hasTemporal || hasComplements ||
      synsem.valence.instructionActions?.length || synsem.valence.instructionSiteEllipsis ||
      synsem.valence.site?.actionOwner || synsem.valence.site?.destination || synsem.valence.site?.nominalRange) {
    const valFeatures: HpsgFeatureNode["features"] = Object.assign({}, valence.features);
    if (synsem.valence.instructionCondition)
      valFeatures.INSTRUCTION_CONDITION = instructionConditionFeature(synsem.valence.instructionCondition);
    if (synsem.valence.instructionConditionAntecedents?.length)
      valFeatures.CONDITION_ANTECEDENTS = instructionConditionDaughtersFeature(synsem.valence.instructionConditionAntecedents);
    if (synsem.valence.instructionWithholding?.length)
      valFeatures.INSTRUCTION_WITHHOLDING = instructionWithholdingFeature(synsem.valence.instructionWithholding);
    if (synsem.valence.nominalArgument)
      valFeatures.NOMINAL = selectedActionArgumentFeature(synsem.valence.nominalArgument);
    if (synsem.valence.instructionAmounts?.length)
      valFeatures.AMOUNTS = selectedAmountsFeature(synsem.valence.instructionAmounts);
    if (hasTemporal)
      valFeatures.TEMPORAL = temporalDaughtersFeature(synsem);
    if (hasComplements)
      valFeatures.INSTRUCTION_COMPLEMENTS = instructionComplementsFeature(synsem);
    if (synsem.valence.instructionActions?.length)
      valFeatures.ACTIONS = selectedActionValenceFeature(synsem.valence.instructionActions);
    if (synsem.valence.instructionSiteEllipsis) {
      valFeatures.INSTRUCTION_ELLIPSIS = featureNode("instruction-site-ellipsis-feature", {
        ...(synsem.valence.instructionSiteEllipsis.governor ?
          { GOVERNOR: selectedActionFeature(synsem.valence.instructionSiteEllipsis.governor) } : {}),
        ARGUMENT: selectedActionArgumentFeature(synsem.valence.instructionSiteEllipsis.argument),
        POLARITY: featureAtom("negate", "string"),
        SOURCE_START: featureAtom(synsem.valence.instructionSiteEllipsis.span.start, "number"),
        SOURCE_END: featureAtom(synsem.valence.instructionSiteEllipsis.span.end, "number")
      });
    }
    if (synsem.valence.site && (synsem.valence.site.actionOwner || synsem.valence.site.destination ||
        synsem.valence.site.nominalRange)) {
      const siteFeatures: HpsgFeatureNode["features"] = Object.assign({}, (valence.features.SITE as HpsgFeatureNode).features);
      if (synsem.valence.site.destination)
        siteFeatures.DESTINATION = selectedActionArgumentFeature(synsem.valence.site.destination);
      if (synsem.valence.site.actionOwner)
        siteFeatures.OWNER = selectedActionFeature(synsem.valence.site.actionOwner);
      if (synsem.valence.site.nominalRange) {
        siteFeatures.NOMINAL_START = featureAtom(synsem.valence.site.nominalRange.start, "number");
        siteFeatures.NOMINAL_END = featureAtom(synsem.valence.site.nominalRange.end, "number");
      }
      if (synsem.valence.site.administrationOwner)
        siteFeatures.ADMINISTRATION_OWNER = selectedActionFeature(synsem.valence.site.administrationOwner);
      if (synsem.valence.site.preparationHeads?.length)
        siteFeatures.PREPARATION_HEADS = selectedActionValenceFeature(synsem.valence.site.preparationHeads);
      if (synsem.valence.site.distributive)
        siteFeatures.DISTRIBUTIVE = featureAtom(true, "boolean");
      if (synsem.valence.site.treatmentLocus)
        siteFeatures.TREATMENT_LOCUS = featureAtom(true, "boolean");
      valFeatures.SITE = featureNode("site-feature", siteFeatures);
    }
    selectedFeatures.VALENCE = featureNode("valence", valFeatures);
  } else {
    selectedFeatures.VALENCE = valence;
  }
  const contFeatures: HpsgFeatureNode["features"] = Object.assign({}, content.features);
  if (guardNominalCount(synsem.cont.guard)) {
    contFeatures.GUARD = featureNode("guard-feature", {
      NOMINAL_COMPLEMENTS: guardNominalComplementsFeature(synsem.cont.guard!.nominalComplements!)
    });
  }
  if (synsem.cont.utterance)
    contFeatures.UTTERANCE = utteranceFeature(synsem.cont.utterance);
  if (synsem.cont.administrationTechnique) {
    const techFeatures: HpsgFeatureNode["features"] = {
      KIND: featureAtom(synsem.cont.administrationTechnique.kind, "string"),
      HEAD: selectedActionFeature(synsem.cont.administrationTechnique.head),
      COMPLEMENT: selectedActionFeature(synsem.cont.administrationTechnique.complement)
    };
    if (synsem.cont.administrationTechnique.continuation)
      techFeatures.CONTINUATION = selectedActionFeature(synsem.cont.administrationTechnique.continuation);
    contFeatures.ADMINISTRATION_TECHNIQUE = featureNode("administration-technique-feature", techFeatures);
  }
  if (synsem.cont.condition) {
    contFeatures.CONDITION = featureNode("condition-feature",
      synsem.cont.condition.predicateDaughter
        ? { PREDICATE_DAUGHTER: instructionConditionFeature(synsem.cont.condition.predicateDaughter) }
        : {});
  }
  if (synsem.cont.scopedAdministrations?.length) {
    contFeatures.SCOPED_ADMINISTRATION = featureNode("scoped-administration-feature",
      predicateDaughters.length ? { PREDICATE_DAUGHTERS: instructionConditionDaughtersFeature(predicateDaughters) } : {});
  }
  if (synsem.cont.eventSyntax)
    contFeatures.EVENT_SYNTAX = eventSyntaxFeature(synsem.cont.eventSyntax);
  if (synsem.cont.eventSelections?.length)
    contFeatures.EVENTS = eventSelectionsFeature(synsem.cont.eventSelections);
  if (synsem.cont.instructionRelations?.length)
    contFeatures.INSTRUCTION_RELATIONS = instructionRelationsFeature(synsem.cont.instructionRelations);
  if (synsem.cont.instructionRelationMarkers?.length)
    contFeatures.INSTRUCTION_LINKERS = instructionRelationsFeature(synsem.cont.instructionRelationMarkers);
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
 * Expose the existing typed AVM shell now; materialize the actual source
 * once, when either the AVM or the eventual published sign reads it.
 * The materializer owns a fresh selected SYNSEM for this occurrence. */
export function deferSelectedSynsem(materialize: () => HpsgSynsem): DeferredSelectedSynsem {
  let synsem: HpsgSynsem | undefined;
  let build: (() => HpsgSynsem) | undefined = materialize;
  function read(): HpsgSynsem {
    if (!synsem) {
      synsem = build!();
      build = undefined;
      ACTION_SYNSEM_CACHE.set(synsem, node);
    }
    return synsem;
  }
  const node = new LazySynsemNode(read);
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
  const cacheKey = synsemShapeKey(synsem);
  const cached = SYNSEM_CACHE.get(cacheKey);
  if (cached) return cached;
  const headFeatures: Record<string, HpsgFeatureNode> = {};
  const method = optionalFeature(Boolean(synsem.head.method), "method-feature");
  const route = optionalFeature(Boolean(synsem.head.route), "route-feature");
  const dose = optionalFeature(Boolean(synsem.head.dose), "dose-feature");
  const schedule = optionalFeature(Boolean(synsem.head.schedule), "schedule-feature");
  if (method) headFeatures.METHOD = method;
  if (route) headFeatures.ROUTE = route;
  if (dose) headFeatures.DOSE = dose;
  if (schedule) headFeatures.SCHEDULE = schedule;

  const valenceFeatures: Record<string, HpsgFeatureNode> = {};
  const site = synsem.valence.site ? featureNode("site-feature", {
    ...(synsem.valence.site.locationOnly ? { LOCATION_ONLY: featureAtom(true, "boolean") } : {}),
    ...(synsem.valence.site.lateralComplement
      ? { LATERAL_COMPLEMENT: featureAtom(synsem.valence.site.lateralComplement, "string") } : {}),
    ...(synsem.valence.site.lateralComplementRequired
      ? { LATERAL_COMPLEMENT_REQUIRED: featureAtom(true, "boolean") } : {})
  }) : undefined;
  const prn = optionalFeature(Boolean(synsem.valence.prn), "prn-feature");
  const instructions = optionalFeature(Boolean(synsem.valence.instructions?.length), "instruction-feature");
  const patientInstruction = optionalFeature(Boolean(synsem.valence.patientInstruction), "patient-instruction-feature");
  if (site) valenceFeatures.SITE = site;
  if (prn) valenceFeatures.PRN = prn;
  if (synsem.valence.temporal) valenceFeatures.TEMPORAL = temporalDaughtersFeature(synsem);
  if (instructions) valenceFeatures.INSTRUCTIONS = instructions;
  if (patientInstruction) valenceFeatures.PATIENT_INSTRUCTION = patientInstruction;

  const contentFeatures: Record<string, HpsgFeatureNode | ReturnType<typeof featureAtom>> = {};
  if (synsem.cont.clauseKind) {
    contentFeatures.CLAUSE_KIND = featureAtom(synsem.cont.clauseKind);
  }
  if (synsem.cont.regimenAdjustment) {
    contentFeatures.REGIMEN_ADJUSTMENT = featureAtom(synsem.cont.regimenAdjustment);
  }
  if (synsem.cont.condition) contentFeatures.CONDITION = featureNode("condition-feature");
  if (synsem.cont.clinicalAdjunct) {
    contentFeatures.CLINICAL_ADJUNCT = featureNode("clinical-adjunct-feature");
  }
  if (synsem.cont.guard) contentFeatures.GUARD = featureNode("guard-feature");
  if (synsem.cont.scopedAdministrations?.length) {
    contentFeatures.SCOPED_ADMINISTRATION = featureNode("scoped-administration-feature");
  }
  if (synsem.cont.scopeClosed) contentFeatures.SCOPE_CLOSED = featureAtom(true, "boolean");
  if (synsem.cont.coordinationMarker) {
    contentFeatures.COORDINATION_MARKER = featureNode("coordination-marker-feature");
  }
  if (synsem.cont.siteRelativeMarker) {
    contentFeatures.SITE_RELATIVE_MARKER = featureNode("site-relative-marker-feature");
  }
  if (synsem.cont.sitePredicate) {
    contentFeatures.SITE_PREDICATE = featureNode("site-predicate-feature");
  }
  if (synsem.cont.siteRestriction) {
    contentFeatures.SITE_RESTRICTION = featureNode("site-restriction-feature");
  }

  const nonlocalFeatures: Record<string, HpsgFeatureNode> = {};
  if (synsem.nonlocal?.scopeRequirements?.length) {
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
