import { equalStructuredValues, hashStructuredValue } from "../stable-structure";
import type { AdviceFrame } from "../types";
import type { HpsgInstructionRelationView } from "./native-relation-projection";
import type { HpsgInstructionRelation, HpsgInstructionRelationEndpoint, HpsgInstructionRelationMarker, HpsgSynsem } from "./signature";

type ProjectedField = "instructionRelations" | "instructionRelationMarkers";
const CONTENT_FIELDS = [
  "utterance", "eventSyntax", "eventSelections", "regimenAdjustment", "clauseKind",
  "condition", "clinicalAdjunct", "guard", "scopedAdministrations", "scopeClosed",
  "coordinationMarker", "administrationTechnique", "siteRelativeMarker", "sitePredicate", "siteRestriction"
] as const;
// New grammar fields cannot silently escape this typed admission contract.
type AssertNoMissingFields<T extends never> = T;
type CompleteSynsemFields = AssertNoMissingFields<
  Exclude<keyof HpsgSynsem, "head" | "valence" | "cont" | "nonlocal">
>;
type CompleteHeadFields = AssertNoMissingFields<
  Exclude<keyof HpsgSynsem["head"], "method" | "route" | "dose" | "schedule">
>;
type CompleteNonlocalFields = AssertNoMissingFields<
  Exclude<keyof NonNullable<HpsgSynsem["nonlocal"]>, "scopeRequirements">
>;
type CompleteValenceFields = AssertNoMissingFields<
  Exclude<keyof HpsgSynsem["valence"],
    "site" | "prn" | "temporal" | "nominalArgument" | "opaqueInstruction" | "maximumBound" |
    "instructionActions" | "instructionDirectives" | "instructionCoordinations" | "instructionAmounts" |
    "instructionReferences" | "instructionCondition" | "instructionConditionAntecedents" |
    "instructionWithholding" | "instructionSupports" | "instructionManners" | "relativeInterval" |
    "instructionSiteEllipsis" | "instructions" | "patientInstruction">
>;
type CompleteContentFields = AssertNoMissingFields<
  Exclude<keyof HpsgSynsem["cont"], typeof CONTENT_FIELDS[number] | ProjectedField>
>;
type CompleteMarkerFields = AssertNoMissingFields<
  Exclude<keyof HpsgInstructionRelationMarker, "kind" | "sourceRange" | "implicit">
>;
type CompleteEndpointFields = AssertNoMissingFields<
  Exclude<keyof HpsgInstructionRelationEndpoint, "sourceRange" | "action" | "administration">
>;
type CompleteRelationFields = AssertNoMissingFields<
  Exclude<keyof HpsgInstructionRelation, "kind" | "from" | "to" | "sourceRange" | "implicit">
>;
type CompleteAdviceFrameFields = AssertNoMissingFields<
  Exclude<keyof AdviceFrame,
    "authoredOccurrenceId" | "force" | "polarity" | "polaritySource" | "modality" | "predicate" |
    "relation" | "sourceRelationCoding" | "args" | "span" | "sourceText" | "sequenceIndex" |
    "origin" | "confidence" | "coding" | "sourceId" | "sourceExtensions">
>;
const CONTENT_FIELD_HASHES = CONTENT_FIELDS.map(field => hashStructuredValue(field));
const HEAD_HASH = hashStructuredValue("head"), VALENCE_HASH = hashStructuredValue("valence");
const CONT_HASH = hashStructuredValue("cont"), NONLOCAL_HASH = hashStructuredValue("nonlocal");

function equalAdviceFrame(a: AdviceFrame | undefined, b: AdviceFrame | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.force !== b.force || a.polarity !== b.polarity || a.polaritySource !== b.polaritySource ||
      a.modality !== b.modality || a.relation !== b.relation ||
      a.span.start !== b.span.start || a.span.end !== b.span.end ||
      a.sourceText !== b.sourceText || a.args.length !== b.args.length ||
      a.authoredOccurrenceId !== b.authoredOccurrenceId ||
      a.sequenceIndex !== b.sequenceIndex || a.origin !== b.origin ||
      a.confidence !== b.confidence || a.sourceId !== b.sourceId) return false;
  if (a.predicate !== b.predicate && !equalStructuredValues(a.predicate, b.predicate)) return false;
  if (a.args !== b.args) {
    for (let i = 0; i < a.args.length; i++) {
      if (a.args[i] !== b.args[i] && !equalStructuredValues(a.args[i], b.args[i])) return false;
    }
  }
  return (a.sourceRelationCoding === b.sourceRelationCoding || equalStructuredValues(a.sourceRelationCoding, b.sourceRelationCoding)) &&
    (a.coding === b.coding || equalStructuredValues(a.coding, b.coding)) &&
    (a.sourceExtensions === b.sourceExtensions || equalStructuredValues(a.sourceExtensions, b.sourceExtensions));
}

