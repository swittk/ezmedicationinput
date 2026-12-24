import {BODY_SITE_REFINEMENTS,bodySiteSelectionCoverage,bodySiteSelectionIdentity} from "../../../body-site-selection";
import {buildSnomedBodySiteLateralityPostcoordinationCode} from "../../../snomed-postcoordination";
import {SNOMED_SYSTEM} from "../../../snomed";
import {selectionCover} from "../../kernel/selection-cover";
/** Catalog of coded anatomical selections, not a spelling/lexical provider.
 * Unknown codings still match by their authenticated exact identity, but do
 * not acquire a clinical exclusion from nonidentity. */
function * selections() {
 for(const code of Object.keys(BODY_SITE_REFINEMENTS)){
   const site={coding:{system:SNOMED_SYSTEM,code}},row=bodySiteSelectionCoverage(site),identity=bodySiteSelectionIdentity(site);
   if(!row||!identity)continue;
   for(const system of [SNOMED_SYSTEM,""])for(const c of [code,buildSnomedBodySiteLateralityPostcoordinationCode(identity.siteCode,identity.lateralityCode)])
    yield [JSON.stringify([system,c]),row] as const;
 }
}
export const anatomicalSelections=selectionCover(selections());
