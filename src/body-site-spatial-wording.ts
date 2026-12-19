import type { BodySiteLocativeFeatures } from "./body-site-grammar";
import type { BodySiteSpatialRelation } from "./types";
import { getInstructionActionLocaleAdapter } from "./instruction-locale-providers";

/** A grammatical locative retains its actual selected anatomical complement.
 * The registered wording is consulted only when that relation leaves the chart. */
// An indexed field, not hidden symbol metadata: two grammar alternatives can
// project different selected labels even with otherwise identical spatial values.
export const spatialTargetPresentation = "nativeSpatialTarget" as const;

export interface NativeSpatialRelation extends BodySiteSpatialRelation {
  [spatialTargetPresentation]?: BodySiteLocativeFeatures["target"];
}

export function selectedSpatialRelation(relation: NativeSpatialRelation): BodySiteSpatialRelation {
  const targetFeatures = relation[spatialTargetPresentation];
  if (!targetFeatures) return relation;
  const { [spatialTargetPresentation]: _native, ...selected } = relation;
  selected.targetText = getInstructionActionLocaleAdapter("en").bodySiteDisplay!(targetFeatures);
  return selected;
}
