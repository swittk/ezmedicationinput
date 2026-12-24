import {BODY_SITE_REFINEMENTS,bodySiteSelectionCoverage,bodySiteSelectionIdentity,bodySiteCodingTargetCount} from "../../../body-site-selection";
import {buildSnomedBodySiteLateralityPostcoordinationCode} from "../../../snomed-postcoordination";
import {SNOMED_SYSTEM} from "../../../snomed";
import type {FhirCoding} from "../../../types";
import {selectionCover} from "../../kernel/selection-cover";
/** Catalog of coded anatomical selections, not a spelling/lexical provider.
 * Unknown codings still match by their authenticated exact identity, but do
 * not acquire a clinical exclusion from nonidentity. */
export function codedSelectionKey(coding:Pick<FhirCoding,"system"|"code">|undefined,count?:number):string|null {
 if(!coding?.code)return null;
 const extra=count!==undefined&&count!==(bodySiteCodingTargetCount(coding)??1);
 return JSON.stringify(extra?[coding.system??"",coding.code,count]:[coding.system??"",coding.code]);
}
function * selections() {
 const codes=new Set<string>();for(const code of Object.keys(BODY_SITE_REFINEMENTS)){
  const row=BODY_SITE_REFINEMENTS[code];codes.add(code);codes.add(row.broader);if(row.unqualified)codes.add(row.unqualified);
 }
 for(const code of codes)for(const administrationTargetCount of [undefined,2]){
   const site={coding:{system:SNOMED_SYSTEM,code},administrationTargetCount},row=bodySiteSelectionCoverage(site),identity=bodySiteSelectionIdentity(site);
   if(!row||!identity||administrationTargetCount!==undefined&&row.members.length!==administrationTargetCount)continue;
   for(const system of [SNOMED_SYSTEM,""])for(const c of [code,buildSnomedBodySiteLateralityPostcoordinationCode(identity.siteCode,identity.lateralityCode)])
    yield [codedSelectionKey({system,code:c},administrationTargetCount)!,row] as const;
 }
}
export const anatomicalSelections=selectionCover(selections());
