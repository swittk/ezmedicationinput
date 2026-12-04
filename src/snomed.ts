import type { FhirCoding, FhirR6Coding } from "./types";

export const SNOMED_SYSTEM = "http://snomed.info/sct";
export const SNOMED_CT_FINDING_SITE_ATTRIBUTE_CODE = "363698007";
export const SNOMED_CT_FINDING_SITE_ATTRIBUTE_DISPLAY = "Finding site";
export const SNOMED_CT_TOPOGRAPHICAL_MODIFIER_CODE = "106233006";
export const SNOMED_CT_TOPOGRAPHICAL_MODIFIER_DISPLAY = "Topographical modifier";
export const SNOMED_CT_LATERALITY_ATTRIBUTE_CODE = "272741003";
export const SNOMED_CT_LATERALITY_ATTRIBUTE_DISPLAY = "Laterality";
export const SNOMED_CT_LEFT_QUALIFIER_CODE = "7771000";
export const SNOMED_CT_LEFT_QUALIFIER_DISPLAY = "Left";
export const SNOMED_CT_RIGHT_QUALIFIER_CODE = "24028007";
export const SNOMED_CT_RIGHT_QUALIFIER_DISPLAY = "Right";
export const SNOMED_CT_BILATERAL_QUALIFIER_CODE = "51440002";
export const SNOMED_CT_BILATERAL_QUALIFIER_DISPLAY = "Right and left";

/** Legacy shorthand defaults to SNOMED; a primitive companion alone does not establish identity. */
export function codingSystemWithSnomedDefault(
  coding: Pick<FhirCoding | FhirR6Coding, "system" | "_system"> | undefined
): string | undefined {
  return coding?.system ?? (coding?._system === undefined ? SNOMED_SYSTEM : undefined);
}