function equalAdviceFrameList(a: readonly AdviceFrame[] | undefined, b: readonly AdviceFrame[] | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (!equalAdviceFrame(a[i], b[i])) return false;
  }
  return true;
}

function equalRelationMarker(a: HpsgInstructionRelationMarker, b: HpsgInstructionRelationMarker): boolean {
  if (a === b) return true;
  return a.kind === b.kind && a.implicit === b.implicit &&
    a.sourceRange.start === b.sourceRange.start && a.sourceRange.end === b.sourceRange.end;
}

function equalRelationEndpoint(a: HpsgInstructionRelationEndpoint, b: HpsgInstructionRelationEndpoint): boolean {
  if (a === b) return true;
  if (a.administration !== b.administration ||
      a.sourceRange.start !== b.sourceRange.start || a.sourceRange.end !== b.sourceRange.end) return false;
  return equalAdviceFrame(a.action, b.action);
}

function equalInstructionRelation(a: HpsgInstructionRelation, b: HpsgInstructionRelation): boolean {
  if (a === b) return true;
  if (a.kind !== b.kind || a.implicit !== b.implicit ||
      a.sourceRange.start !== b.sourceRange.start || a.sourceRange.end !== b.sourceRange.end) return false;
  return equalRelationEndpoint(a.from, b.from) && equalRelationEndpoint(a.to, b.to);
}

function equalHead(a: HpsgSynsem["head"], b: HpsgSynsem["head"]): boolean {
  if (a === b) return true;
  return (a.dose === b.dose || equalStructuredValues(a.dose, b.dose)) &&
    (a.method === b.method || equalStructuredValues(a.method, b.method)) &&
    (a.route === b.route || equalStructuredValues(a.route, b.route)) &&
    (a.schedule === b.schedule || equalStructuredValues(a.schedule, b.schedule));
}

function equalNonlocal(a: HpsgSynsem["nonlocal"], b: HpsgSynsem["nonlocal"]): boolean {
  if (a === b) return true;
  const ar = a?.scopeRequirements, br = b?.scopeRequirements;
  if (ar === undefined && br === undefined) return Boolean(a) === Boolean(b);
  if (!a || !b) return false;
  return equalStructuredValues(ar, br);
}

function equalValence(a: HpsgSynsem["valence"], b: HpsgSynsem["valence"]): boolean {
  if (a === b) return true;
  if (!equalAdviceFrameList(a.instructionActions, b.instructionActions)) return false;
  if (a.site !== b.site && !equalStructuredValues(a.site, b.site)) return false;
  if (a.prn !== b.prn && !equalStructuredValues(a.prn, b.prn)) return false;
  if (a.temporal !== b.temporal && !equalStructuredValues(a.temporal, b.temporal)) return false;
  if (a.instructions !== b.instructions && !equalStructuredValues(a.instructions, b.instructions)) return false;
  if (a.instructionDirectives !== b.instructionDirectives && !equalStructuredValues(a.instructionDirectives, b.instructionDirectives)) return false;
  if (a.instructionCoordinations !== b.instructionCoordinations && !equalStructuredValues(a.instructionCoordinations, b.instructionCoordinations)) return false;
  if (a.instructionAmounts !== b.instructionAmounts && !equalStructuredValues(a.instructionAmounts, b.instructionAmounts)) return false;
  if (a.instructionReferences !== b.instructionReferences && !equalStructuredValues(a.instructionReferences, b.instructionReferences)) return false;
  if (a.instructionCondition !== b.instructionCondition && !equalStructuredValues(a.instructionCondition, b.instructionCondition)) return false;
  if (a.instructionConditionAntecedents !== b.instructionConditionAntecedents && !equalStructuredValues(a.instructionConditionAntecedents, b.instructionConditionAntecedents)) return false;
  if (a.instructionWithholding !== b.instructionWithholding && !equalStructuredValues(a.instructionWithholding, b.instructionWithholding)) return false;
  if (a.instructionSupports !== b.instructionSupports && !equalStructuredValues(a.instructionSupports, b.instructionSupports)) return false;
  if (a.instructionManners !== b.instructionManners && !equalStructuredValues(a.instructionManners, b.instructionManners)) return false;
  if (a.relativeInterval !== b.relativeInterval && !equalStructuredValues(a.relativeInterval, b.relativeInterval)) return false;
  if (a.instructionSiteEllipsis !== b.instructionSiteEllipsis && !equalStructuredValues(a.instructionSiteEllipsis, b.instructionSiteEllipsis)) return false;
  if (a.nominalArgument !== b.nominalArgument && !equalStructuredValues(a.nominalArgument, b.nominalArgument)) return false;
  if (a.opaqueInstruction !== b.opaqueInstruction && !equalStructuredValues(a.opaqueInstruction, b.opaqueInstruction)) return false;
  if (a.maximumBound !== b.maximumBound && !equalStructuredValues(a.maximumBound, b.maximumBound)) return false;
  if (a.patientInstruction !== b.patientInstruction && !equalStructuredValues(a.patientInstruction, b.patientInstruction)) return false;
  return true;
}

