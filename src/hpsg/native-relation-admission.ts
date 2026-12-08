import { equalStructuredValues, hashStructuredValue } from "../stable-structure";
import type { HpsgInstructionRelationView } from "./native-relation-projection";
import type { HpsgSynsem } from "./signature";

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
type CompleteContentFields = AssertNoMissingFields<
  Exclude<keyof HpsgSynsem["cont"], typeof CONTENT_FIELDS[number] | ProjectedField>
>;
const CONTENT_FIELD_HASHES = CONTENT_FIELDS.map(field => hashStructuredValue(field));
const HEAD_HASH = hashStructuredValue("head"), VALENCE_HASH = hashStructuredValue("valence");
const CONT_HASH = hashStructuredValue("cont"), NONLOCAL_HASH = hashStructuredValue("nonlocal");

/** The view is the candidate's actual two fields, including undefined empties.
 * The complete declared grammar path is explicit; nested authored values keep
 * the original full structural comparison, including opaque source facts. */
export function equalNativeRelationMeaning(
  existing: HpsgSynsem, candidate: HpsgSynsem, view: HpsgInstructionRelationView
): boolean {
  if (!equalStructuredValues(existing.head, candidate.head) ||
      !equalStructuredValues(existing.valence, candidate.valence) ||
      !equalStructuredValues(existing.nonlocal, candidate.nonlocal)) return false;
  if (existing.cont !== candidate.cont) for (const field of CONTENT_FIELDS) {
    if (!equalStructuredValues(existing.cont[field], candidate.cont[field])) return false;
  }
  const relations = existing.cont.instructionRelations;
  let count = 0;
  for (let slot = 0; slot < view.relationSlots; slot++) {
    const relation = view.relationAtSlot(slot);
    if (relation === undefined) continue;
    if (!relations || count >= relations.length || !equalStructuredValues(relations[count], relation)) return false;
    count++;
  }
  if (count ? count !== relations!.length : relations !== undefined) return false;
  const markers = existing.cont.instructionRelationMarkers;
  count = 0;
  for (let slot = 0; slot < view.markerSlots; slot++) {
    const marker = view.markerAtSlot(slot);
    if (marker === undefined) continue;
    if (!markers || count >= markers.length || !equalStructuredValues(markers[count], marker)) return false;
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
