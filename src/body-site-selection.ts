/** Clinical containment and multiplicity of already identified anatomy.
 * No source parsing, provider lookup or wording belongs in this module. */
import { getDoseUnitKind } from "./unit-lexicon";
import { codingSystemWithSnomedDefault, SNOMED_SYSTEM, SNOMED_CT_BILATERAL_QUALIFIER_CODE,
  SNOMED_CT_LEFT_QUALIFIER_CODE, SNOMED_CT_RIGHT_QUALIFIER_CODE } from "./snomed";
import { parseSnomedBodySiteLateralityPostcoordinationCode } from "./snomed-postcoordination";
import type { CanonicalDoseExpr, CanonicalSiteExpr, FhirCoding } from "./types";

export function normalizeAdministrationTargetCount(value: number | undefined): number | undefined {
  // Counts 0/1 do not require a multiplicity marker. Avoid a conversion for
  // the overwhelmingly common absent/single-target values.
  return value !== undefined && value >= 2 && Number.isFinite(value)
    ? Math.trunc(value) : undefined;
}

/** Declared anatomical refinements, independent of their localized labels. */
export const BODY_SITE_REFINEMENTS: Readonly<Record<string, {
  broader: string; lateralized?: true; unqualified?: string; lateralityCode?: string;
  /** Registered administration wording can share a selector while retaining distinct anatomy. */
  selectionEquivalentToBroader?: true;
}>> = {
  "40983000": { broader: "53120007" }, // Upper arm -> upper limb.
  "362793004": { broader: "61685007" }, // Lower leg -> lower limb.
  "66480008": { broader: "14975008", lateralized: true, lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Left forearm -> forearm.
  "64262003": { broader: "14975008", lateralized: true, lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Right forearm -> forearm.
  "5951000": { broader: "8205005", lateralized: true, lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Left wrist -> wrist.
  "9736006": { broader: "8205005", lateralized: true, lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Right wrist -> wrist.
  "287679003": { broader: "29836001", lateralized: true, lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Left hip -> hip.
  "287579007": { broader: "29836001", lateralized: true, lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Right hip -> hip.
  "85151006": { broader: "85562004", lateralized: true, lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Left hand -> hand.
  "78791008": { broader: "85562004", lateralized: true, lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Right hand -> hand.
  // The stock otic terminology uses ear/inside ear for the canal administration region.
  "181178004": { broader: "117590005", selectionEquivalentToBroader: true }, // External auditory canal -> ear-related structure.
  "368148009": { broader: "127949000", lateralized: true, lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Left elbow -> elbow.
  "368149001": { broader: "127949000", lateralized: true, lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Right elbow -> elbow.
  "91775009": { broader: "16982005", lateralized: true, lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Left shoulder -> shoulder.
  "91774008": { broader: "16982005", lateralized: true, lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Right shoulder -> shoulder.
  "36701003": { broader: "72696002", lateralized: true, lateralityCode: SNOMED_CT_BILATERAL_QUALIFIER_CODE }, // Both knees -> knee.
  "82169009": { broader: "72696002", lateralized: true, lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Left knee -> knee.
  "6757004": { broader: "72696002", lateralized: true, lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Right knee -> knee.
  "69948000": { broader: "344001", lateralized: true, lateralityCode: SNOMED_CT_BILATERAL_QUALIFIER_CODE }, // Both ankles -> ankle.
  "51636004": { broader: "344001", lateralized: true, lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Left ankle -> ankle.
  "6685009": { broader: "344001", lateralized: true, lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Right ankle -> ankle.
  "722011002": { broader: "392262008", lateralized: true, lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Left eyebrow -> eyebrow.
  "722012009": { broader: "392262008", lateralized: true, lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Right eyebrow -> eyebrow.
  "40927001": { broader: "362793004", lateralized: true, lateralityCode: SNOMED_CT_BILATERAL_QUALIFIER_CODE }, // Both lower legs.
  "213384005": { broader: "362793004", lateralized: true, lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Entire left lower leg.
  "213289002": { broader: "362793004", lateralized: true, lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Entire right lower leg.
  "63762007": { broader: "76752008", lateralized: true, lateralityCode: SNOMED_CT_BILATERAL_QUALIFIER_CODE }, // Both breasts.
  "80248007": { broader: "76752008", lateralized: true, lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Left breast structure.
  "73056007": { broader: "76752008", lateralized: true, lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Right breast structure.
  "69273007": { broader: "40983000", lateralized: true, lateralityCode: SNOMED_CT_BILATERAL_QUALIFIER_CODE }, // Both upper arms.
  "368208006": { broader: "40983000", lateralized: true, lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Left upper arm structure.
  "368209003": { broader: "40983000", lateralized: true, lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Right upper arm structure.
  "34338003": { broader: "117590005", lateralized: true, lateralityCode: SNOMED_CT_BILATERAL_QUALIFIER_CODE }, // Both ears.
  "40638003": { broader: "81745001", lateralized: true, lateralityCode: SNOMED_CT_BILATERAL_QUALIFIER_CODE }, // Both eyes.
  "1290031003": { broader: "81745001", lateralized: true, lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Left eye.
  "1290032005": { broader: "81745001", lateralized: true, lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Right eye.
  "89644007": { broader: "117590005", lateralized: true, lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Left ear.
  "25577004": { broader: "117590005", lateralized: true, lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Right ear.
  "368588007": { broader: "89644007", lateralized: true, unqualified: "181178004", lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Left auditory canal -> left ear.
  "368566007": { broader: "25577004", lateralized: true, unqualified: "181178004", lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Right auditory canal -> right ear.
  "723608007": { broader: "1797002", lateralized: true, lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Left anterior naris -> naris.
  "723609004": { broader: "1797002", lateralized: true, lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Right anterior naris -> naris.
  "244506005": { broader: "1797002", lateralityCode: SNOMED_CT_BILATERAL_QUALIFIER_CODE }, // Anterior nares -> naris.
  "1797002": { broader: "181195007" }, // Naris -> entire nose.
  "68426009": { broader: "181195007" }, // Nasal septum -> entire nose.
  "22335008": { broader: "56459004", lateralized: true, lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Left foot -> foot.
  "7769000": { broader: "56459004", lateralized: true, lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Right foot -> foot.
  "731075006": { broader: "56459004" }, // Entire sole of foot -> foot.
  "362804005": { broader: "56459004" }, // Heel -> foot.
  "723606006": { broader: "22335008", lateralized: true, unqualified: "362804005", lateralityCode: SNOMED_CT_LEFT_QUALIFIER_CODE }, // Left heel -> left foot.
  "723607002": { broader: "7769000", lateralized: true, unqualified: "362804005", lateralityCode: SNOMED_CT_RIGHT_QUALIFIER_CODE }, // Right heel -> right foot.
};

/** Resolve existing anatomical identities, never a rendered direction or source phrase. */
type SiteSelection = Pick<CanonicalSiteExpr, "administrationTargetCount" | "spatialRelation"> & { coding?: FhirCoding };
export function bodySiteSelectionIdentity(site: SiteSelection): { siteCode: string; lateralityCode: string } | undefined {
  const coding = site.coding;
  if (!coding?.code || codingSystemWithSnomedDefault(coding) !== SNOMED_SYSTEM) return undefined;
  const postcoordinated = parseSnomedBodySiteLateralityPostcoordinationCode(coding.code);
  if (postcoordinated) return postcoordinated;
  if (site.administrationTargetCount === 2 &&
      UNILATERAL_SITE_CODES.has(coding.code + "\0" + SNOMED_CT_LEFT_QUALIFIER_CODE) &&
      UNILATERAL_SITE_CODES.has(coding.code + "\0" + SNOMED_CT_RIGHT_QUALIFIER_CODE))
    return { siteCode: coding.code, lateralityCode: SNOMED_CT_BILATERAL_QUALIFIER_CODE };
  const refinement = BODY_SITE_REFINEMENTS[coding.code];
  return refinement?.lateralityCode
    ? { siteCode: refinement.unqualified ?? refinement.broader, lateralityCode: refinement.lateralityCode }
    : undefined;
}

/** A lateral or bilateral site states the side of an unsided region. */
export function lateralizesBodySite(region: SiteSelection, sided: SiteSelection): boolean {
  const coding = region.coding;
  if (!coding?.code || codingSystemWithSnomedDefault(coding) !== SNOMED_SYSTEM ||
      bodySiteSelectionIdentity(region)) return false;
  const identity = bodySiteSelectionIdentity(sided);
  return !!identity && bodySiteSelectionBase(identity.siteCode) === bodySiteSelectionBase(coding.code);
}

/** Intrinsic multiplicity of a registered anatomical identity, independent of
 * an additionally supplied count or its provider-owned surface. */
export function bodySiteCodingTargetCount(coding: Pick<FhirCoding, "system" | "code"> | undefined): number | undefined {
  return bodySiteSelectionIdentity({ coding })?.lateralityCode === SNOMED_CT_BILATERAL_QUALIFIER_CODE
    ? 2 : undefined;
}

/** Discrete doses distribute across paired targets; metric amounts are totals. */
export function doseUnitUsesTargetScope(
  unit: string | undefined, allocation?: CanonicalDoseExpr["allocation"]
): boolean {
  if (allocation === "total") return false;
  const kind = getDoseUnitKind(unit);
  if (kind === "metric" && allocation === "per-target") return true;
  return kind !== undefined && kind !== "metric" && kind !== "biologic_unit";
}

/** Resolve the existing discrete/metric policy only for a typed dose/site
 * composition. An imported explicit allocation always owns its meaning. */
export function doseAllocationForTargets(
  unit: string | undefined, targetCount: number | undefined,
  allocation?: CanonicalDoseExpr["allocation"]
): CanonicalDoseExpr["allocation"] {
  if (allocation !== undefined) return allocation;
  if (targetCount === undefined || targetCount <= 1) return undefined;
  return doseUnitUsesTargetScope(unit) ? "per-target" : "total";
}

export function bodySiteSelectionBase(code: string): string {
  const refinement = BODY_SITE_REFINEMENTS[code];
  return refinement?.selectionEquivalentToBroader ? refinement.broader : code;
}

/** Anatomical selection is containment; it does not weaken exact site identity. */
export function bodySiteSelectionIncludes(target: CanonicalSiteExpr, member: CanonicalSiteExpr): boolean {
  const targetIdentity = bodySiteSelectionIdentity(target), memberIdentity = bodySiteSelectionIdentity(member);
  if (!targetIdentity || !memberIdentity ||
      bodySiteSelectionBase(targetIdentity.siteCode) !== bodySiteSelectionBase(memberIdentity.siteCode)) return false;
  if (targetIdentity.lateralityCode === memberIdentity.lateralityCode) {
    const omittedCount = targetIdentity.lateralityCode === SNOMED_CT_BILATERAL_QUALIFIER_CODE ? 2 : undefined;
    return normalizeAdministrationTargetCount(target.administrationTargetCount ?? omittedCount) ===
      normalizeAdministrationTargetCount(member.administrationTargetCount ?? omittedCount);
  }
  return targetIdentity.lateralityCode === SNOMED_CT_BILATERAL_QUALIFIER_CODE &&
    (target.administrationTargetCount === undefined || target.administrationTargetCount === 2) &&
    (memberIdentity.lateralityCode === SNOMED_CT_LEFT_QUALIFIER_CODE ||
      memberIdentity.lateralityCode === SNOMED_CT_RIGHT_QUALIFIER_CODE) &&
    (member.administrationTargetCount === undefined || member.administrationTargetCount === 1);
}

/** A conditional exclusion can select one of these mutually exclusive
 * administration sites. Unrelated codes in an open terminology do not
 * by themselves establish disjointness. */
const DISTINCT_ADMINISTRATION_REGIONS = new Set([
  "81745001", // Eye
  "117590005", // Ear, including the equivalent ear canal selector
  "1797002" // Naris
]);

/** Finite clinical selection denoted by this registered, sided coding. A
 * subset is not a different target. Non-anatomical/unknown codes and
 * spatial qualifications do not establish containment or separation. */
export function bodySiteSelectionCoverage(site:SiteSelection) {
 if(site.spatialRelation)return;
 const id=bodySiteSelectionIdentity(site);if(!id)return;
 const partition=bodySiteSelectionBase(id.siteCode),side=id.lateralityCode;
 const members=side===SNOMED_CT_BILATERAL_QUALIFIER_CODE?[SNOMED_CT_LEFT_QUALIFIER_CODE,SNOMED_CT_RIGHT_QUALIFIER_CODE]:
     side===SNOMED_CT_LEFT_QUALIFIER_CODE||side===SNOMED_CT_RIGHT_QUALIFIER_CODE?[side]:undefined;
 return members?{partition,members,exclusive:DISTINCT_ADMINISTRATION_REGIONS.has(partition)?"administration-region":undefined}:undefined;
}
/** An elliptical recipient must be the opposite side of the same
 * region. Two explicitly measured targets can name different anatomy on
 * opposite sides. A named hold can also exclude a distinct registered region.
 * Counts and differences in surface wording cannot prove exclusion. */
export function disjointBodySiteSelections(
  target: SiteSelection, member: SiteSelection, use: "ellipsis" | "withholding" | "measured"
): boolean {
  const left = bodySiteSelectionIdentity(target), right = bodySiteSelectionIdentity(member);
  if (!left || !right) return false;
  const a = bodySiteSelectionBase(left.siteCode), b = bodySiteSelectionBase(right.siteCode);
  if (a !== b && use !== "measured") return use === "withholding" && !target.spatialRelation && !member.spatialRelation &&
    DISTINCT_ADMINISTRATION_REGIONS.has(a) && DISTINCT_ADMINISTRATION_REGIONS.has(b);
  return left.lateralityCode === SNOMED_CT_LEFT_QUALIFIER_CODE && right.lateralityCode === SNOMED_CT_RIGHT_QUALIFIER_CODE ||
    right.lateralityCode === SNOMED_CT_LEFT_QUALIFIER_CODE && left.lateralityCode === SNOMED_CT_RIGHT_QUALIFIER_CODE;
}

export const UNILATERAL_SITE_CODES = new Map<string, string>();
for (const code of Object.keys(BODY_SITE_REFINEMENTS)) {
  const definition = BODY_SITE_REFINEMENTS[code];
  if (definition.lateralityCode === SNOMED_CT_LEFT_QUALIFIER_CODE ||
      definition.lateralityCode === SNOMED_CT_RIGHT_QUALIFIER_CODE)
    UNILATERAL_SITE_CODES.set((definition.unqualified ?? definition.broader) + "\0" + definition.lateralityCode, code);
}

