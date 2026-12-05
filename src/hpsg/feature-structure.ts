import type { AdviceArgument, AdviceFrame } from "../types";
import type { HpsgEventSyntax, HpsgEventSelection, HpsgEventHead, HpsgEventComplement, HpsgEventNominal } from "./event-constituents";
import type { EventOffsetQuantity } from "./event-lexicon";
import type { HpsgSynsem, HpsgType, HpsgInstructionRelation, HpsgInstructionRelationMarker, HpsgInstructionRelationEndpoint } from "./signature";
import {
  HPSG_TYPE_SYSTEM,
  featureAtom,
  featureNode,
  unifyFeatureStructures,
  validateFeatureStructure,
  validateFeatureStructureShallow,
  type HpsgFeatureNode
} from "./type-system";

// Typed feature graphs are immutable once constructed. The domain parser has a
// small finite set of structural SYNSEM shapes, so cache them instead of
// repeatedly allocating and re-validating equivalent AVMs for chart derivations.
const SYNSEM_CACHE = new Map<string, HpsgFeatureNode>();
const SIGN_CACHE = new Map<string, HpsgFeatureNode>();
const COMBINE_CACHE = new WeakMap<HpsgFeatureNode, WeakMap<HpsgFeatureNode, Map<string, HpsgFeatureNode | null>>>();
// Source-specific semantic graphs use weak caches; the finite shape cache above
// must never retain one entry per parsed medication instruction.
const ACTION_CACHE = new WeakMap<AdviceFrame, HpsgFeatureNode>();
const ACTION_SYNSEM_CACHE = new WeakMap<HpsgSynsem, HpsgFeatureNode>();
const ACTION_SIGN_CACHE = new WeakMap<HpsgSynsem, Map<HpsgType, HpsgFeatureNode>>();