/** Direct typed comparison for non-projected synsems matching equalStructuredValues exactly. */
export function equalSynsemMeaning(existing: HpsgSynsem, candidate: HpsgSynsem): boolean {
  if (existing === candidate) return true;
  if (!equalNonlocal(existing.nonlocal, candidate.nonlocal) ||
      !equalHead(existing.head, candidate.head) ||
      !equalValence(existing.valence, candidate.valence)) return false;
  const ec = existing.cont, cc = candidate.cont;
  if (ec === cc) return true;
  const em = ec.instructionRelationMarkers, cm = cc.instructionRelationMarkers;
  if (em !== cm) {
    if (!em || !cm || em.length !== cm.length) return false;
    for (let i = 0; i < em.length; i++) if (!equalRelationMarker(em[i], cm[i])) return false;
  }
  const er = ec.instructionRelations, cr = cc.instructionRelations;
  if (er !== cr) {
    if (!er || !cr || er.length !== cr.length) return false;
    for (let i = 0; i < er.length; i++) if (!equalInstructionRelation(er[i], cr[i])) return false;
  }
  for (let i = 0; i < CONTENT_FIELDS.length; i++) {
    const field = CONTENT_FIELDS[i];
    const ev = ec[field], cv = cc[field];
    if (ev !== cv && !equalStructuredValues(ev, cv)) return false;
  }
  return true;
}

/** The view is the candidate's actual two fields, including undefined empties.
 * The complete declared grammar path is explicit; nested authored values keep
 * the original full structural comparison, including opaque source facts. */
export function equalNativeRelationMeaning(
  existing: HpsgSynsem, candidate: HpsgSynsem, view: HpsgInstructionRelationView
): boolean {
  if (!equalHead(existing.head, candidate.head) ||
      !equalValence(existing.valence, candidate.valence) ||
      !equalNonlocal(existing.nonlocal, candidate.nonlocal)) return false;
  if (existing.cont !== candidate.cont) for (const field of CONTENT_FIELDS) {
    if (!equalStructuredValues(existing.cont[field], candidate.cont[field])) return false;
  }
  const relations = existing.cont.instructionRelations;
  let count = 0;
  for (let slot = 0; slot < view.relationSlots; slot++) {
    const relation = view.relationAtSlot(slot);
    if (relation === undefined) continue;
    if (!relations || count >= relations.length || !equalInstructionRelation(relations[count], relation)) return false;
    count++;
  }
  if (count ? count !== relations!.length : relations !== undefined) return false;
  const markers = existing.cont.instructionRelationMarkers;
  count = 0;
  for (let slot = 0; slot < view.markerSlots; slot++) {
    const marker = view.markerAtSlot(slot);
    if (marker === undefined) continue;
    if (!markers || count >= markers.length || !equalRelationMarker(markers[count], marker)) return false;
    count++;
  }
  return count ? count === markers!.length : markers === undefined;
}

/** One parse's uniform candidate buckets omit only the two deferred fields.
 * Omitted-field roots have separate caches from ordinary immutable subvalues;
 * a content/SYNSEM object used elsewhere still receives its complete hash.
 * Every collision requires native full or projected equality before packing. */
export class NativeRelationAdmissionHash {
  private readonly values = new WeakMap<object, number>();
  private readonly synsems = new WeakMap<object, number>();
  private readonly contents = new WeakMap<object, number>();

  hash(synsem: HpsgSynsem): number {
    const cached = this.synsems.get(synsem);
    if (cached !== undefined) return cached;
    let hash = (0x6a09e667 +
      Math.imul(HEAD_HASH ^ hashStructuredValue(synsem.head, this.values), 0x01000193) +
      Math.imul(VALENCE_HASH ^ hashStructuredValue(synsem.valence, this.values), 0x01000193) +
      Math.imul(CONT_HASH ^ this.content(synsem.cont), 0x01000193)) >>> 0;
    let count = 3;
    if (synsem.nonlocal !== undefined) {
      hash = (hash + Math.imul(NONLOCAL_HASH ^ hashStructuredValue(synsem.nonlocal, this.values), 0x01000193)) >>> 0;
      count++;
    }
    const result = Math.imul(hash ^ count, 0x01000193) >>> 0;
    this.synsems.set(synsem, result);
    return result;
  }

  private content(value: HpsgSynsem["cont"]): number {
    const cached = this.contents.get(value);
    if (cached !== undefined) return cached;
    let hash = 0x6a09e667, count = 0;
    for (let index = 0; index < CONTENT_FIELDS.length; index++) {
      const part = value[CONTENT_FIELDS[index]];
      if (part === undefined) continue;
      hash = (hash + Math.imul(CONTENT_FIELD_HASHES[index] ^
        hashStructuredValue(part, this.values), 0x01000193)) >>> 0;
      count++;
    }
    const result = Math.imul(hash ^ count, 0x01000193) >>> 0;
    this.contents.set(value, result);
    return result;
  }
}