function selectedActionArgumentFeature(argument: AdviceArgument): HpsgFeatureNode {
  const values: Record<string, ReturnType<typeof featureAtom>> = {
    ROLE: featureAtom(argument.role, "string"), VALUE: featureAtom(argument.normalized ?? argument.text, "string")
  };
  if (argument.relation) values.RELATION = featureAtom(argument.relation, "string");
  if (argument.relationAlternatives?.length)
    values.RELATION_ALTERNATIVES = featureAtom(argument.relationAlternatives, "json");
  if (argument.conceptId) values.CONCEPT = featureAtom(argument.conceptId, "string");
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
      ...(head.unresolved ? { UNRESOLVED: featureAtom(true, "boolean") } : {}),
      ...(head.nominalRelation ? { NOMINAL_RELATION: featureAtom(head.nominalRelation) } : {}),
      ...(head.argumentRelation ? { ARGUMENT_RELATION: featureAtom(head.argumentRelation) } : {}),
      ...(head.quantity ? { QUANTITY: eventQuantityFeature(head.quantity) } : {}),
      ...(head.nominal ? { NOMINAL: eventNominalFeature(head.nominal) } : {}),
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
  const node = featureNode("event-selection-feature", {
    KIND: featureAtom(selection.kind), SOURCE_START: featureAtom(selection.source.start, "number"),
    SOURCE_END: featureAtom(selection.source.end, "number"), DAUGHTERS: eventHeadsFeature(selection.daughters),
    ...(selection.coordination ? { COORDINATION: featureAtom(selection.coordination) } : {}),
    ...(selection.representation ? { REPRESENTATION: featureAtom(selection.representation) } : {}),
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
  if (syntax.kind === "measure") {
    values.QUANTITY = eventQuantityFeature(syntax.quantity); values.REQUIRES = featureAtom("event");
  }
  if (syntax.kind === "connector" || syntax.kind === "tail") {
    values.CONNECTOR = featureAtom(syntax.connector); values.COORDINATION = featureAtom(syntax.coordination);
    values.REQUIRES = featureAtom(syntax.kind === "connector" ? "right-conjunct" : "left-conjunct");
    if (syntax.kind === "tail") values.DAUGHTER = eventSyntaxFeature(syntax.daughter);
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

function synsemShapeKey(synsem: HpsgSynsem): string {
  return [
    synsem.head.method ? "M" : "",
    synsem.head.route ? "R" : "",
    synsem.head.dose ? "D" : "",
    synsem.head.schedule ? "T" : "",
    synsem.valence.site ? "S" : "",
    synsem.valence.prn ? "P" : "",
    synsem.valence.temporal ? "E" : "",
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

export function synsemFeatureStructure(synsem: HpsgSynsem): HpsgFeatureNode {
  if (synsem.valence.instructionActions?.length || synsem.valence.instructionSiteEllipsis || synsem.valence.site?.actionOwner || synsem.cont.eventSyntax || synsem.cont.eventSelections?.length ||
      synsem.cont.instructionRelations?.length || synsem.cont.instructionRelationMarkers?.length) {
    const cached = ACTION_SYNSEM_CACHE.get(synsem);
    if (cached) return cached;
    const base = synsemFeatureStructure({ ...synsem, valence: { ...synsem.valence, instructionActions: undefined, instructionSiteEllipsis: undefined,
      site: synsem.valence.site ? { ...synsem.valence.site, actionOwner: undefined } : undefined },
      cont: { ...synsem.cont, eventSyntax: undefined, eventSelections: undefined,
        instructionRelations: undefined, instructionRelationMarkers: undefined } });
    const valence = base.features.VALENCE as HpsgFeatureNode;
    const content = base.features.CONT as HpsgFeatureNode;
    const selected = featureNode("synsem", { ...base.features,
      VALENCE: synsem.valence.instructionActions?.length || synsem.valence.instructionSiteEllipsis || synsem.valence.site?.actionOwner ? featureNode("valence", {
        ...valence.features,
        ...(synsem.valence.instructionActions?.length
          ? { ACTIONS: selectedActionValenceFeature(synsem.valence.instructionActions) } : {}),
        ...(synsem.valence.instructionSiteEllipsis ? { INSTRUCTION_ELLIPSIS: featureNode("instruction-site-ellipsis-feature", {
          GOVERNOR: selectedActionFeature(synsem.valence.instructionSiteEllipsis.governor),
          ARGUMENT: selectedActionArgumentFeature(synsem.valence.instructionSiteEllipsis.argument),
          POLARITY: featureAtom("negate", "string"),
          SOURCE_START: featureAtom(synsem.valence.instructionSiteEllipsis.span.start, "number"),
          SOURCE_END: featureAtom(synsem.valence.instructionSiteEllipsis.span.end, "number")
        }) } : {}),
        ...(synsem.valence.site?.actionOwner ? { SITE: featureNode("site-feature", {
          ...(valence.features.SITE as HpsgFeatureNode).features,
          OWNER: selectedActionFeature(synsem.valence.site.actionOwner)
        }) } : {})
      }) : valence,
      CONT: featureNode("content", { ...content.features,
        ...(synsem.cont.eventSyntax ? { EVENT_SYNTAX: eventSyntaxFeature(synsem.cont.eventSyntax) } : {}),
        ...(synsem.cont.eventSelections?.length ? { EVENTS: eventSelectionsFeature(synsem.cont.eventSelections) } : {}),
        ...(synsem.cont.instructionRelations?.length
          ? { INSTRUCTION_RELATIONS: instructionRelationsFeature(synsem.cont.instructionRelations) } : {}),
        ...(synsem.cont.instructionRelationMarkers?.length
          ? { INSTRUCTION_LINKERS: instructionRelationsFeature(synsem.cont.instructionRelationMarkers) } : {})
      })
    });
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
  const site = optionalFeature(Boolean(synsem.valence.site), "site-feature");
  const prn = optionalFeature(Boolean(synsem.valence.prn), "prn-feature");
  const instructions = optionalFeature(Boolean(synsem.valence.instructions?.length), "instruction-feature");
  const patientInstruction = optionalFeature(Boolean(synsem.valence.patientInstruction), "patient-instruction-feature");
  if (site) valenceFeatures.SITE = site;
  if (prn) valenceFeatures.PRN = prn;
  if (synsem.valence.temporal) valenceFeatures.TEMPORAL = featureNode("temporal-valence-feature");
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

export function signFeatureStructure(type: HpsgType, synsem: HpsgSynsem): HpsgFeatureNode {
  if (synsem.valence.instructionActions?.length || synsem.valence.instructionSiteEllipsis || synsem.valence.site?.actionOwner || synsem.cont.eventSyntax || synsem.cont.eventSelections?.length ||
      synsem.cont.instructionRelations?.length || synsem.cont.instructionRelationMarkers?.length) {
    const cached = ACTION_SIGN_CACHE.get(synsem)?.get(type);
    if (cached) return cached;
    const sign = featureNode(type, { SYNSEM: synsemFeatureStructure(synsem) });
    const issues = validateFeatureStructureShallow(sign, HPSG_TYPE_SYSTEM);
    if (issues.length) throw new Error(issues.map(issue => issue.path + ": " + issue.message).join("; "));
    const byType = ACTION_SIGN_CACHE.get(synsem) ?? new Map<HpsgType, HpsgFeatureNode>();
    byType.set(type, sign); ACTION_SIGN_CACHE.set(synsem, byType);
    return sign;
  }
  const cacheKey = `${type}|${synsemShapeKey(synsem)}`;
  const cached = SIGN_CACHE.get(cacheKey);
  if (cached) return cached;
  const sign = featureNode(type, { SYNSEM: synsemFeatureStructure(synsem) });
  const issues = validateFeatureStructure(sign, HPSG_TYPE_SYSTEM);
  if (issues.length) {
    throw new Error(`Invalid HPSG feature structure: ${issues.map((issue) => `${issue.path}: ${issue.message}`).join("; ")}`);
  }
  SIGN_CACHE.set(cacheKey, sign);
  return sign;
}

export function combineSignFeatureStructures(
  left: HpsgFeatureNode,
  right: HpsgFeatureNode,
  motherType: HpsgType,
  headSide?: "left" | "right",
  synsemOverride?: HpsgSynsem
): HpsgFeatureNode | undefined {
  let byRight = COMBINE_CACHE.get(left);
  if (!byRight) {
    byRight = new WeakMap();
    COMBINE_CACHE.set(left, byRight);
  }
  let byType = byRight.get(right);
  if (!byType) {
    byType = new Map();
    byRight.set(right, byType);
  }
  const cacheType = `${motherType}|${headSide ?? "none"}|${synsemOverride ? synsemShapeKey(synsemOverride) : "unify"}`;
  const valueBearingOverride = Boolean(synsemOverride && (synsemOverride.valence.instructionActions?.length ||
    synsemOverride.valence.instructionSiteEllipsis || synsemOverride.valence.site?.actionOwner || synsemOverride.cont.eventSyntax || synsemOverride.cont.eventSelections?.length));
  if (!valueBearingOverride && byType.has(cacheType)) return byType.get(cacheType) ?? undefined;
  const leftSynsem = left.features.SYNSEM;
  const rightSynsem = right.features.SYNSEM;
  if (!leftSynsem || !rightSynsem) {
    byType.set(cacheType, null);
    return undefined;
  }
  let motherSynsem: HpsgFeatureNode;
  if (synsemOverride) {
    motherSynsem = synsemFeatureStructure(synsemOverride);
  } else {
    const unified = unifyFeatureStructures(leftSynsem, rightSynsem, HPSG_TYPE_SYSTEM);
    if (!unified.value || unified.value.kind !== "node") {
      byType.set(cacheType, null);
      return undefined;
    }
    motherSynsem = unified.value;
  }
  const motherFeatures: Record<string, HpsgFeatureNode> = {
    SYNSEM: motherSynsem,
    LEFT_DTR: left,
    RIGHT_DTR: right
  };
  if (HPSG_TYPE_SYSTEM.isSubtype(motherType, "headed-phrase") && headSide) {
    motherFeatures.HEAD_DTR = headSide === "left" ? left : right;
    motherFeatures.NON_HEAD_DTR = headSide === "left" ? right : left;
  }
  const mother = featureNode(motherType, motherFeatures);
  if (validateFeatureStructureShallow(mother, HPSG_TYPE_SYSTEM).length) {
    byType.set(cacheType, null);
    return undefined;
  }
  if (!valueBearingOverride) byType.set(cacheType, mother);
  return mother;
}
